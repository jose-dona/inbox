import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { isLeftOut, splitLinked } from '../core/domain/pr-fetch'

const links = (prs: string[]) => ({ prs, prOrder: null }) as never

test('the tab leaves out PRs of the dmj-skills repository, and keeps the others', () => {
  const refs = ['time-loop/dmj-skills#139', 'time-loop/clickup#113559']
  expect(isLeftOut({ views: {} }, refs[0]!)).toBe(true)
  expect(isLeftOut({ views: {} }, refs[1]!)).toBe(false)
  expect(splitLinked({ views: {} }, links(refs)).tracked).toEqual([refs[1]!])
})
