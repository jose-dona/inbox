/**
 * The factory's tasks, read from a ClickUp list, and the stage each one is in. The stages are the factory's own
 * ten, in order. A ClickUp status names the stage a task is in, or, for a few, says why it has none.
 */

/** The factory's stages, first to last. */
export const FACTORY_STAGES = [
  'intake',
  'planned',
  'coding',
  'testing',
  'PR open',
  'in review',
  'changes requested',
  'approved',
  'merged',
  'done',
] as const

type FactoryStage = (typeof FACTORY_STAGES)[number]

/** Why a task has no stage: a person must act, or the work is paused. */
type NoStage = 'human needed' | 'paused'

export type FactoryTask = {
  id: string
  name: string
  url: string
  /** The ClickUp status as the list names it. */
  status: string
  /** The stage the task is in, or null when a status does not name one. */
  stage: FactoryStage | null
  /** Set when the status says a person must act, or the work is paused. */
  noStage: NoStage | null
  /** How many of the ten steps the Board counts as done, when the task came from the Board's data. */
  steps?: number
}

/** ClickUp status names of the factory list, as the list configures them, mapped to a stage. */
const STAGE_OF_STATUS: Readonly<Record<string, FactoryStage>> = {
  intake: 'intake',
  'agent working': 'coding',
  'in review': 'in review',
  'qa testing': 'testing',
  'ready to merge': 'approved',
  'ready to post': 'approved',
  complete: 'done',
}

const NO_STAGE_OF_STATUS: Readonly<Record<string, NoStage>> = {
  'human needed': 'human needed',
  paused: 'paused',
}

const textOf = (raw: unknown): string => (typeof raw === 'string' ? raw : '')

const recordOf = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

/** The factory task a row of ClickUp's list response is, or null when the row has no id or name. */
export function factoryTaskOf(raw: unknown): FactoryTask | null {
  const row = recordOf(raw)
  const id = textOf(row.id)
  const name = textOf(row.name).trim()
  if (id === '' || name === '') return null

  const status = textOf(recordOf(row.status).status)
  const key = status.toLowerCase()

  return {
    id,
    name,
    url: textOf(row.url),
    status,
    stage: STAGE_OF_STATUS[key] ?? null,
    noStage: NO_STAGE_OF_STATUS[key] ?? null,
  }
}

/** The factory tasks in a ClickUp list response's `tasks`, in the order ClickUp gave them. */
export function factoryTasksOf(response: unknown): FactoryTask[] {
  const tasks = recordOf(response).tasks
  if (!Array.isArray(tasks)) return []

  return tasks.map(factoryTaskOf).filter((t): t is FactoryTask => t !== null)
}

/**
 * The stage dots a task draws: one per stage, `done` for those the task has passed, `current` for its stage. A task
 * with no stage draws none as current.
 */
export function stageDotsOf(task: Pick<FactoryTask, 'stage'>): ('done' | 'current' | 'todo')[] {
  const at = task.stage === null ? -1 : FACTORY_STAGES.indexOf(task.stage)

  return FACTORY_STAGES.map((_, n) => (n < at ? 'done' : n === at ? 'current' : 'todo'))
}
