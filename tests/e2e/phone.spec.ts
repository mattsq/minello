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

type Point = { x: number; y: number }
type SendTouch = (type: 'touchstart' | 'touchmove' | 'touchend', point: Point) => Promise<void>

/** Touches the screen itself, which only Chromium offers. The browser scrolls as it would for a finger. */
async function chromiumTouch(page: Page): Promise<SendTouch> {
  const session = await page.context().newCDPSession(page)
  const types = { touchstart: 'touchStart', touchmove: 'touchMove', touchend: 'touchEnd' } as const
  return async (type, point) => {
    await session.send('Input.dispatchTouchEvent', {
      type: types[type],
      touchPoints: type === 'touchend' ? [] : [point],
    })
  }
}

/** Sends the page the events of a touch, as Safari does. The browser itself does not react to them. */
async function webkitTouch(page: Page, start: Point): Promise<SendTouch> {
  // A touch belongs to the element it began on, even after that has moved or gone.
  const target = (
    await page.evaluateHandle(({ x, y }) => document.elementFromPoint(x, y), start)
  ).asElement()!
  return async (type, { x, y }) => {
    const touch = { identifier: 1, clientX: x, clientY: y }
    const touches = type === 'touchend' ? [] : [touch]
    await target.dispatchEvent(type, { touches, targetTouches: touches, changedTouches: [touch] })
  }
}

/**
 * Moves a finger across the screen, after resting it for `holdMs`. Returns whether the
 * page kept the browser from scrolling along.
 */
async function swipe(page: Page, from: Point, to: Point, holdMs: number): Promise<boolean> {
  const isChromium = page.context().browser()!.browserType().name() === 'chromium'
  const send = isChromium ? await chromiumTouch(page) : await webkitTouch(page, from)
  await page.evaluate(() => {
    document.documentElement.dataset.scrollBlocked = 'false'
    window.addEventListener('touchmove', (event) => {
      if (event.defaultPrevented) document.documentElement.dataset.scrollBlocked = 'true'
    })
  })
  await send('touchstart', from)
  await page.waitForTimeout(holdMs)
  for (let step = 1; step <= 15; step++) {
    const part = step / 15
    await send('touchmove', {
      x: from.x + (to.x - from.x) * part,
      y: from.y + (to.y - from.y) * part,
    })
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(150)
  await send('touchend', to)
  return page.evaluate(() => document.documentElement.dataset.scrollBlocked === 'true')
}

async function middleOf(page: Page, title: string) {
  const box = (await cardNamed(page, title).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('press and hold drags a card within a list', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B', 'C'] })
  const page = await openBoard(owner, board.path)

  const isScrollBlocked = await swipe(
    page,
    await middleOf(page, 'C'),
    await middleOf(page, 'A'),
    350
  )
  expect(isScrollBlocked).toBe(true)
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

test('a quick swipe scrolls instead of dragging', async ({ person, browserName }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A', 'B'], Doing: [], Done: [] })
  const page = await openBoard(owner, board.path)

  const start = await middleOf(page, 'A')
  expect(await swipe(page, start, { x: start.x - 120, y: start.y }, 0)).toBe(false)
  // WebKit's simulated touches do not scroll, so there the check above has to do.
  if (browserName === 'chromium') {
    await expect
      .poll(() => page.locator('.lists').evaluate((lists) => lists.scrollLeft))
      .toBeGreaterThan(20)
  }
  await expectSavedCards(page, board.lists['To do'], ['A', 'B'])
})

test('tapping Add keeps the keyboard open for the next card', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': [] })
  const page = await openBoard(owner, board.path)
  const field = page.getByLabel('Card title')

  await page.getByRole('button', { name: 'Add a card' }).tap()
  await expect(field).toBeFocused()
  // A phone closes its keyboard as soon as the field loses focus, even for a moment
  await field.evaluate((input) =>
    input.addEventListener('blur', () => (document.documentElement.dataset.blurred = 'true'))
  )
  for (const title of ['Milk', 'Eggs']) {
    await field.fill(title)
    await page.getByRole('button', { name: 'Add', exact: true }).tap()
    await expect(cardNamed(page, title)).toBeVisible()
  }
  await expect(field).toBeFocused()
  await expect(page.locator('html')).not.toHaveAttribute('data-blurred')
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
