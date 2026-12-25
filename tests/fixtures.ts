import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test'
import { createServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../lib/db/database.types'
import type { Card, List } from '../lib/db/types'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

/** Bypasses row-level security. For setting up and checking data only. */
export const admin = createClient<Database>(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

export interface Person {
  id: string
  email: string
  /** Supabase client that acts as this person, with row-level security. */
  db: SupabaseClient<Database>
  /** Opens a separate, logged-in browser session for this person. */
  openPage: () => Promise<Page>
}

/** Fails the test if a setup query failed. */
export function must<Result extends { data: unknown; error: unknown }>({ data, error }: Result) {
  if (error || data === null) throw new Error(`Setup failed: ${JSON.stringify(error)}`)
  return data as NonNullable<Extract<Result, { error: null }>['data']>
}

export function uniqueEmail(name: string) {
  return `${name}-${crypto.randomUUID().slice(0, 8)}@example.com`
}

async function createPerson(
  name: string,
  newPage: (cookies: { name: string; value: string }[]) => Promise<Page>
): Promise<Person> {
  const email = uniqueEmail(name)
  const password = crypto.randomUUID()
  const { user } = must(
    await admin.auth.admin.createUser({ email, password, email_confirm: true })
  )

  // Logging in through the server client yields the same cookies that the app uses.
  const cookies = new Map<string, string>()
  const db = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (changed) => changed.forEach(({ name, value }) => cookies.set(name, value)),
    },
  })
  must(await db.auth.signInWithPassword({ email, password }))

  return {
    id: user.id,
    email,
    db,
    openPage: () => newPage([...cookies].map(([name, value]) => ({ name, value }))),
  }
}

export const test = base.extend<{ person: (name: string) => Promise<Person> }>({
  person: async ({ browser, contextOptions, baseURL }, provide) => {
    const contexts: Awaited<ReturnType<Browser['newContext']>>[] = []
    await provide((name) =>
      createPerson(name, async (cookies) => {
        const context = await browser.newContext(contextOptions)
        contexts.push(context)
        await context.addCookies(cookies.map((cookie) => ({ ...cookie, url: baseURL! })))
        return context.newPage()
      })
    )
    await Promise.all(contexts.map((context) => context.close()))
  },
})

export { expect }

export async function createWorkspace(owner: Person): Promise<string> {
  const { error } = await owner.db.rpc('ensure_workspace')
  if (error) throw error
  return must(await owner.db.from('workspaces').select('id').single()).id
}

/** Makes a board through the API: `{ 'To do': ['a', 'b'], Done: [] }`. */
export async function createBoard(owner: Person, content: Record<string, string[]>) {
  const workspaceId = await createWorkspace(owner)
  const board = must(
    await owner.db
      .from('boards')
      .insert({ name: 'Test board', workspace_id: workspaceId })
      .select()
      .single()
  )
  const lists: Record<string, List> = {}
  const cards: Record<string, Card> = {}
  for (const [index, [name, titles]] of Object.entries(content).entries()) {
    lists[name] = must(
      await owner.db
        .from('lists')
        .insert({ name, board_id: board.id, position: index + 1 })
        .select()
        .single()
    )
    if (titles.length === 0) continue
    const rows = titles.map((title, i) => ({
      title,
      list_id: lists[name].id,
      position: i + 1,
    }))
    for (const card of must(await owner.db.from('cards').insert(rows).select())) {
      cards[card.title] = card
    }
  }
  return { id: board.id, workspaceId, lists, cards, path: `/app/board/${board.id}` }
}

export async function addMember(workspaceId: string, member: Person) {
  must(
    await admin
      .from('workspace_members')
      .insert({ workspace_id: workspaceId, user_id: member.id })
      .select()
  )
}

/** Opens a board and waits until it receives live updates. */
export async function openBoard(person: Person, path: string): Promise<Page> {
  const page = await person.openPage()
  await page.goto(path)
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  return page
}

export function listNamed(page: Page, name: string): Locator {
  return page.getByRole('region', { name, exact: true })
}

export function cardNamed(page: Page, title: string): Locator {
  return page.getByTestId('card').filter({ hasText: title })
}

/** Checks the cards of a list, in order. */
export async function expectCards(page: Page, list: string, titles: string[]) {
  await expect(listNamed(page, list).locator('.card-title')).toHaveText(titles)
}

/** Checks the saved order in the database, then what the page shows after a reload. */
export async function expectSavedCards(page: Page, list: List, titles: string[]) {
  await expect
    .poll(async () =>
      must(
        await admin.from('cards').select('title').eq('list_id', list.id).order('position')
      ).map((card) => card.title)
    )
    .toEqual(titles)
  await page.reload()
  await expectCards(page, list.name, titles)
}
