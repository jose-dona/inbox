import { describe, expect, test } from 'bun:test'
import { agentsOf, envSummary, envTile, movedOrder, orderedFlags, flagsBlocks, flagsOf, rolloutRank, rolloutTone, NO_FLAGS } from '../src/flags-tab'

const AUTHORED = JSON.stringify([
  { flag: 'chat-a', file: 'libs/x/chat-feature-flags.ts', date: '2026-07-16T10:00:00+00:00' },
  { flag: 'chat-a', file: 'src/other-feature-flags.ts', date: '2026-08-01T10:00:00+00:00' },
  { flag: 'chat-b', file: 'libs/x/chat-feature-flags.ts', date: '2025-12-17T10:00:00+00:00' },
  { flag: 'gone', file: 'a/b-feature-flags.ts', date: '2026-01-01T10:00:00+00:00' },
  { flag: 'unrelated', file: 'a/c-feature-flags.ts', date: '2026-02-02T10:00:00+00:00' },
])
// The leads' notes name chat-a (two leads), chat-b and gone; they do not name `unrelated`.
const AGENTS = 'chat-a dms\nchat-a reviewer\nchat-b sync-threads\ngone nylas\n'

const STATE = JSON.stringify([
  {
    name: 'chat-a',
    link: 'https://example.test/a',
    rollout_status: 'Rolling Out',
    environments: {
      'qa-be': { configured: true, default_rule: { off: 25, on: 75 } },
      'prod-be': { configured: false },
    },
  },
  { name: 'chat-b', link: 'https://example.test/b', rollout_status: 'Released', environments: { 'prod-be': { configured: true, killed: true } } },
])

describe('the Flags tab', () => {
  test('lists each flag a lead names once, with its first-added day, leaves out released ones, and says when Split does not have it', () => {
    const flags = flagsOf(AUTHORED, STATE, AGENTS)
    expect(flags.map(f => [f.name, f.added, f.rollout])).toEqual([
      ['chat-a', '2026-07-16', 'Rolling Out'],
      ['gone', '2026-01-01', 'not in Split'],
    ])
    expect(flags[0]).toMatchObject({ url: 'https://example.test/a', file: 'chat-feature-flags.ts', agents: ['dms', 'reviewer'], envs: ['qa-be: on 75%, off 25%', 'prod-be: not set'] })
    expect(flags[1]).toMatchObject({ url: '', envs: [] })
  })

  test('puts flags still rolling out first and permanent ones last', () => {
    expect(['Permanent', '100% Released', 'Pre-Production', 'Ramping'].sort((a, b) => rolloutRank(a) - rolloutRank(b))).toEqual([
      'Ramping',
      'Pre-Production',
      '100% Released',
      'Permanent',
    ])
  })

  test('reads which leads name each flag', () => {
    expect(agentsOf(AGENTS).get('chat-a')).toEqual(['dms', 'reviewer'])
    expect(agentsOf('\n  \nbad\n').size).toBe(0)
  })

  test('phrases an environment as its split, killed, or not set', () => {
    expect(envSummary({ configured: true, default_rule: { off: 100 } })).toBe('off 100%')
    expect(envSummary({ configured: true, killed: true })).toBe('killed')
    expect(envSummary({ configured: false })).toBe('not set')
  })

  test('colours released flags green, rolling ones amber and the rest quiet', () => {
    expect(rolloutTone('Released')).toBe('success')
    expect(rolloutTone('Rolling Out')).toBe('warning')
    expect(rolloutTone('Pre-Production')).toBe('muted')
  })

  test('draws a card for each flag, and says so while it reads or when it failed', () => {
    const cards = flagsBlocks({ ...NO_FLAGS, flags: flagsOf(AUTHORED, STATE, AGENTS) }).filter(b => b.kind === 'flag')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toMatchObject({ added: 'dms, reviewer  ·  added 2026-07-16 in chat-feature-flags.ts' })
    expect(flagsBlocks({ ...NO_FLAGS, isRefreshing: true })[1]).toMatchObject({ kind: 'caption', id: 'flags loading' })
    expect(flagsBlocks({ ...NO_FLAGS, error: 'Split did not answer' })[1]).toMatchObject({ kind: 'caption', id: 'flags error' })
  })

  test('starts with a bar whose Refresh button shows busy while a refresh runs', () => {
    expect(flagsBlocks(NO_FLAGS)[0]).toMatchObject({ kind: 'flags-bar', count: 0, isBusy: false })
    expect(flagsBlocks({ ...NO_FLAGS, isRefreshing: true })[0]).toMatchObject({ kind: 'flags-bar', isBusy: true })
    expect(flagsBlocks(NO_FLAGS)[1]).toMatchObject({ kind: 'caption', id: 'flags loading' })
  })
})

describe('a flag with no code entry', () => {
  test('is kept when a lead names it, with no date or file', () => {
    const state = JSON.stringify([{ name: 'chat-sync-threads-sd-cleanup', rollout_status: 'Pre-Production', link: 'https://split.example/x', environments: {} }])
    const flags = flagsOf('[]', state, 'chat-sync-threads-sd-cleanup sync-threads\n')
    expect(flags.map(f => [f.name, f.added, f.file, f.agents])).toEqual([['chat-sync-threads-sd-cleanup', '', '', ['sync-threads']]])
  })
})

describe('environments', () => {
  test('shows only the backend ones, qa then staging then prod', () => {
    const state = JSON.stringify([{ name: 'a-flag', rollout_status: 'Ramping', environments: { 'prod-be': { configured: false }, 'prod-fe': { configured: false }, 'staging-be': { configured: false }, 'qa-be': { configured: false } } }])
    expect(flagsOf('[]', state, 'a-flag dms\n')[0]?.envs).toEqual(['qa-be: not set', 'staging-be: not set', 'prod-be: not set'])
  })
})

describe('environment tiles', () => {
  test('name the environment and say how it stands', () => {
    expect(envTile('qa-be: on 100%')).toEqual({ label: 'QA', headline: 'On', detail: '100%', tone: 'success' })
    expect(envTile('staging-be: off 100%')).toEqual({ label: 'Staging', headline: 'Off', detail: '100%', tone: 'warning' })
    expect(envTile('prod-be: not set')).toEqual({ label: 'Prod', headline: 'Not set', detail: '', tone: 'muted' })
    expect(envTile('prod-be: killed')).toMatchObject({ headline: 'Killed', tone: 'error' })
    expect(envTile('prod-be: on 50%, off 50%')).toEqual({ label: 'Prod', headline: 'Mixed', detail: 'on 50%, off 50%', tone: 'working' })
    expect(envTile('qa-be: default_ttl 100%')).toEqual({ label: 'QA', headline: 'default ttl', detail: '100%', tone: 'working' })
  })
})

describe('manual order', () => {
  const flag = (name: string) => ({ name, url: '', rollout: 'Ramping', added: '', file: '', agents: [], envs: [] })
  const flags = ['a', 'b', 'c'].map(flag)
  test('puts the saved names first and the rest after them in the usual order', () => {
    expect(orderedFlags(flags, ['c', 'a']).map(f => f.name)).toEqual(['c', 'a', 'b'])
    expect(orderedFlags(flags, []).map(f => f.name)).toEqual(['a', 'b', 'c'])
  })
  test('moves a flag one place and returns the whole order', () => {
    expect(movedOrder(flags, [], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(movedOrder(flags, ['c', 'a'], 'b', -1)).toEqual(['c', 'b', 'a'])
  })
  test('does not move past either end', () => {
    const order = ['a', 'b']
    expect(movedOrder(flags, order, 'c', 1)).toBe(order)
    expect(movedOrder(flags, order, 'a', -1)).toBe(order)
  })
})
