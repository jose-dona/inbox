import { describe, expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { factoryTaskOf, factoryTasksOf, stageDotsOf, FACTORY_STAGES } from '../core/domain/factory-tasks'
import { readFactoryTasks } from '../core/runtime/factory-tasks-fetch'

const row = (id: string, status: string) => ({
  id,
  name: `Sample task ${id}`,
  url: `https://example.test/t/${id}`,
  status: { status },
})

describe('factory tasks', () => {
  test('each ClickUp status maps to its stage, or to why it has none', () => {
    const stage = (status: string) => factoryTaskOf(row('1', status))?.stage
    expect(stage('intake')).toBe('intake')
    expect(stage('agent working')).toBe('coding')
    expect(stage('in review')).toBe('in review')
    expect(stage('qa testing')).toBe('testing')
    expect(stage('ready to merge')).toBe('approved')
    expect(stage('complete')).toBe('done')
    expect(factoryTaskOf(row('1', 'human needed'))?.noStage).toBe('human needed')
    expect(factoryTaskOf(row('1', 'paused'))?.noStage).toBe('paused')
  })

  test('a status nobody mapped keeps its name and draws no stage', () => {
    const task = factoryTaskOf(row('1', 'some new status'))
    expect(task?.status).toBe('some new status')
    expect(task?.stage).toBeNull()
    expect(task?.noStage).toBeNull()
  })

  test('a row with no id or name is left out of the list', () => {
    const tasks = factoryTasksOf({
      tasks: [row('1', 'intake'), { status: { status: 'intake' } }, { id: '3', name: ' ' }],
    })
    expect(tasks.map(t => t.id)).toEqual(['1'])
  })

  test('the stage dots mark the passed stages, the current one, and the rest', () => {
    const dots = stageDotsOf({ stage: 'in review' })
    expect(dots.length).toBe(FACTORY_STAGES.length)
    expect(dots.filter(d => d === 'done').length).toBe(FACTORY_STAGES.indexOf('in review'))
    expect(dots[FACTORY_STAGES.indexOf('in review')]).toBe('current')
    expect(stageDotsOf({ stage: null }).includes('current')).toBe(false)
  })

  test('a read follows the pages until the last one', async () => {
    const asked: number[] = []
    const pages = [
      { tasks: [row('1', 'intake')], last_page: false },
      { tasks: [row('2', 'complete')], last_page: true },
    ]
    const readPage = async (page: number) => {
      asked.push(page)
      return { ok: true as const, body: pages[page] }
    }

    const read = await readFactoryTasks(readPage)

    expect(read.ok && read.tasks.map(t => t.id)).toEqual(['1', '2'])
    expect(asked).toEqual([0, 1])
  })

  test('a failed page fails the whole read with its reason', async () => {
    const read = await readFactoryTasks(async () => ({ ok: false as const, reason: 'http 401' }))
    expect(read).toEqual({ ok: false, reason: 'http 401' })
  })

  test('a list that never ends stops at the page limit', async () => {
    const read = await readFactoryTasks(async () => ({ ok: true as const, body: { tasks: [], last_page: false } }))
    expect(read).toEqual({ ok: false, reason: 'too many pages' })
  })
})
