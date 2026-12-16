import { describe, expect, test } from 'bun:test'
import {
  agentOfCwd,
  cardNamesOf,
  factoryEventsOf,
  mergeUpdates,
  reportsOf,
  unreadCount,
  updatesBlocks,
  updatesOf,
  NO_UPDATES,
} from '../src/updates-tab'

const line = (ts: string, to: string, msg: string) => JSON.stringify({ ts, to, type: 'update', msg })
const FILE = [
  line('2026-12-16T00:07:34.439Z', 'dona', 'first'),
  line('2026-12-16T00:08:00.000Z', 'builder', 'not for the owner'),
  'not json',
  line('2026-12-16T05:19:27.958Z', 'dona', 'second'),
].join('\n')

describe('the Updates tab', () => {
  test('keeps only messages to the owner and skips bad lines, and a merge puts the newest first', () => {
    expect(mergeUpdates(updatesOf(FILE)).map(u => u.text)).toEqual(['second', 'first'])
  })

  test('hides dismissed messages from the blocks and the count', () => {
    const items = mergeUpdates(updatesOf(FILE))
    const state = { ...NO_UPDATES, items, dismissed: ['2026-12-16T05:19:27.958Z'] }
    expect(unreadCount(state)).toBe(1)
    const cards = updatesBlocks(state, Date.parse('2026-12-16T01:07:34.439Z')).filter(b => b.kind === 'update')
    expect(cards).toEqual([
      {
        kind: 'update',
        id: '2026-12-16T00:07:34.439Z',
        text: 'first',
        by: 'Coordinator',
        ago: expect.any(String),
        label: 'Dismiss',
      },
    ])
  })

  test('names the sender and the PR, and leads with a Dismiss all bar', () => {
    const files = [JSON.stringify({ ts: '2026-12-16T00:00:00.000Z', to: 'dona', msg: 'm', pr: 7, from: 'reviewer' })].join('\n')
    const blocks = updatesBlocks({ ...NO_UPDATES, items: mergeUpdates(updatesOf(files)) })
    expect(blocks[0]).toMatchObject({ kind: 'updates-bar', count: 1, label: 'Dismiss all' })
    expect(blocks[1]).toMatchObject({ kind: 'update', by: 'Reviewer · PR #7' })
  })

  test('adds builders\' handbacks to the coordinator, named by kind, card and PR, and leaves system events out', () => {
    const lines = [
      JSON.stringify({ ts: '2026-12-16T01:00:00.000Z', to: 'coordinator', type: 'handback', card: 'c1', pr: 9, msg: 'pushed' }),
      JSON.stringify({ ts: '2026-12-16T01:01:00.000Z', to: 'coordinator', type: 'ci_settled', pr: 9, msg: 'ci noise' }),
      JSON.stringify({ ts: '2026-12-16T01:02:00.000Z', to: 'coordinator', type: 'card_new', msg: 'system noise' }),
    ].join('\n')
    const cards = cardNamesOf(JSON.stringify({ cards: [{ id: 'c1', name: 'Fix the thing' }] }))
    const blocks = updatesBlocks({ ...NO_UPDATES, items: mergeUpdates(updatesOf(lines)), cards })
    expect(blocks.filter(b => b.kind === 'update')).toEqual([
      expect.objectContaining({ text: 'pushed', by: 'Builder · handed back · Fix the thing · PR #9' }),
    ])
  })

  test('files an agent\'s finished-work report under the lead it ran in', () => {
    const file = [
      JSON.stringify({ at: 1000, title: 'Fixed the retry', body: 'two files', status: 'done', next: 'merge', cwd: '/Users/x/repo/Factory/leads/dms' }),
      JSON.stringify({ at: 2000, title: '', status: 'done' }),
      'not json',
    ].join('\n')
    const [r, ...rest] = reportsOf(file)
    expect(rest).toEqual([])
    expect(r).toMatchObject({ from: 'dms', kind: 'done', text: 'Fixed the retry — two files Next: merge' })
    expect(agentOfCwd('/Users/x/worktrees/clickup/factory-1')).toBe('builder')
    expect(agentOfCwd('/Users/x/repo/other')).toBe('other')
  })

  test('takes our factory\'s task and PR changes and leaves out added tasks', () => {
    const file = [
      JSON.stringify({ at: '2026-12-16T01:00:00.000Z', kind: 'task', ref: 'A', text: 'A: intake → human needed' }),
      JSON.stringify({ at: '2026-12-16T01:00:00.000Z', kind: 'task-added', ref: 'B', text: 'B added (intake)' }),
      JSON.stringify({ at: '2026-12-16T02:00:00.000Z', kind: 'pr-opened', ref: 'C', text: 'PR C opened' }),
    ].join('\n')
    const items = factoryEventsOf(file)
    expect(items.map(u => [u.from, u.kind])).toEqual([['factory', 'task'], ['factory', 'PR opened']])
    expect(new Set(items.map(u => u.id)).size).toBe(2)
  })

  test('merges every source, newest first', () => {
    const a = reportsOf(JSON.stringify({ at: 5000, title: 'old report', cwd: '/x/leads/dms' }))
    const b = factoryEventsOf(JSON.stringify({ at: '2026-12-16T01:00:00.000Z', kind: 'task', text: 'newer' }))
    expect(mergeUpdates(a, b).map(u => u.text)).toEqual(['newer', 'old report'])
  })

  test('says so when nothing is left and while it reads', () => {
    expect(updatesBlocks(NO_UPDATES)[0]).toMatchObject({ kind: 'caption', id: 'updates loading' })
    expect(updatesBlocks({ ...NO_UPDATES, items: [] })[0]).toMatchObject({ kind: 'caption', id: 'updates empty' })
  })
})
