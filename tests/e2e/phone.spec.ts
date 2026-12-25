import type { Page } from '@playwright/test'
import {
  cardNamed,
  createBoard,
  expect,
  expectCards,
  expectSavedCards,
  listNamed,
  openBoard,
  test,
} from '../fixtures'

/** Moves a finger across the screen, after resting it for `holdMs`. */
async function swipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  holdMs: number
) {
  const touch = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await send('touchStart', [from])
  await page.waitForTimeout(holdMs)
  for (let step = 1; step <= 15; step++) {
    const part = step / 15
    await send('touchMove', [
      { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part },
    ])
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(150)
  await send('touchEnd', [])
}

async function middleOf(page: Page, title: string) {
  const box = (await cardNamed(page, title).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('press and hold drags a card within a list', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B', 'C'] })
  const page = await openBoard(owner, board.path)

  await swipe(page, await middleOf(page, 'C'), await middleOf(page, 'A'), 350)
  await expectCards(page, 'To do', ['C', 'A', 'B'])
  await expectSavedCards(page, board.lists['To do'], ['C', 'A', 'B'])
})

test('press and hold drags a card to another list', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'], Done: [] })
  const page = await openBoard(owner, board.path)

  const done = (await listNamed(page, 'Done').boundingBox())!
  await swipe(page, await middleOf(page, 'A'), { x: done.x + 40, y: done.y + 40 }, 350)
  await expectSavedCards(page, board.lists.Done, ['A'])
})

test('press and hold on its name drags a list', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { One: ['A'], Two: ['B'] })
  const page = await openBoard(owner, board.path)

  const one = (await listNamed(page, 'One').boundingBox())!
  await swipe(page, { x: one.x + 40, y: one.y + 25 }, { x: one.x + 340, y: one.y + 25 }, 350)
  await expect(page.getByTestId('list').getByRole('heading')).toHaveText(['Two', 'One'])
})

test('a quick swipe scrolls instead of dragging', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'], Doing: [], Done: [] })
  const page = await openBoard(owner, board.path)

  const start = await middleOf(page, 'A')
  await swipe(page, start, { x: start.x - 120, y: start.y }, 0)
  await expect
    .poll(() => page.locator('.lists').evaluate((lists) => lists.scrollLeft))
    .toBeGreaterThan(20)
  await expectSavedCards(page, board.lists['To do'], ['A', 'B'])
})

test('nothing is wider than the screen', async ({ person }) => {
  const owner = await person('somebody-with-quite-a-long-email-address')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)

  for (const path of [board.path, '/app/boards', '/app/tasks', '/app/profile']) {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'Log out' })).toBeInViewport({ ratio: 1 })
    const [content, screen] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ])
    expect(content).toBeLessThanOrEqual(screen)
  }
})
