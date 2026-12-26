import type { Page } from '@playwright/test'
import {
  addMember,
  cardNamed,
  createBoard,
  expect,
  expectCards,
  expectSavedCards,
  openBoard,
  test,
  type Person,
} from '../fixtures'

// What goes wrong when somebody is faster than the connection. Found by `pnpm test:fuzz`.

// Playwright cannot delay requests in WebKit once the service worker controls the page.
test.use({ serviceWorkers: 'block' })

/** Opens a board whose live updates can be held back, and then delivered one by one. */
async function openWithLateUpdates(person: Person, path: string) {
  const page = await person.openPage()
  let isHeld = false
  const held: (() => void)[] = []
  await page.routeWebSocket(/realtime/, (socket) => {
    const server = socket.connectToServer()
    server.onMessage((message) => {
      if (isHeld) held.push(() => socket.send(message))
      else socket.send(message)
    })
  })
  await page.goto(path)
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  return {
    page,
    hold: () => void (isHeld = true),
    waitForHeld: (count: number) => expect.poll(() => held.length).toBeGreaterThanOrEqual(count),
    async deliver() {
      while (held.length > 0) {
        held.shift()!()
        await page.waitForTimeout(50)
      }
      isHeld = false
    },
  }
}

/** Collects every different text that the lists show from now on. */
async function watchLists(page: Page) {
  await page.evaluate(() => {
    const lists = document.querySelector<HTMLElement>('.lists')!
    const states = [lists.innerText]
    Object.assign(window, { states })
    new MutationObserver(() => {
      if (lists.innerText !== states.at(-1)) states.push(lists.innerText)
    }).observe(lists, { childList: true, subtree: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { states: string[] }).states)
}

test('a double click on a card opens it, and presses nothing in it', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'A').locator('.card-body').dblclick()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(200)
  await expect(page.getByLabel('Title')).toHaveValue('A')

  // One press beside the card still closes it
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('late live updates do not move lists back', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { One: [], Two: [], Three: [] })
  const { page, hold, waitForHeld, deliver } = await openWithLateUpdates(owner, board.path)
  const move = async (direction: string) => {
    const isSaved = page.waitForResponse('**/rpc/move_list')
    await page.getByRole('button', { name: 'Options for list One' }).click()
    await page.getByRole('button', { name: `Move ${direction}` }).click()
    await isSaved
  }

  hold()
  await move('right')
  await move('left')
  await waitForHeld(4) // Two lists changed place, twice
  await expect(page.getByTestId('list').getByRole('heading')).toHaveText(['One', 'Two', 'Three'])
  const states = await watchLists(page)
  await deliver()
  expect(await states()).toHaveLength(1)
})

test('late live updates do not bring a deleted card back', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const { page, hold, waitForHeld, deliver } = await openWithLateUpdates(owner, board.path)

  hold()
  await page.getByLabel('Finished: A').check()
  await waitForHeld(1) // Supabase sends no update about a card that is already gone
  await cardNamed(page, 'A').locator('.card-body').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectCards(page, 'To do', ['B'])
  await waitForHeld(2)
  const states = await watchLists(page)
  await deliver()
  expect(await states()).toHaveLength(1)

  // The same updates must not take away what was restored
  await page.getByRole('button', { name: 'Undo' }).click()
  await expectSavedCards(page, board.lists['To do'], ['A', 'B'])
})

test('undo works before the live update about the deletion arrives', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  await addMember(board.workspaceId, partner)
  const { page, hold, waitForHeld, deliver } = await openWithLateUpdates(owner, board.path)

  hold()
  await cardNamed(page, 'A').locator('.card-body').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expectCards(page, 'To do', ['A', 'B'])
  await waitForHeld(2)
  const states = await watchLists(page)
  await deliver()
  expect(await states()).toHaveLength(1)

  // Later changes by others still arrive
  await partner.db.rpc('delete_item', { item_type: 'card', item_id: board.cards.A.id })
  await expectCards(page, 'To do', ['B'])
})

test('changes are saved in the order they were made', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const page = await openBoard(owner, board.path)
  await page.route('**/rest/v1/cards*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })

  const tick = page.waitForResponse('**/rest/v1/cards*')
  await page.getByLabel('Finished: A').check()
  await cardNamed(page, 'A').locator('.card-body').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectCards(page, 'To do', ['B'])
  await tick
  await page.waitForTimeout(200) // Time for the message to appear, if the tick had failed
  await expect(page.locator('.board-notice')).toBeHidden()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Finished: A')).toBeChecked()
})
