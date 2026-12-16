import { factoryTasksOf, type FactoryTask } from '../domain/factory-tasks'

/** The API a ClickUp token reads, unless the profile names another. */
export const DEFAULT_CLICKUP_API = 'https://api.clickup.com/api/v2'

/** The most pages of a list the read follows, so a list that never ends cannot hang a look. */
const MAX_PAGES = 20

/** One page of the list: its body, or why it could not be read. The caller keeps the token out of this. */
export type PageResult = { ok: true; body: unknown } | { ok: false; reason: string }

export type FactoryTasksRead = { ok: true; tasks: FactoryTask[] } | { ok: false; reason: string }

/**
 * Reads every open task of the list, page by page, through `readPage`. A failed page fails the whole read, so a look
 * keeps the tasks it had rather than show half a list. The page reader does the fetching and holds the credentials.
 */
export async function readFactoryTasks(readPage: (page: number) => Promise<PageResult>): Promise<FactoryTasksRead> {
  const tasks: FactoryTask[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await readPage(page)
    if (!res.ok) return { ok: false, reason: res.reason }

    tasks.push(...factoryTasksOf(res.body))
    const body = typeof res.body === 'object' && res.body !== null ? (res.body as { last_page?: unknown }) : {}
    if (body.last_page === true) return { ok: true, tasks }
  }

  return { ok: false, reason: 'too many pages' }
}
