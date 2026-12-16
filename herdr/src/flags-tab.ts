import type { Block, Tone } from './blocks'

type Exec = (command: string, args: string[], opts: { timeout: number }) => Promise<{ code: number; stdout: string }>

/** One flag the agents created, with where its rollout stands. */
export type Flag = {
  name: string
  /** Where the flag is managed, or '' when Split does not have it. */
  url: string
  /** Split's rollout status, or `not in Split`. */
  rollout: string
  /** The day the owner first added it, as `YYYY-MM-DD`. */
  added: string
  /** The file it is defined in, without its folder. */
  file: string
  /** One short line for each environment, such as `qa-be: off 100%`. */
  envs: string[]
}

/** What the Flags tab knows: whether it is open, the last read, and whether a refresh is under way. */
export type FlagsState = {
  isOpen: boolean
  flags: Flag[] | null
  /** When a refresh began, so the tab does not refresh on every open. */
  readAt: number | null
  isRefreshing: boolean
  /** Why the last refresh failed, or null. */
  error: string | null
}

export const NO_FLAGS: FlagsState = { isOpen: false, flags: null, readAt: null, isRefreshing: false, error: null }

/** How old a refresh may get before the tab refreshes again on its next open. */
export const FLAGS_REFRESH_MS = 10 * 60_000

/** The key that opens the Flags tab, after the Updates key. */
export const FLAGS_KEY = '7'

const DIR = '$HOME/.config/herdr-app/data'
const AUTHORED = `${DIR}/inbox-flags-authored.json`
const STATE = `${DIR}/inbox-flags-state.json`

/**
 * Finds the flags the agents added in the ClickUp repo (git history, local) and reads their rollout state from Split with
 * the repo's own read-only tool. Both are written aside and moved into place only when both succeed, so a failed run
 * leaves the last good data.
 */
const REFRESH = [
  'source "$HOME/.zshrc" >/dev/null 2>&1',
  'cd "$HOME/repo/clickup" || exit 1',
  `mkdir -p "${DIR}"`,
  'A=$(git config user.email) || exit 1',
  `pnpm --silent tsx tools/ff/search-codebase.ts --author "$A" > "${AUTHORED}.tmp" || exit 2`,
  // The flags the agents created: those added by a commit whose message links a Claude Code session, as the factory's PRs do.
  `AN=$(grep -o '"flag": "[^"]*"' "${AUTHORED}.tmp" | cut -d'"' -f4 | sort -u | tr '\\n' ' ')`,
  `H=$(git log --author="$A" --grep='claude.ai/code/session_' --format=%H -- '*feature-flag*' | tr '\\n' ' ')`,
  `O=$(for h in \${=H}; do git show -U0 $h -- '*feature-flag*' | grep '^+[^+]'; done | grep -o "'[a-z0-9][a-z0-9_-]*'" | tr -d "'" | sort -u | tr '\\n' ' ')`,
  `N=$(print -l \${=AN} | grep -Fx -f <(print -l \${=O}) | tr '\\n' ' ')`,
  '[ -n "$N" ] || exit 3',
  `FLAGS="$N" python3 -c 'import json,os,sys;k=set(os.environ["FLAGS"].split());p=sys.argv[1];d=json.load(open(p));json.dump([x for x in d if x["flag"] in k],open(p,"w"))' "${AUTHORED}.tmp"`,
  `pnpm --silent tsx tools/ff/fetch-flags.ts --names \${=N} > "${STATE}.tmp" || exit 4`,
  `mv "${AUTHORED}.tmp" "${AUTHORED}" && mv "${STATE}.tmp" "${STATE}"`,
].join('\n')

const REFRESH_FAILURES: Record<number, string> = {
  1: 'the ClickUp repo or its git email was not found',
  2: 'the search of the repo for your flags failed',
  3: 'no flags created by the agents were found in the repo',
  4: 'Split did not answer (check HARNESS_TOKEN in ~/.zshrc)',
}

type Authored = { flag?: unknown; file?: unknown; date?: unknown }
type SplitRuleSummary = { configured?: boolean; killed?: boolean; default_rule?: Record<string, number> }
type SplitFlag = { name?: unknown; link?: unknown; rollout_status?: unknown; environments?: Record<string, SplitRuleSummary> }

/** One environment's setting as a short phrase: `off 100%`, `on 25%, off 75%`, `killed` or `not set`. */
export function envSummary(e: SplitRuleSummary): string {
  if (e.killed === true) return 'killed'
  if (e.configured !== true) return 'not set'
  const parts = Object.entries(e.default_rule ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([treatment, size]) => `${treatment} ${size}%`)
  return parts.length > 0 ? parts.join(', ') : 'set'
}

const parse = <T>(text: string): T[] => {
  try {
    const v: unknown = JSON.parse(text)
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}

/** The agents' flags from the two files, newest first: each one's first-added day, file and Split state. */
export function flagsOf(authoredText: string, stateText: string): Flag[] {
  const byName = new Map<string, { added: string; file: string }>()
  for (const a of parse<Authored>(authoredText)) {
    if (typeof a.flag !== 'string' || typeof a.date !== 'string') continue
    const added = a.date.slice(0, 10)
    const have = byName.get(a.flag)
    if (have === undefined || added < have.added)
      byName.set(a.flag, { added, file: typeof a.file === 'string' ? (a.file.split('/').pop() ?? '') : '' })
  }
  const state = new Map<string, SplitFlag>()
  for (const s of parse<SplitFlag>(stateText)) if (typeof s.name === 'string') state.set(s.name, s)
  return [...byName.entries()]
    .map(([name, { added, file }]): Flag => {
      const s = state.get(name)
      return {
        name,
        url: typeof s?.link === 'string' ? s.link : '',
        rollout: s === undefined ? 'not in Split' : typeof s.rollout_status === 'string' ? s.rollout_status : 'unknown',
        added,
        file,
        envs: Object.entries(s?.environments ?? {}).map(([env, e]) => `${env}: ${envSummary(e)}`),
      }
    })
    .sort((a, b) => b.added.localeCompare(a.added) || a.name.localeCompare(b.name))
}

/** A rollout status's colour: released flags are green, rolling ones amber, the rest quiet. */
export function rolloutTone(rollout: string): Tone {
  const r = rollout.toLowerCase()
  if (r.includes('releas') || r.includes('full') || r.includes('100')) return 'success'
  if (r.includes('roll') || r.includes('ramp')) return 'warning'
  return 'muted'
}

const read = (exec: Exec, path: string) =>
  exec('zsh', ['-c', `cat "${path}"`], { timeout: 5_000 }).then(r => (r.code === 0 ? r.stdout : ''), () => '')

/** Reads the last good data, if any. */
export async function readFlagsCache(exec: Exec): Promise<Flag[] | null> {
  const [authored, state] = await Promise.all([read(exec, AUTHORED), read(exec, STATE)])
  return authored === '' ? null : flagsOf(authored, state)
}

/** Refreshes the data from the repo and Split. Returns why it failed, or null. */
export async function refreshFlags(exec: Exec): Promise<string | null> {
  const r = await exec('zsh', ['-lc', REFRESH], { timeout: 240_000 }).catch(() => null)
  if (r === null) return 'the refresh did not finish'
  return r.code === 0 ? null : (REFRESH_FAILURES[r.code] ?? `the refresh failed (exit ${r.code})`)
}

/** The number the tab shows as its badge: flags that are not yet released everywhere. */
export const flagCount = (state: FlagsState): number => state.flags?.length ?? 0

const caption = (id: string, text: string): Block => ({ kind: 'caption', id, text })

/** The Flags tab's blocks: a note while it reads or when it failed, then one card for each flag. */
export function flagsBlocks(state: FlagsState): Block[] {
  const note: Block[] = state.error !== null ? [caption('flags error', `The flags did not refresh: ${state.error}.`)] : []
  if (state.flags === null)
    return [...note, caption('flags loading', state.isRefreshing ? 'Finding the flags the agents created and reading their rollout from Split...' : 'No flags yet.')]
  if (state.flags.length === 0) return [...note, caption('flags empty', 'No flags created by the agents were found.')]
  return [
    ...note,
    ...(state.isRefreshing ? [caption('flags refreshing', 'Refreshing from Split...')] : []),
    ...state.flags.map(
      (f): Block => ({
        kind: 'flag',
        id: `flag ${f.name}`,
        name: f.name,
        url: f.url,
        pill: f.rollout,
        tone: rolloutTone(f.rollout),
        envs: f.envs.join('  ·  '),
        added: `added ${f.added}${f.file === '' ? '' : ` in ${f.file}`}`,
      }),
    ),
  ]
}
