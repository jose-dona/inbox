import { expect, test } from 'bun:test'
import { factoryTaskOf } from '../../core/domain/factory-tasks'
import type { FactoryTasksRead } from '../../core/runtime/factory-tasks-fetch'
import {
  NO_TASKS,
  SAMPLE_TASKS,
  openTaskCount,
  pageOf,
  progressOf,
  stepsDoneOf,
  tasksBlocks,
  tasksOfBoard,
  type TasksState,
} from '../src/tasks-tab'

const task = (id: string, status: string) =>
  factoryTaskOf({ id, name: `Sample task ${id}`, url: `https://example.test/t/${id}`, status: { status } })!

const read = (tasks: ReturnType<typeof task>[]): FactoryTasksRead => ({ ok: true, tasks })

const stateOf = (r: FactoryTasksRead | null): TasksState => ({ isOpen: true, read: r, readAt: 0 })

test('a task is a card with its status, name, bar count and next step', () => {
  const blocks = tasksBlocks(stateOf(read([{ ...task('1', 'in review'), steps: 5 }])))
  expect(blocks[0]).toMatchObject({ kind: 'heading', text: 'Working', count: 1, isLabel: true })
  expect(blocks[1]).toMatchObject({
    kind: 'card',
    pill: 'in review',
    title: 'Sample task 1',
    url: 'https://example.test/t/1',
    done: 5,
    next: 'Next: Bots and CI',
    steps: expect.arrayContaining(['Plan', 'Merge']),
  })
})

test('a task a person must act on is grouped under Needs you with the needs-you tone', () => {
  const [heading, card] = tasksBlocks(stateOf(read([task('2', 'human needed')])))
  expect(heading).toMatchObject({ kind: 'heading', text: 'Needs you', count: 1 })
  expect(card).toMatchObject({ kind: 'card', pill: 'human needed', tone: 'needsYou' })
})

test('finished tasks are left out, and groups follow the Board order', () => {
  const blocks = tasksBlocks(stateOf(read([task('1', 'complete'), task('2', 'paused'), task('3', 'agent working')])))
  const groups = blocks.filter(b => b.kind === 'heading').map(b => (b as { text: string }).text)
  expect(groups).toEqual(['Working', 'Paused'])
  expect(blocks.filter(b => b.kind === 'card').length).toBe(2)
})

test('the Board counts steps from the status and the PR', () => {
  expect(stepsDoneOf('agent working', undefined)).toBe(1)
  expect(stepsDoneOf('agent working', { draft: true, ci: 'pending' })).toBe(1)
  expect(stepsDoneOf('agent working', { draft: true, ci: 'passing' })).toBe(2)
  expect(stepsDoneOf('qa testing pass', undefined)).toBe(8)
  expect(stepsDoneOf('complete', undefined)).toBe(10)
  expect(progressOf({ ...task('1', 'complete'), steps: 10 })).toContain('10/10  Done')
})

test('the Board data file parses to tasks with their progress', () => {
  const raw = JSON.stringify({
    tasks: [{ id: 'A', name: 'One', url: 'u', status: 'agent working' }],
    prs: [{ card: 'A', draft: false, ci: 'passing' }],
  })
  expect(tasksOfBoard(raw)).toMatchObject({ ok: true, tasks: [{ id: 'A', steps: 5 }] })
  expect(tasksOfBoard('not json')).toEqual({ ok: false, reason: 'bad response' })
})

test('a read that has not landed yet shows a loading line', () => {
  expect(tasksBlocks(stateOf(null))).toEqual([expect.objectContaining({ kind: 'caption', id: 'tasks loading' })])
})

test('without a token the tab shows labelled sample tasks and says where to add the token', () => {
  const blocks = tasksBlocks(stateOf({ ok: false, reason: 'not configured' }))
  expect(blocks[0]).toMatchObject({ kind: 'caption', id: 'tasks sample' })
  expect((blocks[0] as { text: string }).text).toContain('~/.zshrc')
  expect(blocks.filter(b => b.kind === 'card').length).toBe(SAMPLE_TASKS.length)
})

test('an empty list says so', () => {
  const blocks = tasksBlocks(stateOf(read([])))
  expect(blocks.at(-1)).toMatchObject({ kind: 'caption', id: 'tasks empty' })
})

test('the tab badge counts the tasks not yet done', () => {
  expect(openTaskCount(read([task('1', 'intake'), task('2', 'complete')]))).toBe(1)
  expect(openTaskCount(null)).toBe(0)
  expect(openTaskCount({ ok: false, reason: 'http 401' })).toBe(0)
})

test('a page of the list parses to its body, and an error to its reason', () => {
  expect(pageOf('{"tasks":[],"last_page":true}\n200')).toEqual({ ok: true, body: { tasks: [], last_page: true } })
  expect(pageOf('{"err":"x"}\n401')).toEqual({ ok: false, reason: 'http 401' })
  expect(pageOf('NOT_CONFIGURED')).toEqual({ ok: false, reason: 'not configured' })
  expect(pageOf('not json\n200')).toEqual({ ok: false, reason: 'bad response' })
})

test('the closed state reads nothing', () => {
  expect(NO_TASKS.isOpen).toBe(false)
  expect(NO_TASKS.read).toBeNull()
})
