import { factoryTaskOf, type FactoryTask } from '../../core/domain/factory-tasks'
import {
  DEFAULT_CLICKUP_API,
  readFactoryTasks,
  type FactoryTasksRead,
  type PageResult,
} from '../../core/runtime/factory-tasks-fetch'
import type { Block, Tone } from './blocks'

/** What the Tasks tab knows: whether it is open, and the last read of the factory list. */
export type TasksState = {
  isOpen: boolean
  read: FactoryTasksRead | null
  /** When the last read began, so the tab does not re-read on every draw. */
  readAt: number | null
}

export const NO_TASKS: TasksState = { isOpen: false, read: null, readAt: null }

/** How old a read may get before the tab reads again on its next open. */
export const TASKS_REFRESH_MS = 60_000

/** The key that opens the Tasks tab, after the shared tabs' keys. */
export const TASKS_KEY = '5'

/** The number of tasks the tab counts as open: those not yet done. */
export function openTaskCount(read: FactoryTasksRead | null): number {
  if (read === null || !read.ok) return 0
  return read.tasks.filter(t => t.stage !== 'done').length
}

/** Sample tasks, one per stage group, drawn until the token is added. Their names say they are samples. */
export const SAMPLE_TASKS: FactoryTask[] = [
  {
    id: 's1',
    name: 'Sample: stage chart for a task',
    url: '',
    status: 'agent working',
    stage: 'coding',
    noStage: null,
    steps: 5,
  },
  { id: 's2', name: 'Sample: review round on a PR', url: '', status: 'in review', stage: 'in review', noStage: null },
  {
    id: 's3',
    name: 'Sample: wait for a decision',
    url: '',
    status: 'human needed',
    stage: null,
    noStage: 'human needed',
  },
  { id: 's4', name: 'Sample: finished task', url: '', status: 'complete', stage: 'done', noStage: null },
]

/** The ten steps of a task, as the Board names them. */
const STEPS = [
  'Plan',
  'Build draft',
  'Independent review',
  'Dona draft review',
  'Code Review',
  'Bots and CI',
  'AI review and QA',
  'Human reviewers',
  'mirrord check',
  'Merge',
]

/** The groups the Board draws, in its order. */
const GROUPS: [string, string[]][] = [
  ['Needs you', ['human needed']],
  ['Working', ['agent working', 'in review']],
  ['Waiting', ['qa testing', 'qa testing pass', 'qa testing fail', 'ready to merge', 'ready to post']],
  ['Queued', ['intake']],
  ['Paused', ['paused']],
]

/** The Board's progress for a task: a bar of ten cells, the count, and the next step. */
export function progressOf(task: FactoryTask): string {
  const done = task.steps ?? 0
  const bar = '\u25B0'.repeat(done) + '\u25B1'.repeat(10 - done)
  return `${bar} ${done}/10  ${done >= 10 ? 'Done' : `Next: ${STEPS[done]}`}`
}

/** The Tasks tab's blocks, grouped as the Board groups them: a label per group, one row per task with its progress. */
export function tasksBlocks(state: TasksState): Block[] {
  const { read } = state
  if (read === null) return [caption('tasks loading', 'Reading the factory tasks...')]
  if (!read.ok && read.reason === 'not configured')
    return [caption('tasks sample', SAMPLE_NOTE), ...taskLines(SAMPLE_TASKS)]
  if (!read.ok) return [caption('tasks error', `The factory tasks did not load: ${read.reason}.`)]

  const open = read.tasks.filter(t => t.status !== 'complete')
  if (open.length === 0) return [caption('tasks empty', 'No open factory tasks.')]

  const blocks: Block[] = []
  for (const [title, statuses] of GROUPS) {
    const rows = open.filter(t => statuses.includes(t.status.toLowerCase()))
    if (rows.length === 0) continue
    blocks.push({
      kind: 'heading',
      id: `tasks group ${title}`,
      text: title,
      count: rows.length,
      mark: null,
      buttons: [],
      isLabel: true,
    })
    blocks.push(...taskLines(rows))
  }
  return blocks
}

const SAMPLE_NOTE = 'Sample tasks. The Board data is not readable yet; add CLICKUP_API_TOKEN and INBOX_FACTORY_LIST_ID to ~/.zshrc for the live list.'

/** A card's pill tone, as the Board colours it: tasks a person must act on stand out, working ones are amber, the rest quiet. */
function toneOfTask(t: FactoryTask): Tone {
  if (t.noStage === 'human needed') return 'needsYou'
  if (t.noStage === 'paused') return 'muted'
  if (t.stage === 'done') return 'success'
  if (t.status.toLowerCase() === 'agent working') return 'warning'
  return 'muted'
}

/** One task as a card, as the Board draws it: the status pill, the title, the ten-step bar and the next step. */
function taskLines(tasks: FactoryTask[]): Block[] {
  return tasks.map(
    (t): Block => {
      const done = t.steps ?? 0
      return {
        kind: 'card',
        id: `task ${t.id}`,
        pill: t.status,
        tone: toneOfTask(t),
        title: t.name,
        url: t.url,
        done,
        steps: STEPS,
        next: done >= 10 ? 'Done' : `Next: ${STEPS[done]}`,
      }
    },
  )
}

function caption(id: string, text: string): Block {
  return { kind: 'caption', id, text }
}

/**
 * The shell reads one page of the list. The profile supplies `CLICKUP_API_TOKEN`, `INBOX_FACTORY_LIST_ID` and, when
 * set, `INBOX_CLICKUP_API_BASE`, so the token never reaches this code or the command line. The script prints the
 * page's body, then its HTTP status on the last line.
 */
const PAGE_SCRIPT = [
  'source "$HOME/.zshrc" >/dev/null 2>&1',
  'if [ -z "$CLICKUP_API_TOKEN" ] || [ -z "$INBOX_FACTORY_LIST_ID" ]; then echo NOT_CONFIGURED; exit 0; fi',
  `out=$(curl -s -m 15 -H "Authorization: $CLICKUP_API_TOKEN" -w "\\n%{http_code}" "\${INBOX_CLICKUP_API_BASE:-${DEFAULT_CLICKUP_API}}/list/$INBOX_FACTORY_LIST_ID/task?include_closed=false&page=$1")`,
  'printf "%s" "$out"',
].join('\n')

/** Parses the shell's output for one page: its body and status, or why the page did not read. */
export function pageOf(stdout: string): PageResult {
  if (stdout.trim() === 'NOT_CONFIGURED') return { ok: false, reason: 'not configured' }
  const at = stdout.lastIndexOf('\n')
  const status = Number(stdout.slice(at + 1))
  if (at < 0 || !Number.isInteger(status)) return { ok: false, reason: 'no answer' }
  if (status < 200 || status >= 300) return { ok: false, reason: `http ${status}` }
  try {
    return { ok: true, body: JSON.parse(stdout.slice(0, at)) as unknown }
  } catch {
    return { ok: false, reason: 'bad response' }
  }
}

/** Reads the factory list through the shell. `exec` is the look's command runner. */
export function readTasksThroughShell(
  exec: (command: string, args: string[], opts: { timeout: number }) => Promise<{ code: number; stdout: string }>,
): Promise<FactoryTasksRead> {
  return readFactoryTasks(async page => {
    const out = await exec('zsh', ['-c', PAGE_SCRIPT, 'zsh', String(page)], { timeout: 20_000 }).catch(() => null)
    return out === null ? { ok: false, reason: 'unreachable' } : pageOf(out.stdout)
  })
}

/** How many of the ten steps a task is through, as the Board counts them from its status and its PR. */
export function stepsDoneOf(status: string, pr: { draft?: boolean; ci?: string } | undefined): number {
  switch (status) {
    case 'complete':
      return 10
    case 'ready to merge':
      return 9
    case 'qa testing pass':
      return 8
    case 'qa testing':
      return 7
    case 'qa testing fail':
      return 6
    case 'in review':
      return 5
    case 'human needed':
      return 3
    case 'agent working':
      if (pr === undefined) return 1
      if (pr.draft === true) return pr.ci === 'pending' ? 1 : 2
      return 5
    default:
      return 0
  }
}

/** The tasks in the Board's data file, with the Board's progress, or why the file did not read. */
export function tasksOfBoard(raw: string): FactoryTasksRead {
  let data: { tasks?: unknown; prs?: unknown }
  try {
    data = JSON.parse(raw) as typeof data
  } catch {
    return { ok: false, reason: 'bad response' }
  }
  const prs = Array.isArray(data.prs) ? (data.prs as { card?: string; draft?: boolean; ci?: string }[]) : []
  const rows = Array.isArray(data.tasks) ? (data.tasks as { id?: string; name?: string; url?: string; status?: string }[]) : []
  const tasks: FactoryTask[] = []
  for (const r of rows) {
    const task = factoryTaskOf({ id: r.id, name: r.name, url: r.url, status: { status: r.status ?? '' } })
    if (task === null) continue
    tasks.push({ ...task, steps: stepsDoneOf(task.status.toLowerCase(), prs.find(p => p.card === task.id)) })
  }
  return { ok: true, tasks }
}

/** Reads the Board's data file through the shell; when it is missing, reads the factory list from ClickUp. */
export async function readBoardTasksThroughShell(
  exec: (command: string, args: string[], opts: { timeout: number }) => Promise<{ code: number; stdout: string }>,
): Promise<FactoryTasksRead> {
  const out = await exec('zsh', ['-c', 'cat "$HOME/repo/Factory/board/data.json"'], { timeout: 5_000 }).catch(() => null)
  if (out !== null && out.code === 0) {
    const read = tasksOfBoard(out.stdout)
    if (read.ok) return read
  }
  return readTasksThroughShell(exec)
}
