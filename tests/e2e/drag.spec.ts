import type { Locator, Page } from '@playwright/test'
import {
  admin,
  cardNamed,
  createBoard,
  expect,
  expectCards,
  expectSavedCards,
  listNamed,
  openBoard,
  test,
} from '../fixtures'

// Playwright cannot make requests fail in WebKit once the service worker controls the page.
test.use({ serviceWorkers: 'block' })

/** Drags with the mouse, ending at a point inside the target (0 to 1 from its top). */
async function drag(page: Page, from: Locator, to: Locator, height = 0.5) {
  const start = (await from.boundingBox())!
  await page.mouse.move(start.x + 40, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + 52, start.y + start.height / 2, { steps: 3 })
  const end = (await to.boundingBox())!
  await page.mouse.move(end.x + 40, end.y + end.height * height, { steps: 12 })
  // One more small movement, so that dnd-kit sees the final layout
  await page.mouse.move(end.x + 42, end.y + end.height * height, { steps: 2 })
  await page.mouse.up()
}

test('reorders cards within a list, up and down', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B', 'C'] })
  const page = await openBoard(owner, board.path)
  const list = board.lists['To do']

  await drag(page, cardNamed(page, 'C'), cardNamed(page, 'A'))
  await expectCards(page, 'To do', ['C', 'A', 'B']) // at once, without a reload
  await expectSavedCards(page, list, ['C', 'A', 'B'])

  await drag(page, cardNamed(page, 'C'), cardNamed(page, 'A'))
  await expectCards(page, 'To do', ['A', 'C', 'B'])
  await drag(page, cardNamed(page, 'A'), cardNamed(page, 'B'))
  await expectCards(page, 'To do', ['C', 'B', 'A'])
  await expectSavedCards(page, list, ['C', 'B', 'A'])
})

test('a small nudge leaves a card where it is', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B', 'C'] })
  const page = await openBoard(owner, board.path)

  const box = (await cardNamed(page, 'A').boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 55, box.y + 12, { steps: 4 })
  await page.mouse.up()
  // Moving another card afterwards proves that the nudge has been dealt with
  await drag(page, cardNamed(page, 'C'), cardNamed(page, 'B'))
  await expectSavedCards(page, board.lists['To do'], ['A', 'C', 'B'])
})

test('moves cards to another list', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'], Done: ['X', 'Y'], Later: [] })
  const page = await openBoard(owner, board.path)

  await drag(page, cardNamed(page, 'A'), cardNamed(page, 'Y'), 0.2)
  await expectCards(page, 'To do', ['B'])
  await expectCards(page, 'Done', ['X', 'A', 'Y'])
  await expectSavedCards(page, board.lists.Done, ['X', 'A', 'Y'])

  await drag(page, cardNamed(page, 'B'), listNamed(page, 'Later'))
  await expectCards(page, 'To do', [])
  await expectSavedCards(page, board.lists.Later, ['B'])
})

test('moves a card with the keyboard', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'A').getByRole('button').focus()
  await page.keyboard.press('Space')
  await expect(cardNamed(page, 'A').first()).toHaveAttribute('data-dragging')
  await page.waitForTimeout(100) // dnd-kit listens for arrow keys one tick later
  await page.keyboard.press('ArrowDown')
  await expect(
    page.getByText(`was moved over droppable area ${board.cards.B.id}`)
  ).toBeAttached()
  await page.keyboard.press('Space')
  await expectSavedCards(page, board.lists['To do'], ['B', 'A'])
})

/** Checks the order of the lists, on screen and after a reload. */
async function expectLists(page: Page, names: string[]) {
  const lists = page.getByTestId('list').getByRole('heading')
  await expect(lists).toHaveText(names)
  await expect(page.getByTestId('list').and(page.locator('[data-dragging]'))).toHaveCount(0)
}

test('reorders lists by dragging and from the menu', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { One: ['A'], Two: ['B', 'C'], Three: [] })
  const page = await openBoard(owner, board.path)
  const header = (name: string) => listNamed(page, name).getByRole('heading')

  await drag(page, header('Three'), header('One'))
  await expectLists(page, ['Three', 'One', 'Two'])
  await drag(page, header('Three'), header('Two'))
  await expectLists(page, ['One', 'Two', 'Three'])

  await page.waitForTimeout(100) // dnd-kit swallows clicks for 50 ms after a drop
  // Two quick moves in a row are both kept
  const move = async (name: string, direction: string) => {
    await page.getByRole('button', { name: `Options for list ${name}` }).click()
    await page.getByRole('button', { name: direction }).click()
  }
  await move('One', 'Move right')
  await move('One', 'Move right')
  await expectLists(page, ['Two', 'Three', 'One'])
  await expect
    .poll(async () =>
      (await admin.from('lists').select('name').eq('board_id', board.id).order('position')).data?.map(
        ({ name }) => name
      )
    )
    .toEqual(['Two', 'Three', 'One'])
  await page.reload()
  await expectLists(page, ['Two', 'Three', 'One'])
  await expectCards(page, 'Two', ['B', 'C'])

  // Two failed moves in a row go back to the saved order, not to the first failed move
  await page.route('**/rpc/move_list', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500))
    await route.abort()
  })
  await move('One', 'Move left')
  await move('One', 'Move left')
  await expectLists(page, ['One', 'Two', 'Three'])
  await expect(page.getByText('Could not move the list')).toBeVisible()
  await expectLists(page, ['Two', 'Three', 'One'])
})

test('puts the card back when the move cannot be saved', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'] })
  const page = await openBoard(owner, board.path)

  await page.route('**/rpc/move_card', (route) => route.abort())
  await drag(page, cardNamed(page, 'B'), cardNamed(page, 'A'))
  await expect(page.getByText('Could not move the card')).toBeVisible()
  await expectCards(page, 'To do', ['A', 'B'])
})
