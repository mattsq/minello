import type { Locator, Page, Request } from '@playwright/test'
import { admin, must, type Person } from '../fixtures'
import type { Random } from './random'

/** What a board shows: lists in order, and their cards in order, such as "c001 done 1/2 +text". */
export type Shown = { list: string; cards: string[] }[]

/** What should be on the board, when only one person uses it and nothing fails. */
export class Model {
  lists: { name: string; cards: string[] }[] = []
  done = new Set<string>()
  items = new Map<string, boolean[]>()
  descriptions = new Map<string, string>()

  constructor(lists: Record<string, string[]>) {
    this.lists = Object.entries(lists).map(([name, cards]) => ({ name, cards: [...cards] }))
  }

  list = (name: string) => this.lists.find((list) => list.name === name)!
  listOf = (card: string) => this.lists.find((list) => list.cards.includes(card))!

  moveCard(card: string, to: string, before: string | null) {
    const from = this.listOf(card)
    from.cards = from.cards.filter((other) => other !== card)
    const { cards } = this.list(to)
    const index = before ? cards.indexOf(before) : -1
    cards.splice(index === -1 ? cards.length : index, 0, card)
  }

  moveList(name: string, before: string | null) {
    const list = this.list(name)
    this.lists = this.lists.filter((other) => other !== list)
    const index = this.lists.findIndex((other) => other.name === before)
    this.lists.splice(index === -1 ? this.lists.length : index, 0, list)
  }

  shown(): Shown {
    return this.lists.map(({ name, cards }) => ({
      list: name,
      cards: cards.map((card) =>
        describe(
          card,
          this.done.has(card),
          this.items.get(card) ?? [],
          this.descriptions.get(card) ?? ''
        )
      ),
    }))
  }
}

function describe(title: string, isDone: boolean, items: boolean[], description: string) {
  const progress = items.length > 0 ? ` ${items.filter(Boolean).length}/${items.length}` : ''
  return `${title}${isDone ? ' done' : ''}${progress}${description && ` +${description}`}`
}

/** What the database holds. */
export async function savedBoard(boardId: string): Promise<Shown> {
  const lists = must(
    await admin
      .from('lists')
      .select(
        'id, name, position, cards(id, title, description, position, is_done, checklist_items(is_done))'
      )
      .eq('board_id', boardId)
  )
  type Row = { id: string; position: number }
  const inOrder = (a: Row, b: Row) => a.position - b.position || (a.id < b.id ? -1 : 1)
  return lists.sort(inOrder).map((list) => ({
    list: list.name,
    cards: list.cards.sort(inOrder).map((card) =>
      describe(
        card.title,
        card.is_done,
        card.checklist_items.map((item) => item.is_done),
        card.description ?? ''
      )
    ),
  }))
}

/** Reads the board from the page. Runs in the browser. */
function readBoard(): Shown {
  return [...document.querySelectorAll<HTMLElement>('[data-testid=list]')].map((list) => ({
    list: list.getAttribute('aria-label')!,
    cards: [...list.querySelectorAll<HTMLElement>('[data-testid=card]')].map((card) => {
      const progress = card.querySelector('[data-testid=checklist-progress]')?.textContent
      const description = card.querySelector('.card-description')?.textContent
      const isDone = card.querySelector<HTMLInputElement>('.card-check input')!.checked
      return [
        card.querySelector('.card-title')!.textContent,
        isDone && 'done',
        progress?.replace(' done', ''),
        description && `+${description}`,
      ]
        .filter(Boolean)
        .join(' ')
    }),
  }))
}

declare global {
  interface Window {
    /** Every different state that the board was in since the page was loaded. */
    boardStates: string[]
  }
}

/** Keeps every state that the board shows, except during a drag or while cards are hidden. In the browser. */
function recordHistory(readBoard: string) {
  const read = new Function(`return (${readBoard})()`)
  window.boardStates = []
  const look = () => {
    requestAnimationFrame(look)
    const search = document.querySelector<HTMLInputElement>('.search')
    if (!search || search.value.trim()) return
    if (document.querySelector('[data-dragging], .hide-finished[aria-pressed=true]')) return
    const state = JSON.stringify(read())
    if (state !== window.boardStates.at(-1)) window.boardStates.push(state)
  }
  look()
}

export interface PlayerOptions {
  random: Random
  log: (line: string) => void
  /** Makes a name that no other list, card or item has. */
  newName: (kind: string) => string
  /** Kept in step with what this person does, when they are the only one. */
  model: Model | null
  /** The card that somebody used last. Shared by everybody on the board. */
  recent: { card: string | null }
  /** The chance that a save fails. */
  failures: number
  /** Drag with a finger instead of the mouse. */
  isTouch: boolean
}

interface Pointer {
  down: (x: number, y: number) => Promise<void>
  move: (x: number, y: number, steps: number) => Promise<void>
  up: () => Promise<void>
}

function mouseOf({ mouse }: Page): Pointer {
  return {
    async down(x, y) {
      await mouse.move(x, y)
      await mouse.down()
    },
    move: (x, y, steps) => mouse.move(x, y, { steps }),
    up: () => mouse.up(),
  }
}

/** Chromium only. */
async function fingerOf(page: Page): Promise<Pointer> {
  const session = await page.context().newCDPSession(page)
  let at = { x: 0, y: 0 }
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at] })
  return {
    async down(x, y) {
      at = { x, y }
      await send('touchStart')
      await page.waitForTimeout(260) // Press and hold to drag
    },
    async move(x, y, steps) {
      const from = at
      for (let step = 1; step <= steps; step++) {
        const part = step / steps
        at = { x: from.x + (x - from.x) * part, y: from.y + (y - from.y) * part }
        await send('touchMove')
      }
    },
    up: async () => void (await send('touchEnd')),
  }
}

/** Somebody who uses a board at random, through the page alone. */
export class Player {
  problems: string[] = []
  private pointer: Pointer
  private pending = 0
  private lastRequest = 0
  /** Whether drops, reloads and the like may have made saves fail. */
  isCalm = false
  /** How many changes this person made since the page was loaded. */
  private changes = 0
  private undoModel: (() => Promise<void>) | null = null

  private constructor(
    readonly name: string,
    readonly page: Page,
    private options: PlayerOptions
  ) {
    this.pointer = mouseOf(page)
  }

  static async open(name: string, person: Person, path: string, options: PlayerOptions) {
    const player = new Player(name, await person.openPage(), options)
    await player.watch()
    if (options.isTouch) player.pointer = await fingerOf(player.page)
    await player.page.goto(path, { timeout: 20_000 })
    await player.page.getByText('Live', { exact: true }).waitFor({ timeout: 10_000 })
    return player
  }

  private async watch() {
    const { page, options } = this
    page.setDefaultTimeout(1500)
    if (options.model) {
      await page.addInitScript(`(${recordHistory})(${JSON.stringify(String(readBoard))})`)
    }
    page.on('pageerror', (error) => this.problems.push(`page error: ${error.stack ?? error}`))
    page.on('console', (message) => {
      if (message.type() !== 'error' || options.failures > 0) return
      const text = message.text()
      // With two people, one may change what the other has just deleted.
      const isClash =
        !options.model && /Failed to load resource|P0002|PGRST116|23503|42501/.test(text)
      if (isClash) options.log(`  (${this.name}: ${text.slice(0, 80)})`)
      else this.problems.push(`console: ${text.slice(0, 400)}`)
    })
    page.on('dialog', (dialog) => {
      if (dialog.type() === 'beforeunload') return void dialog.accept()
      const accept = this.isCalm || options.random.chance(0.7)
      options.log(`  ${accept ? 'accepts' : 'refuses'} "${dialog.message()}"`)
      void (accept ? dialog.accept() : dialog.dismiss())
    })
    const finished = (request: Request) => {
      if (request.url().includes('/rest/v1/')) this.pending -= 1
      this.lastRequest = Date.now()
    }
    page.on('request', (request) => {
      if (request.url().includes('/rest/v1/')) this.pending += 1
    })
    page.on('requestfinished', finished)
    page.on('requestfailed', finished)

    // Answers and live updates take a varying time, so that they overtake each other.
    const delay = () => options.random.below(options.random.chance(0.3) ? 1500 : 80)
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    await page.route('**/rest/v1/**', async (route) => {
      const isRead = route.request().method() === 'GET'
      try {
        await sleep(delay() / 2)
        if (!this.isCalm && !isRead && options.random.chance(options.failures)) {
          options.log(
            `  (${this.name}: ${route.request().url().split('/v1/')[1].slice(0, 30)} fails)`
          )
          return await route.abort()
        }
        const response = await route.fetch()
        await sleep(delay() / 2)
        await route.fulfill({ response })
      } catch {
        // The page was closed or reloaded meanwhile.
      }
    })
    await page.routeWebSocket(/realtime/, (socket) => {
      const server = socket.connectToServer()
      let queue = Promise.resolve()
      server.onMessage((message) => {
        queue = queue.then(() => sleep(delay() / 2)).then(() => socket.send(message))
      })
    })
  }

  private get r() {
    return this.options.random
  }

  shown() {
    return this.page.evaluate(readBoard)
  }

  private async reading() {
    const shown = await this.shown()
    const lists = shown.map(({ list, cards }) => ({
      name: list,
      cards: cards.map((card) => card.split(' ')[0]),
    }))
    return { lists, cards: lists.flatMap((list) => list.cards) }
  }

  /** A card, and often the one that was used last: quick changes to one thing clash most. */
  private pickCard(cards: string[]) {
    const { recent } = this.options
    const card =
      recent.card && cards.includes(recent.card) && this.r.chance(0.7)
        ? recent.card
        : this.r.pick(cards)
    recent.card = card
    return card
  }

  private card = (title: string) => this.page.getByTestId('card').filter({ hasText: title })
  private list = (name: string) => this.page.getByRole('region', { name, exact: true })

  /** Does one thing. Things that turn out to be impossible, such as a card that is gone, are skipped. */
  async act() {
    const action = this.r.weighted([
      ['addCards', 4],
      ['addList', 1],
      ['renameList', 1],
      ['moveList', 2],
      ['dragList', 2],
      ['deleteList', 0.5],
      ['toggle', 4],
      ['dragCard', 7],
      ['keyboardDrag', 2],
      ['editCard', 6],
      ['deleteCard', 2],
      ['undo', 3],
      ['search', 1.5],
      ['hideFinished', 1],
      ['reload', 0.5],
      ['focusAgain', 1],
      ['loseConnection', this.options.failures > 0 ? 2 : 0],
    ] as const)
    try {
      await this[action]()
    } catch (error) {
      const message = String(error).replace(/\x1b\[\d+m/g, '')
      if (this.options.model || !/Timeout|boundingBox|not attached/.test(message)) {
        this.problems.push(`${action}: ${message.slice(0, 900)}`)
      } else {
        this.options.log(`  ${this.name} could not ${action}: ${message.split('\n')[0]}`)
      }
    }
    if (this.r.chance(0.4)) await this.page.waitForTimeout(this.r.below(500))
  }

  private say(text: string) {
    this.options.log(`${this.name} ${text}`)
  }

  /**
   * Each change may alter the board once. If it altered more often, something jumped back and
   * forth, such as a card that returns to its old place until the move is saved.
   */
  private async checkHistory() {
    if (!this.options.model) return
    const history = await this.page.evaluate(() => window.boardStates)
    if (history.length - 1 > this.changes) {
      const states = history.map((state) =>
        (JSON.parse(state) as Shown).map(({ list, cards }) => `${list}[${cards}]`).join(' ')
      )
      this.problems.push(
        `The board changed ${history.length - 1} times after ${this.changes} changes:\n${states.join('\n')}`
      )
    }
  }

  private async addCards() {
    const { lists } = await this.reading()
    if (lists.length === 0) return this.addList()
    const list = this.r.pick(lists).name
    const count = 1 + this.r.below(3)
    const form = this.list(list)
    await form.getByRole('button', { name: '+ Add a card' }).click()
    const field = form.getByLabel('Card title')
    for (let i = 0; i < count; i++) {
      const title = this.options.newName('c')
      this.say(`adds ${title} to ${list}`)
      await field.fill(title)
      this.changes += 1
      await field.press('Enter')
      if (this.r.chance(0.2)) await field.press('Enter')
      // Pressing Enter does nothing while the last one is being saved, so wait like a person would.
      await form.getByRole('button', { name: 'Add', exact: true }).waitFor({ timeout: 5000 })
      this.options.model?.list(list).cards.push(title)
    }
    if (this.r.chance(0.5)) await field.press('Escape')
    else await form.getByRole('button', { name: 'Cancel' }).click()
  }

  private async addList() {
    const name = this.options.newName('l')
    this.say(`adds list ${name}`)
    await this.clearSearch()
    this.changes += 1
    await this.page.getByRole('button', { name: '+ Add a list' }).click()
    await this.page.getByLabel('List name').last().fill(name)
    await this.page.keyboard.press('Enter')
    await this.list(name).waitFor({ timeout: 5000 })
    this.options.model?.lists.push({ name, cards: [] })
  }

  private async renameList() {
    const { lists } = await this.reading()
    if (lists.length === 0) return
    const list = this.r.pick(lists).name
    const name = this.options.newName('l')
    const ending = this.r.pick(['Enter', 'Escape', 'blur'] as const)
    this.say(`renames ${list} to ${name}, ending with ${ending}`)
    await this.list(list).getByRole('heading').getByRole('button').click()
    this.changes += 1
    const field = this.page.getByLabel('List name').and(this.page.locator('.list-header input'))
    await field.fill(name)
    if (ending === 'blur') await field.blur()
    else await field.press(ending)
    if (ending === 'Escape') return
    await this.list(name).waitFor({ timeout: 5000 })
    if (this.options.model) this.options.model.list(list).name = name
  }

  private async moveList() {
    const { lists } = await this.reading()
    if (lists.length < 2) return
    const index = this.r.below(lists.length)
    const { name } = lists[index]
    const direction =
      index === 0 ? 'right' : index === lists.length - 1 ? 'left' : this.r.pick(['left', 'right'])
    this.say(`moves ${name} ${direction}`)
    await this.page.getByRole('button', { name: `Options for list ${name}` }).click()
    await this.page.getByRole('button', { name: `Move ${direction}` }).click()
    this.changes += 1
    await this.modelListMove(name)
  }

  private async dragList() {
    const { lists } = await this.reading()
    if (lists.length < 2) return
    const from = this.r.pick(lists).name
    const to = this.r.pick(lists.filter((list) => list.name !== from)).name
    this.say(`drags list ${from} to ${to}`)
    await this.drag(
      this.list(from).locator('.list-header'),
      this.list(to).locator('.list-header'),
      from
    )
    this.changes += 1
    await this.modelListMove(from)
  }

  private async modelListMove(name: string) {
    const { model } = this.options
    if (!model) return
    const names = (await this.reading()).lists.map((list) => list.name)
    if (!names.includes(name)) return
    const nextIn = (order: string[]) => order[order.indexOf(name) + 1] ?? null
    // A search hides lists that may sit between, so leave a list that did not move alone.
    const before = model.lists.map((list) => list.name).filter((other) => names.includes(other))
    if (nextIn(before) !== nextIn(names)) model.moveList(name, nextIn(names))
  }

  private async deleteList() {
    const { lists } = await this.reading()
    if (lists.length < 3) return
    const { name } = this.r.pick(lists)
    this.say(`deletes list ${name}`)
    await this.page.getByRole('button', { name: `Options for list ${name}` }).click()
    await this.page.getByRole('button', { name: 'Delete list' }).click()
    this.changes += 1
    await this.list(name).waitFor({ state: 'detached', timeout: 5000 })
    const { model } = this.options
    if (!model) return
    const index = model.lists.findIndex((list) => list.name === name)
    const next = model.lists[index + 1]?.name ?? null
    const [list] = model.lists.splice(index, 1)
    this.undoModel = async () => {
      await this.clearSearch()
      await this.list(name).waitFor()
      model.lists.push(list)
      model.moveList(name, next)
      await this.modelListMove(name)
    }
  }

  private async toggle() {
    const { cards } = await this.reading()
    if (cards.length === 0) return
    const card = this.pickCard(cards)
    const times = this.r.chance(0.2) ? 2 : 1
    this.say(`ticks ${card}${times > 1 ? ' twice' : ''}`)
    for (let i = 0; i < times; i++) {
      this.changes += 1
      await this.card(card).locator('.card-check').click()
      const { model } = this.options
      if (model && !model.done.delete(card)) model.done.add(card)
      // With finished cards hidden, it is gone now.
      if (await this.isHiding()) return
    }
  }

  /** Drags with the mouse or a finger. Sometimes lets go outside, changes direction or presses Escape. */
  private async drag(from: Locator, to: Locator, name: string) {
    const { pointer } = this
    const { width, height } = this.page.viewportSize()!
    await from.scrollIntoViewIfNeeded()
    const start = (await from.boundingBox())!
    const end = (await to.boundingBox())!
    const steps = () => 1 + this.r.below(10)
    // Reaching the edge of a small screen scrolls the lists.
    const inside = (value: number, limit: number) => Math.min(Math.max(value, 5), limit - 5)
    const x = start.x + start.width * 0.6
    const y = start.y + start.height / 2
    await pointer.down(x, y)
    await pointer.move(x + 10, y + 4, 2)
    if (this.r.chance(0.2)) {
      await pointer.move(this.r.below(width), this.r.below(height), steps())
    }
    await pointer.move(
      inside(end.x + end.width / 2, width),
      inside(end.y + end.height * this.r.next(), height),
      steps()
    )
    if (this.r.chance(0.5)) await this.page.waitForTimeout(this.r.below(300))
    const ending = this.r.weighted([
      ['drop', 10],
      ['Escape', 1],
    ] as const)
    if (ending === 'Escape') {
      this.say(`  cancels the drag of ${name}`)
      await this.page.keyboard.press('Escape')
    }
    await pointer.up()
    // dnd-kit swallows clicks for 50 ms after a drop
    await this.page.waitForTimeout(80)
  }

  private async dragCard() {
    const { lists, cards } = await this.reading()
    if (cards.length === 0) return
    const card = this.pickCard(cards)
    const target = this.r.pick(cards)
    const list = this.r.pick(lists).name
    const isToList = target === card || this.r.chance(0.3)
    this.say(`drags ${card} to ${isToList ? list : target}`)
    await this.drag(this.card(card), isToList ? this.list(list) : this.card(target), card)
    this.changes += 1
    await this.modelCardMove(card)
  }

  private async keyboardDrag() {
    const { cards } = await this.reading()
    if (cards.length === 0) return
    const card = this.pickCard(cards)
    const keys = Array.from({ length: 1 + this.r.below(4) }, () =>
      this.r.pick(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
    )
    const ending = this.r.weighted([
      ['Space', 4],
      ['Enter', 2],
      ['Escape', 1],
    ] as const)
    this.say(`moves ${card} with ${keys.join(' ')} ${ending}`)
    await this.card(card).locator('.card-body').focus()
    await this.page.keyboard.press('Space')
    await this.page.waitForTimeout(100)
    for (const key of keys) {
      await this.page.keyboard.press(key)
      await this.page.waitForTimeout(this.r.below(150))
    }
    await this.page.keyboard.press(ending)
    await this.page.waitForTimeout(80)
    this.changes += 1
    await this.modelCardMove(card)
  }

  /** A drop ends where the page shows it, so read that. The rest of the model must then fit. */
  private async modelCardMove(card: string) {
    const { model } = this.options
    if (!model) return
    const { lists } = await this.reading()
    const list = lists.find(({ cards }) => cards.includes(card))
    if (!list) return
    const before = model.listOf(card)
    const next = list.cards[list.cards.indexOf(card) + 1] ?? null
    // Hidden cards may sit between, so leave a card that did not move alone.
    const visible = before.cards.filter((other) => list.cards.includes(other))
    if (before.name === list.name && (visible[visible.indexOf(card) + 1] ?? null) === next) return
    model.moveCard(card, list.name, next)
  }

  private async editCard() {
    const { model } = this.options
    const { cards, lists } = await this.reading()
    if (cards.length === 0) return
    let card = this.pickCard(cards)
    const isDouble = this.r.chance(0.15)
    this.say(`${isDouble ? 'double-clicks' : 'opens'} ${card}`)
    const body = this.card(card).locator('.card-body')
    if (isDouble) await body.dblclick()
    else await body.click()
    const dialog = this.page.getByRole('dialog')
    await dialog.waitFor()

    const commits: (() => void)[] = []
    for (let i = this.r.below(4); i > 0; i--) {
      const field = this.r.pick([
        'title',
        'description',
        'list',
        'due',
        'item',
        'tick',
        'removeItem',
      ] as const)
      if (field === 'title') {
        const title = this.options.newName('c')
        const old = card
        this.say(`  title ${title}`)
        await dialog.getByLabel('Title').fill(title)
        commits.push(() => {
          if (!model) return
          const { cards } = model.listOf(old)
          cards[cards.indexOf(old)] = title
          if (model.done.delete(old)) model.done.add(title)
          model.items.set(title, model.items.get(old) ?? [])
          model.descriptions.set(title, model.descriptions.get(old) ?? '')
          card = title
          this.options.recent.card = title
        })
        break // One title is enough
      } else if (field === 'description') {
        const text = this.r.pick(['', 'Some text', 'See www.example.com'])
        this.say(`  description "${text}"`)
        await dialog.getByRole('textbox', { name: 'Description' }).fill(text)
        commits.push(() => model?.descriptions.set(card, text))
      } else if (field === 'list') {
        const list = this.r.pick(lists).name
        this.say(`  list ${list}`)
        await dialog.getByRole('combobox', { name: 'List' }).selectOption({ label: list })
        commits.push(() => {
          if (model && model.listOf(card).name !== list) model.moveCard(card, list, null)
        })
        break
      } else if (field === 'due') {
        await dialog.getByLabel('Due date').fill(this.r.pick(['', '2030-01-02']))
      } else if (field === 'item') {
        const item = this.options.newName('i')
        this.say(`  adds item ${item}`)
        this.changes += 1
        await dialog.getByLabel('New item').fill(item)
        await dialog.getByLabel('New item').press('Enter')
        await dialog.getByText(item).waitFor({ timeout: 5000 })
        model?.items.set(card, [...(model.items.get(card) ?? []), false])
      } else {
        const items = dialog.getByTestId('checklist-item')
        const count = await items.count()
        if (count === 0) continue
        const index = this.r.below(count)
        this.say(`  ${field} ${index}`)
        this.changes += 1
        const saved = model?.items.get(card)
        if (field === 'tick') {
          await items.nth(index).getByRole('checkbox').click()
          if (saved) saved[index] = !saved[index]
        } else {
          await items.nth(index).getByRole('button', { name: 'Remove item' }).click()
          await this.page.waitForFunction(
            (n) => document.querySelectorAll('[data-testid=checklist-item]').length < n,
            count,
            { timeout: 5000 }
          )
          saved?.splice(index, 1)
        }
      }
    }

    const ending = this.r.weighted([
      ['Save', 6],
      ['Cancel', 1],
      ['Escape', 1],
      ['Back', 1.5],
    ] as const)
    this.say(`  ${ending}`)
    this.changes += 1
    if (ending === 'Save') {
      const isTwice = this.r.chance(0.2)
      await dialog.getByRole('button', { name: 'Save' }).click({ clickCount: isTwice ? 2 : 1 })
    } else if (ending === 'Cancel') await dialog.getByRole('button', { name: 'Cancel' }).click()
    else if (ending === 'Escape') await this.page.keyboard.press('Escape')
    else await this.page.evaluate(() => window.history.back())
    if (ending === 'Save') {
      await dialog.waitFor({ state: 'detached', timeout: 5000 })
      commits.forEach((commit) => commit())
    } else {
      // Refusing to discard keeps it open, so ask again until it closes.
      await this.closeCard()
    }
  }

  /** Closes the open card, if there is one, without saving. */
  private async closeCard() {
    const dialog = this.page.getByRole('dialog')
    for (let i = 0; i < 12; i++) {
      await this.page.waitForTimeout(60)
      if (!(await dialog.isVisible())) return
      await dialog
        .getByRole('button', { name: /^(Cancel|Close)$/ })
        .click()
        .catch(() => undefined)
    }
    if (await dialog.isVisible()) this.problems.push('The card does not close')
  }

  private async deleteCard() {
    const { model } = this.options
    const { cards } = await this.reading()
    if (cards.length === 0) return
    const card = this.pickCard(cards)
    this.say(`deletes ${card}`)
    await this.card(card).locator('.card-body').click()
    const dialog = this.page.getByRole('dialog')
    this.changes += 1
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => this.closeCard())
    if (!model) return
    const list = model.listOf(card)
    const next = list.cards[list.cards.indexOf(card) + 1] ?? null
    list.cards = list.cards.filter((other) => other !== card)
    this.undoModel = async () => {
      if (!model.lists.includes(list)) return
      list.cards.push(card)
      model.moveCard(card, list.name, next)
      // Its old neighbours may have moved meanwhile, so read where it came back.
      await this.clearSearch()
      if (await this.isHiding()) await this.hideFinished()
      await this.card(card).waitFor()
      await this.modelCardMove(card)
    }
  }

  private async undo() {
    const button = this.page.getByRole('button', { name: 'Undo', exact: true })
    if (!(await button.isVisible())) return
    this.say('undoes')
    this.changes += 1
    await button.click()
    if (this.options.failures === 0) await button.waitFor({ state: 'detached', timeout: 5000 })
    await this.undoModel?.()
    this.undoModel = null
  }

  private async search() {
    const text = this.r.pick(['', '1', '2', 'c0', 'zzz'])
    this.say(`searches "${text}"`)
    await this.page.getByLabel('Search cards').fill(text)
  }

  private clearSearch = () => this.page.getByLabel('Search cards').fill('')

  private isHiding = () =>
    this.page.getByRole('button', { name: /^Show \d+ finished$/ }).isVisible()

  private async hideFinished() {
    const button = this.page.locator('.hide-finished')
    if (!(await button.isVisible())) return
    this.say('presses hide finished')
    await button.click()
  }

  private async reload() {
    // Reloading during a save may lose it, which nobody can prevent.
    await this.settle()
    await this.checkHistory()
    this.say('reloads')
    this.changes = 0
    this.pending = 0
    await this.page.reload({ timeout: 20_000 })
    await this.page.getByText('Live', { exact: true }).waitFor({ timeout: 10_000 })
  }

  /** What a phone does when the app comes back to the front. */
  private async focusAgain() {
    this.say('comes back to the app')
    await this.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }

  private async loseConnection() {
    this.say('loses the connection')
    await this.page.context().setOffline(true)
    await this.page.waitForTimeout(this.r.below(1500))
    await this.page.context().setOffline(false)
    await this.page
      .getByText('Offline', { exact: true })
      .waitFor({ state: 'detached', timeout: 12_000 })
  }

  /** Waits until nothing is being saved or loaded. */
  async settle() {
    for (let i = 0; i < 100; i++) {
      if (this.pending <= 0 && Date.now() - this.lastRequest > 250) return
      await this.page.waitForTimeout(50)
    }
    this.problems.push(`Still ${this.pending} requests after 5 seconds`)
  }

  /** Leaves everything closed and shows every card, for comparing. */
  async tidyUp() {
    this.isCalm = true
    await this.closeCard()
    await this.clearSearch()
    if (await this.isHiding()) await this.hideFinished()
    await this.settle()
    await this.checkHistory()
    const address = await this.page.evaluate(() => window.location.search)
    if (address) this.problems.push(`The address still has ${address}`)
    // A dropped card takes a moment to glide into place.
    await this.page
      .locator('[data-dragging], .overlay')
      .waitFor({ state: 'detached', timeout: 5000 })
      .catch(() => this.problems.push('Something is still being dragged'))
  }
}
