import { expect, test } from 'bun:test'

import { tabFlags } from '../src/tab-flags'
import { allOf, openPanel } from './gpui-stand-in'

test('with the flag on, the tab row draws Asks, Finds, PRs, Tasks, Updates and Flags and leaves the Status tab out', async () => {
  tabFlags.hideStatus = true
  try {
    const panel = await openPanel()
    const ids = allOf(panel.paint())
      .map(n => n.id)
      .filter(id => id?.startsWith('tab ') && id !== 'tab words')

    expect(ids).toEqual(['tab needsYou', 'tab findings', 'tab prs', 'tab tasks', 'tab updates', 'tab flags'])
  } finally {
    tabFlags.hideStatus = false
  }
})
