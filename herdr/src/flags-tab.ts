import type { Block, FlagEnv, Tone } from './blocks'

type Exec = (command: string, args: string[], opts: { timeout: number }) => Promise<{ code: number; stdout: string }>

/** One flag a lead's notes name, with where its rollout stands. */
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
  /** The leads whose notes name it, such as `dms` and `reviewer`. */
  agents: string[]
  /** One short line for each environment, such as `qa-be: off 100%`. */
  envs: string[]
}

/** What the Flags tab knows: whether it is open, the last read, and whether a refresh is under way. */
export type FlagsState = {
  isOpen: boolean
  flags: Flag[] | null
  /** When the last refresh began, or null if none ran in this session. */
  readAt: number | null
  isRefreshing: boolean
  /** Why the last refresh failed, or null. */
  error: string | null
  /** The flag names in the order the owner set with the move buttons; flags it does not name come after, in the usual order. */
  order: string[]
}

export const NO_FLAGS: FlagsState = { isOpen: false, flags: null, readAt: null, isRefreshing: false, error: null, order: [] }

/** The key that opens the Flags tab, after the Updates key. */
export const FLAGS_KEY = '7'

const DIR = '$HOME/.config/herdr-app/data'
const CODE = `${DIR}/inbox-flags-code.json`
const AGENTS = `${DIR}/inbox-flags-agents.txt`
const STATE = `${DIR}/inbox-flags-state.json`

/**
 * Finds the flags the leads are working with and reads their rollout state from Split with the repo's own read-only tool.
 * A flag counts when a lead's notes name it: the leads write down the flags of the work they hold. The repo's flag
 * names come from its feature-flag files and from `*_FLAG = '...'` constants in its code (git, local). Everything is written aside and moved into place only when all
 * of it succeeds, so a failed run leaves the last good data.
 */
const REFRESH = [
  'source "$HOME/.zshrc" >/dev/null 2>&1',
  'cd "$HOME/repo/clickup" || exit 1',
  `mkdir -p "${DIR}"`,
  `pnpm --silent tsx tools/ff/search-codebase.ts > "${CODE}.tmp" || exit 2`,
  `{ grep -o '"flag": "[^"]*"' "${CODE}.tmp" | cut -d'"' -f4; git grep -hoE "_FLAG[A-Z_]*[[:space:]]*=[[:space:]]*'[a-z][a-z0-9_-]+'" -- '*.ts' | cut -d"'" -f2; } | sort -u > "${AGENTS}.names"`,
  `: > "${AGENTS}.tmp"`,
  'for d in "$HOME"/repo/Factory/memory/*/; do',
  '  l=${d%/}; l=${l:t}',
  '  [[ $l == _* || $l == reviewer ]] && continue',
  `  cat "$d"*.md 2>/dev/null | grep -oE '[a-z][a-z0-9]+(-[a-z0-9_]+)+' | sort -u | grep -Fx -f "${AGENTS}.names" | sed "s/$/ $l/" >> "${AGENTS}.tmp"`,
  'done',
  `N=$(cut -d' ' -f1 "${AGENTS}.tmp" | sort -u | tr '\\n' ' ')`,
  '[ -n "$N" ] || exit 3',
  `pnpm --silent tsx tools/ff/fetch-flags.ts --names \${=N} > "${STATE}.tmp" || exit 4`,
  `mv "${CODE}.tmp" "${CODE}" && mv "${AGENTS}.tmp" "${AGENTS}" && mv "${STATE}.tmp" "${STATE}"`,
].join('\n')

const REFRESH_FAILURES: Record<number, string> = {
  1: 'the ClickUp repo was not found, or the refresh ran out of time',
  2: 'the search of the repo for its flags failed',
  3: "no lead's notes name a flag",
  4: 'Split did not answer (check HARNESS_TOKEN in ~/.zshrc)',
}

type Authored = { flag?: unknown; file?: unknown; date?: unknown }
type SplitRuleSummary = { configured?: boolean; killed?: boolean; default_rule?: Record<string, number> }
type SplitFlag = { name?: unknown; link?: unknown; rollout_status?: unknown; environments?: Record<string, SplitRuleSummary> }

/** Environments read in the order a change travels: qa, then staging, then prod. */
const envRank = (env: string): number => ['qa', 'staging', 'prod'].findIndex(p => env.startsWith(p))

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

/** The leads each flag is named by, from lines of `flag lead`. */
export function agentsOf(text: string): Map<string, string[]> {
  const by = new Map<string, string[]>()
  for (const line of text.split('\n')) {
    const [flag, lead] = line.trim().split(' ')
    if (flag === undefined || lead === undefined || flag === '' || lead === '') continue
    by.set(flag, [...(by.get(flag) ?? []), lead])
  }
  return by
}

/** The flags the leads' notes name that are not released or permanent yet, from the three files, those still rolling out first and then newest first: each one's day added, file, leads and Split state. */
export function flagsOf(codeText: string, stateText: string, agentsText: string): Flag[] {
  const named = agentsOf(agentsText)
  // A flag named in a lead's notes counts even when the code list has no entry for it (for example one defined as a
  // constant in a service file): it then has no date or file.
  const byName = new Map<string, { added: string; file: string }>([...named.keys()].map(n => [n, { added: '', file: '' }]))
  const seen = new Set<string>()
  for (const a of parse<Authored>(codeText)) {
    if (typeof a.flag !== 'string' || typeof a.date !== 'string' || !named.has(a.flag)) continue
    const added = a.date.slice(0, 10)
    if (seen.has(a.flag) && added >= (byName.get(a.flag)?.added ?? '')) continue
    seen.add(a.flag)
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
        agents: named.get(name) ?? [],
        envs: Object.entries(s?.environments ?? {})
          .filter(([env]) => env.endsWith('-be'))
          .sort(([a], [b]) => envRank(a) - envRank(b))
          .map(([env, e]) => `${env}: ${envSummary(e)}`),
      }
    })
    .filter(f => rolloutRank(f.rollout) < 2)
    .sort((a, b) => rolloutRank(a.rollout) - rolloutRank(b.rollout) || b.added.localeCompare(a.added) || a.name.localeCompare(b.name))
}

const ENV_LABELS: Record<string, string> = { qa: 'QA', staging: 'Staging', prod: 'Prod' }

/** `qa-be: on 100%` as a tile: `QA`, a headline word, the detail and a tone. */
export function envTile(text: string): FlagEnv {
  const [name = '', value = ''] = text.split(': ')
  const key = name.replace(/-be$/, '')
  const label = ENV_LABELS[key] ?? key
  if (value === 'not set') return { label, headline: 'Not set', detail: '', tone: 'muted' }
  if (value === 'killed') return { label, headline: 'Killed', detail: '', tone: 'error' }
  const [first = ''] = value.split(' ')
  const detail = value.replace(/^\S+ /, '')
  if (first === 'on' && !value.includes('off')) return { label, headline: 'On', detail, tone: 'success' }
  if (first === 'off' && !value.includes('on ')) return { label, headline: 'Off', detail, tone: 'warning' }
  return { label, headline: value.includes(', ') ? 'Mixed' : first.replace(/_/g, ' '), detail: value.includes(', ') ? value : detail, tone: 'working' }
}

/** Flags still being rolled out come first, then the ones not in production yet, then released and permanent ones. */
export function rolloutRank(rollout: string): number {
  const r = rollout.toLowerCase()
  if (r.includes('ramp') || r.includes('roll')) return 0
  if (r.includes('permanent')) return 3
  if (r.includes('releas') || r.includes('full') || r.includes('100')) return 2
  return 1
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
  const [code, state, agents] = await Promise.all([read(exec, CODE), read(exec, STATE), read(exec, AGENTS)])
  return code === '' || agents === '' ? null : flagsOf(code, state, agents)
}

/** Refreshes the data from the repo and Split. Returns why it failed, or null. */
export async function refreshFlags(exec: Exec): Promise<string | null> {
  const r = await exec('zsh', ['-lc', REFRESH], { timeout: 480_000 }).catch(() => null)
  if (r === null) return 'the refresh did not finish'
  return r.code === 0 ? null : (REFRESH_FAILURES[r.code] ?? `the refresh failed (exit ${r.code})`)
}

const ORDER_FILE = `${DIR}/inbox-flags-order.json`

/** `flags` in the owner's saved order; flags it does not name keep their place after them. */
export function orderedFlags(flags: Flag[], order: string[]): Flag[] {
  const rank = (name: string): number => {
    const i = order.indexOf(name)
    return i === -1 ? order.length : i
  }
  return [...flags].sort((a, b) => rank(a.name) - rank(b.name))
}

/** The saved order after moving `name` one place up (-1) or down (1) among the flags as shown. */
export function movedOrder(flags: Flag[], order: string[], name: string, dir: -1 | 1): string[] {
  const names = orderedFlags(flags, order).map(f => f.name)
  const from = names.indexOf(name)
  const to = from + dir
  if (from === -1 || to < 0 || to >= names.length) return order
  ;[names[from], names[to]] = [names[to] as string, names[from] as string]
  return names
}

export async function readFlagsOrder(exec: Exec): Promise<string[]> {
  try {
    const v: unknown = JSON.parse(await read(exec, ORDER_FILE))
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Saves the order. Only flag-name-shaped text is written, so nothing odd reaches the shell. */
export async function writeFlagsOrder(exec: Exec, order: string[]): Promise<void> {
  const safe = order.filter(s => /^[0-9A-Za-z_.\-]+$/.test(s)).slice(0, 500)
  await exec('zsh', ['-c', `mkdir -p "$(dirname "${ORDER_FILE}")" && printf '%s' '${JSON.stringify(safe)}' > "${ORDER_FILE}"`], { timeout: 5_000 }).catch(() => undefined)
}

/** The number the tab shows as its badge: flags that are not yet released everywhere. */
export const flagCount = (state: FlagsState): number => state.flags?.length ?? 0

const caption = (id: string, text: string): Block => ({ kind: 'caption', id, text })

/** The Flags tab's blocks: a note while it reads or when it failed, then one card for each flag. */
export function flagsBlocks(state: FlagsState): Block[] {
  const bar: Block[] = [{ kind: 'flags-bar', id: 'flags bar', count: state.flags?.length ?? 0, isBusy: state.isRefreshing }]
  const note: Block[] = state.error !== null ? [caption('flags error', `The flags did not refresh: ${state.error}.`)] : []
  if (state.flags === null)
    return [...bar, ...note, caption('flags loading', state.isRefreshing ? 'Finding the flags the leads are working with and reading their rollout from Split...' : 'No flags yet. Press Refresh to read them from Split.')]
  if (state.flags.length === 0) return [...bar, ...note, caption('flags empty', "No lead's notes name a flag.")]
  return [
    ...bar,
    ...note,
    ...(state.isRefreshing ? [caption('flags refreshing', 'Refreshing from Split...')] : []),
    ...orderedFlags(state.flags, state.order).map(
      (f, i, all): Block => ({
        kind: 'flag',
        id: `flag ${f.name}`,
        name: f.name,
        url: f.url,
        pill: f.rollout,
        tone: rolloutTone(f.rollout),
        envs: f.envs.map(envTile),
        isFirst: i === 0,
        isLast: i === all.length - 1,
        added: f.added === '' ? f.agents.join(', ') : `${f.agents.join(', ')}  ·  added ${f.added}${f.file === '' ? '' : ` in ${f.file}`}`,
      }),
    ),
  ]
}
