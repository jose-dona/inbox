import { shortAgo } from '../../core/view/rows'
import type { Block } from './blocks'

type Exec = (command: string, args: string[], opts: { timeout: number }) => Promise<{ code: number; stdout: string }>

/** One update from an agent or the factory: who it is from, what kind, and what it says. */
export type Update = {
  id: string
  at: number
  text: string
  /** The agent or part of the factory that sent it, in lower case. */
  from: string
  /** What the update is: `done`, `blocked`, `handed back`, `task`, and so on. Empty when there is nothing to add. */
  kind: string
  card: string | null
  pr: number | null
}

/** What the Updates tab knows: whether it is open, the last read, and the ids the owner has dismissed. */
export type UpdatesState = {
  isOpen: boolean
  items: Update[] | null
  readAt: number | null
  dismissed: string[]
  /** The Board's card names by id. */
  cards: Record<string, string>
}

export const NO_UPDATES: UpdatesState = { isOpen: false, items: null, readAt: null, dismissed: [], cards: {} }

/** How old a read may get before the tab reads again on its next open. */
export const UPDATES_REFRESH_MS = 30_000

/** The key that opens the Updates tab, after the Tasks key. */
export const UPDATES_KEY = '6'

/** The most updates the tab holds, newest first. */
const MAX_UPDATES = 150

/** Where the owner's dismissed ids are kept between sessions. */
const READ_FILE = '$HOME/.config/herdr-app/data/inbox-updates-read.json'
/** The coordinator's events file and the Board's cards, which name a message's card. */
const COORDINATOR_EVENTS = '$HOME/repo/Factory Docs/.state/events.jsonl'
const BOARD_FILE = '$HOME/repo/Factory Docs/.state/board.json'
/** The finished-work reports every lead and builder files with the worklog `report` tool. */
const REPORTS_DIR = '$HOME/.config/herdr-app/worklog/inbox'
/** Our own factory's log of task and PR changes. */
const FACTORY_EVENTS = '$HOME/repo/Factory/state/events.jsonl'

/** What a builder tells the coordinator that the owner wants to see, and how the card says it. */
const BUILDER_KINDS: Record<string, string> = {
  handback: 'handed back',
  started: 'started',
  done: 'done',
  blocked: 'blocked',
  question: 'asks',
}

const lines = (text: string): string[] => text.split('\n').filter(l => l.trim() !== '')

/**
 * The coordinator's messages to the owner and the builders' handbacks, starts, dones, blocks and questions, which they
 * send to the coordinator. A line that is not JSON is skipped.
 */
export function updatesOf(text: string): Update[] {
  const items: Update[] = []
  const seen = new Map<string, number>()
  for (const line of lines(text)) {
    try {
      const e = JSON.parse(line) as { ts?: unknown; to?: unknown; type?: unknown; msg?: unknown; from?: unknown; pr?: unknown; card?: unknown }
      if (typeof e.ts !== 'string' || typeof e.msg !== 'string') continue
      const type = typeof e.type === 'string' ? e.type : ''
      const isOwners = e.to === 'dona'
      if (!isOwners && !(e.to === 'coordinator' && type in BUILDER_KINDS)) continue
      const at = Date.parse(e.ts)
      if (Number.isNaN(at)) continue
      // The events file does not name the sender: a message to the owner is the coordinator's, one to the coordinator a builder's.
      const from = typeof e.from === 'string' && e.from !== '' ? e.from : isOwners ? 'coordinator' : 'builder'
      // Two lines can share a millisecond; the second gets a suffix so each has its own id.
      const n = seen.get(e.ts) ?? 0
      seen.set(e.ts, n + 1)
      items.push({
        id: n === 0 ? e.ts : `${e.ts}-${n}`,
        at,
        text: e.msg,
        from,
        kind: isOwners ? '' : (BUILDER_KINDS[type] ?? ''),
        card: typeof e.card === 'string' ? e.card : null,
        pr: typeof e.pr === 'number' ? e.pr : null,
      })
    } catch {
      // a line that is not JSON is not an update
    }
  }
  return items
}

/** The name of the agent a report came from: the lead's folder, `builder` for a worktree, or the folder's own name. */
export function agentOfCwd(cwd: string): string {
  const lead = /\/leads\/([^/]+)/.exec(cwd)
  if (lead) return lead[1]!
  if (/\/worktrees?\//.test(cwd)) return 'builder'
  return cwd.split('/').filter(Boolean).pop() ?? 'agent'
}

/** The finished-work reports agents filed, one JSON object a line: what the agent did, how it ended, and what is left. */
export function reportsOf(text: string): Update[] {
  const items: Update[] = []
  for (const line of lines(text)) {
    try {
      const r = JSON.parse(line) as { at?: unknown; title?: unknown; body?: unknown; status?: unknown; next?: unknown; cwd?: unknown }
      if (typeof r.at !== 'number' || typeof r.title !== 'string' || r.title.trim() === '') continue
      const body = typeof r.body === 'string' && r.body.trim() !== '' ? ` — ${r.body.trim()}` : ''
      const next = typeof r.next === 'string' && r.next.trim() !== '' ? ` Next: ${r.next.trim()}` : ''
      items.push({
        id: `r${r.at}`,
        at: r.at,
        text: `${r.title.trim()}${body}${next}`,
        from: agentOfCwd(typeof r.cwd === 'string' ? r.cwd : ''),
        kind: typeof r.status === 'string' ? r.status : 'report',
        card: null,
        pr: null,
      })
    } catch {
      // a file that is not JSON is not a report
    }
  }
  return items
}

/** The kinds of our own factory events worth a line: a task changing status, and a PR opening, moving or leaving. */
const FACTORY_KINDS: Record<string, string> = { task: 'task', 'pr-opened': 'PR opened', 'pr-stage': 'PR', 'pr-left': 'PR closed' }

/** Our factory's task and PR changes. A task added to the list is left out: a sync adds hundreds at once. */
export function factoryEventsOf(text: string): Update[] {
  const items: Update[] = []
  for (const line of lines(text)) {
    try {
      const e = JSON.parse(line) as { at?: unknown; kind?: unknown; text?: unknown }
      if (typeof e.at !== 'string' || typeof e.text !== 'string' || typeof e.kind !== 'string') continue
      const kind = FACTORY_KINDS[e.kind]
      const at = Date.parse(e.at)
      if (kind === undefined || Number.isNaN(at)) continue
      items.push({ id: `f${e.at}-${items.length}`, at, text: e.text, from: 'factory', kind, card: null, pr: null })
    } catch {
      // a line that is not JSON is not an event
    }
  }
  return items
}

/** Every source's updates in one list, newest first, capped. */
export function mergeUpdates(...lists: Update[][]): Update[] {
  return lists
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_UPDATES)
}

/** The Board's card names by id, so a builder's message can say which task it is about. */
export function cardNamesOf(text: string): Record<string, string> {
  try {
    const cards = (JSON.parse(text) as { cards?: { id?: unknown; name?: unknown }[] }).cards ?? []
    return Object.fromEntries(
      cards.flatMap(c => (typeof c.id === 'string' && typeof c.name === 'string' ? [[c.id, c.name]] : [])),
    )
  } catch {
    return {}
  }
}

const read = (exec: Exec, script: string) =>
  exec('zsh', ['-c', script], { timeout: 5_000 }).then(r => (r.code === 0 ? r.stdout : ''), () => '')

/** Reads every source through the shell; a source that is missing reads as none. */
export async function readUpdatesThroughShell(
  exec: Exec,
): Promise<{ items: Update[]; dismissed: string[]; cards: Record<string, string> }> {
  const [events, board, dismissedText, reports, factory] = await Promise.all([
    read(exec, `cat "${COORDINATOR_EVENTS}"`),
    read(exec, `cat "${BOARD_FILE}"`),
    read(exec, `cat "${READ_FILE}"`),
    read(exec, `for f in "${REPORTS_DIR}"/*.json; do [ -f "$f" ] && { cat "$f"; echo; }; done`),
    read(exec, `tail -n 600 "${FACTORY_EVENTS}"`),
  ])
  let dismissed: string[] = []
  try {
    const parsed: unknown = dismissedText === '' ? [] : JSON.parse(dismissedText)
    if (Array.isArray(parsed)) dismissed = parsed.filter((s): s is string => typeof s === 'string')
  } catch {
    // an unreadable file means nothing is dismissed
  }
  return {
    items: mergeUpdates(updatesOf(events), reportsOf(reports), factoryEventsOf(factory)),
    dismissed,
    cards: cardNamesOf(board),
  }
}

/** Saves the dismissed ids. Only id-shaped text is written, so nothing odd reaches the shell. */
export async function writeDismissed(exec: Exec, dismissed: string[]): Promise<void> {
  const safe = dismissed.filter(s => /^[0-9A-Za-z:.\-]+$/.test(s)).slice(-2000)
  await exec(
    'zsh',
    ['-c', `mkdir -p "$(dirname "${READ_FILE}")" && printf '%s' '${JSON.stringify(safe)}' > "${READ_FILE}"`],
    { timeout: 5_000 },
  ).catch(() => undefined)
}

/** The updates the owner has not dismissed. */
export const unreadUpdates = (state: UpdatesState): Update[] =>
  (state.items ?? []).filter(u => !state.dismissed.includes(u.id))

/** The number the tab shows as its badge. */
export const unreadCount = (state: UpdatesState): number => unreadUpdates(state).length

const caption = (id: string, text: string): Block => ({ kind: 'caption', id, text })

const titleCase = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`

/** The Updates tab's blocks: a bar with the count and Dismiss all, then one card for each update, newest first. */
export function updatesBlocks(state: UpdatesState, now = Date.now()): Block[] {
  if (state.items === null) return [caption('updates loading', 'Reading the updates...')]
  const unread = unreadUpdates(state)
  if (unread.length === 0) return [caption('updates empty', 'No updates. Everything the agents said has been read.')]
  return [
    { kind: 'updates-bar', id: 'updates bar', count: unread.length, label: 'Dismiss all' },
    ...unread.map(
      (u): Block => ({
        kind: 'update',
        id: u.id,
        text: u.text,
        by: [
          titleCase(u.from),
          u.kind,
          u.card !== null && state.cards[u.card] !== undefined ? state.cards[u.card]!.slice(0, 32) : '',
          u.pr === null ? '' : `PR #${u.pr}`,
        ]
          .filter(part => part !== '')
          .join(' · '),
        ago: shortAgo(Math.max(0, now - u.at)),
        label: 'Dismiss',
      }),
    ),
  ]
}
