import type { Page } from '@playwright/test'
import {
  addMember,
  admin,
  cardNamed,
  createBoard,
  expect,
  expectCards,
  expectSavedCards,
  listNamed,
  must,
  openBoard,
  test,
} from '../fixtures'

/** Waits until the browser has what it needs to open the app without a connection. */
async function readyForOffline(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
}

function status(page: Page) {
  return page.locator('.board-header').getByRole('status')
}

async function expectReadOnly(page: Page) {
  await expect(status(page)).toHaveText('Offline')
  await expect(page.getByText('You are offline.')).toBeVisible()
  for (const name of ['+ Add a card', '+ Add a list', 'Options for list To do', 'Test board']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  }
}

test('a board turns read-only when the connection drops, and recovers', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'], Done: [] })
  const page = await openBoard(owner, board.path)

  await page.context().setOffline(true)
  await expectReadOnly(page)

  // Dragging does nothing.
  await cardNamed(page, 'A').hover()
  await page.mouse.down()
  await listNamed(page, 'Done').hover()
  await expect(page.locator('.card.overlay')).toHaveCount(0)
  await page.mouse.up()
  await expectCards(page, 'To do', ['A', 'B'])

  await expect(page.getByRole('checkbox', { name: 'Finished: A' })).toBeDisabled()

  // Cards open, but cannot be changed.
  await cardNamed(page, 'A').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Title')).not.toBeEditable()
  await expect(dialog.getByLabel('Assignee')).toBeDisabled()
  await expect(dialog.getByLabel('New item')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // What others did in the meantime appears on reconnecting.
  must(await admin.from('cards').insert({ list_id: board.lists.Done.id, title: 'C', position: 1 }).select())
  await page.context().setOffline(false)
  await expect(status(page)).toHaveText('Live', { timeout: 20_000 })
  await expectCards(page, 'Done', ['C'])
  await expect(page.getByRole('button', { name: '+ Add a list' })).toBeVisible()
})

test('an edit begun before the connection dropped can be saved afterwards', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'A').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill('A, edited')
  await page.context().setOffline(true)
  await expect(dialog.getByText('save when you are connected again')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

  await page.context().setOffline(false)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden() // until then, reloading would ask about the edits
  await expectSavedCards(page, board.lists['To do'], ['A, edited'])
})

test('notices when the server cannot be reached although there is a network', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const page = await openBoard(owner, board.path)
  await readyForOffline(page)

  await page.route('**/rest/v1/**', (route) => route.abort())
  await cardNamed(page, 'B').getByRole('button').focus()
  await page.keyboard.press('Space')
  await expect(page.locator('.card.overlay')).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(300)
  await page.keyboard.press('Space')

  // Even if something else changes while the move is failing
  must(await admin.from('cards').insert({ list_id: board.lists['To do'].id, title: 'C', position: 3 }).select())

  await expect(status(page)).toHaveText('Offline', { timeout: 20_000 })
  await expectCards(page, 'To do', ['A', 'B', 'C'])

  // The copy does not have the move either, because it was never saved.
  await page.context().setOffline(true)
  const other = await page.context().newPage()
  await other.goto(board.path)
  await expectReadOnly(other)
  await expect(listNamed(other, 'To do').locator('.card-title')).toContainText(['A', 'B'])
  await other.close()
  await page.context().setOffline(false)

  await page.unroute('**/rest/v1/**')
  await expect(status(page)).toHaveText('Live', { timeout: 20_000 })
})

test('opens the last loaded board without a connection', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'], Done: [] })
  const page = await openBoard(owner, board.path)
  await readyForOffline(page)

  // The copy includes what changed after the page was opened.
  must(await admin.from('cards').insert({ list_id: board.lists['To do'].id, title: 'B', position: 2 }).select())
  await expectCards(page, 'To do', ['A', 'B'])

  await page.context().setOffline(true)
  await page.reload()
  await expectReadOnly(page)
  await expect(page.getByText('This is the board as it was on')).toBeVisible()
  await expectCards(page, 'To do', ['A', 'B'])
  await cardNamed(page, 'A').click()
  await expect(page.getByRole('dialog').getByLabel('Title')).toHaveValue('A')
  await page.keyboard.press('Escape')

  // The app opens on the boards page, which lists the copies.
  await page.getByRole('link', { name: 'FamilyBoard' }).click()
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  await page.getByRole('link', { name: 'Test board' }).click()
  await expectCards(page, 'To do', ['A', 'B'])

  await page.context().setOffline(false)
  await expect(status(page)).toHaveText('Live', { timeout: 20_000 })
  expect(new URL(page.url()).pathname).toBe(board.path)
})

test('following a link without a connection shows the copy', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)
  await readyForOffline(page)
  await page.getByRole('link', { name: 'FamilyBoard' }).click()
  await expect(page.getByRole('heading', { name: 'My boards' })).toBeVisible()

  await page.context().setOffline(true)
  await page.getByRole('link', { name: 'Test board' }).click()
  await expectReadOnly(page)
  await expectCards(page, 'To do', ['A'])
})

test('logging out removes the copies', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)
  await readyForOffline(page)

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL('/login')
  await page.context().setOffline(true)
  await page.goto(board.path)
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Test board' })).toHaveCount(0)
})

test('losing access to a board removes its copy', async ({ person }) => {
  const [owner, guest] = await Promise.all([person('owner'), person('guest')])
  const board = await createBoard(owner, { 'To do': ['A'] })
  await addMember(board.workspaceId, guest)
  const page = await openBoard(guest, board.path)
  await readyForOffline(page)

  must(await admin.from('workspace_members').delete().eq('user_id', guest.id).select())
  await page.goto('/app/boards')
  await expect(page.getByRole('heading', { name: 'My boards' })).toBeVisible()
  await page.context().setOffline(true)
  await page.goto(board.path)
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Test board' })).toHaveCount(0)
})

test('a copy holds nothing from other boards', async ({ person }) => {
  const owner = await person('owner')
  const open = await createBoard(owner, { 'To do': [] })
  const other = await createBoard(owner, { 'To do': [] })
  const page = await openBoard(owner, open.path)

  const add = async (list: { id: string }, title: string) => {
    const card = { list_id: list.id, title, position: 1 }
    const { id } = must(await admin.from('cards').insert(card).select().single())
    must(await admin.from('checklist_items').insert({ card_id: id, text: `Item: ${title}` }).select())
  }
  await add(other.lists['To do'], 'From the other board')
  await add(open.lists['To do'], 'From this board')
  await expectCards(page, 'To do', ['From this board'])
  await expect(cardNamed(page, 'From this board')).toContainText('0/1 done')

  const saved = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  expect(saved).toContain('From this board')
  expect(saved).not.toContain('From the other board')
})
