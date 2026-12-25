import {
  addMember,
  admin,
  cardNamed,
  createBoard,
  expect,
  expectCards,
  listNamed,
  must,
  openBoard,
  test,
} from '../fixtures'

test('creates, renames and deletes a board', async ({ person }) => {
  const page = await (await person('owner')).openPage()
  await page.goto('/app/boards')
  await page.getByRole('button', { name: 'Create a board' }).click()
  await page.getByLabel('Board name').fill('Holiday')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.getByRole('link', { name: 'Holiday' }).click()
  await expect(page).toHaveURL(/\/app\/board\//)
  await page.getByRole('button', { name: 'Holiday' }).click()
  await page.getByLabel('Board name').fill('Summer holiday')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Summer holiday' })).toBeVisible()

  await page.goto('/app/boards')
  await page.getByRole('button', { name: 'Options for board Summer holiday' }).click()
  await page.getByRole('button', { name: 'Delete board' }).click()
  await expect(page.getByRole('link', { name: 'Summer holiday' })).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Create a board' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Summer holiday' })).toBeHidden()
})

test('creates, renames and deletes lists and cards', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, {})
  const page = await openBoard(owner, board.path)

  await page.getByRole('button', { name: 'Add a list' }).click()
  await page.getByLabel('List name').fill('To do')
  await page.keyboard.press('Enter')
  await listNamed(page, 'To do').getByRole('button', { name: 'Add a card' }).click()
  for (const title of ['Milk', 'Eggs']) {
    await page.getByLabel('Card title').fill(title)
    await page.keyboard.press('Enter')
    await expect(cardNamed(page, title)).toBeVisible()
  }
  await page.reload()
  await expectCards(page, 'To do', ['Milk', 'Eggs'])

  await cardNamed(page, 'Milk').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectCards(page, 'To do', ['Eggs'])

  await page.getByRole('button', { name: 'To do', exact: true }).click()
  await page.getByLabel('List name').fill('Shopping')
  await page.keyboard.press('Enter')
  await page.reload()
  await expectCards(page, 'Shopping', ['Eggs'])

  await page.getByRole('button', { name: 'Options for list Shopping' }).click()
  await page.getByRole('button', { name: 'Delete list' }).click()
  await expect(listNamed(page, 'Shopping')).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Add a list' })).toBeVisible()
  await expect(listNamed(page, 'Shopping')).toBeHidden()
})

test('adds several cards in a row to a long list', async ({ person }) => {
  const owner = await person('owner')
  const titles = Array.from({ length: 30 }, (_, i) => `Card ${i + 1}`)
  const board = await createBoard(owner, { 'To do': titles })
  const page = await openBoard(owner, board.path)
  const field = page.getByLabel('Card title')

  await page.getByRole('button', { name: 'Add a card' }).click()
  await expect(cardNamed(page, 'Card 30')).not.toBeInViewport()
  await page.keyboard.type('Milk')
  await page.keyboard.press('Enter')
  await expect(cardNamed(page, 'Milk')).toBeInViewport({ ratio: 0.9 })
  await expect(field).toBeFocused()

  await page.keyboard.type('Eggs')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(cardNamed(page, 'Eggs')).toBeInViewport({ ratio: 0.9 })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')

  // Nothing typed is lost when a card cannot be saved
  await page.route('**/rest/v1/cards*', (route) => route.abort())
  await page.keyboard.type('Flour')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Could not add the card')).toBeVisible()
  await expect(field).toHaveValue('Flour')
})

test('searches the cards of a board', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { Food: ['Café visit', 'Milk'], Home: ['Paint'], Done: [] })
  must(
    await owner.db
      .from('cards')
      .update({ description: 'Colour from the CAFE' })
      .eq('id', board.cards.Paint.id)
      .select()
  )
  const page = await openBoard(owner, board.path)
  const search = page.getByLabel('Search cards')

  await search.fill('cafe')
  await expect(page.getByText('2 cards match your search.')).toBeVisible()
  await expectCards(page, 'Food', ['Café visit'])
  await expectCards(page, 'Home', ['Paint'])
  await expect(listNamed(page, 'Done')).toBeHidden()

  await search.fill('visit cafe')
  await expect(page.getByText('1 card matches your search.')).toBeVisible()
  await search.fill('nonsense')
  await expect(page.getByText('No cards match your search.')).toBeVisible()
  await search.fill('')
  await expectCards(page, 'Food', ['Café visit', 'Milk'])
  await expect(listNamed(page, 'Done')).toBeVisible()

  // A new card is shown even when it does not match
  await search.fill('milk')
  await page.getByRole('button', { name: 'Add a card' }).click()
  await page.getByLabel('Card title').fill('Bread')
  await page.keyboard.press('Enter')
  await expectCards(page, 'Food', ['Café visit', 'Milk', 'Bread'])
})

test('edits every field of a card', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['Old title'], Done: [] })
  await addMember(board.workspaceId, partner)
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'Old title').click()
  await page.getByRole('dialog').getByLabel('Title').fill('New title')
  await page.getByLabel('Description').fill('Some details')
  await page.getByLabel('Due date').fill('2030-12-31')
  await page.getByLabel('Assignee').selectOption(partner.email.split('@')[0])
  await page.getByRole('dialog').getByLabel('List').selectOption('Done')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()

  await page.reload()
  await expectCards(page, 'To do', [])
  const card = cardNamed(page, 'New title')
  await expect(listNamed(page, 'Done').getByTestId('card')).toHaveCount(1)
  await expect(card).toContainText('Some details')
  await expect(card).toContainText('Due 31 Dec 2030')
  await expect(card).toContainText(partner.email.split('@')[0])
})

test('opens and closes a card with the keyboard', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Card'] })
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'Card').getByRole('button').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test.describe('with two people on the same board', () => {
  test('changes appear live', async ({ person }) => {
    const [owner, partner] = [await person('owner'), await person('partner')]
    const board = await createBoard(owner, { 'To do': ['First', 'Second'], Done: [] })
    await addMember(board.workspaceId, partner)
    const page = await openBoard(owner, board.path)
    const { db } = partner

    // A new list with a card in it straight away
    const list = must(
      await db.from('lists').insert({ board_id: board.id, name: 'New', position: 3 }).select().single()
    )
    must(await db.from('cards').insert({ list_id: list.id, title: 'Third', position: 1 }).select())
    await expectCards(page, 'New', ['Third'])

    must(await db.from('cards').update({ title: 'Renamed' }).eq('id', board.cards.First.id).select())
    await expectCards(page, 'To do', ['Renamed', 'Second'])

    must(await db.rpc('move_card', { card_id: board.cards.Second.id, to_list_id: board.lists.Done.id }))
    await expectCards(page, 'To do', ['Renamed'])
    await expectCards(page, 'Done', ['Second'])

    must(await db.from('cards').delete().eq('id', board.cards.Second.id).select())
    await expectCards(page, 'Done', [])

    must(await db.from('lists').delete().eq('id', list.id).select())
    await expect(listNamed(page, 'New')).toBeHidden()

    must(await db.from('boards').update({ name: 'Our board' }).eq('id', board.id).select())
    await expect(page.getByRole('heading', { name: 'Our board' })).toBeVisible()

    must(await db.from('boards').delete().eq('id', board.id).select())
    await expect(page.getByRole('heading', { name: "You don't have access" })).toBeVisible()
  })

  test("a change just after our own is not missed", async ({ person }) => {
    const [owner, partner] = [await person('owner'), await person('partner')]
    const board = await createBoard(owner, { 'To do': ['First'] })
    await addMember(board.workspaceId, partner)
    const page = await openBoard(owner, board.path)

    await page.getByRole('button', { name: 'Add a card' }).click()
    await page.getByLabel('Card title').fill('Mine')
    await page.keyboard.press('Enter')
    await expect(cardNamed(page, 'Mine')).toBeVisible()
    must(
      await partner.db.from('cards').update({ title: 'Theirs' }).eq('id', board.cards.First.id).select()
    )
    await expectCards(page, 'To do', ['Theirs', 'Mine'])
  })

  test('editing one field keeps what the other person changed', async ({ person }) => {
    const [owner, partner] = [await person('owner'), await person('partner')]
    const board = await createBoard(owner, { 'To do': ['Card'] })
    await addMember(board.workspaceId, partner)
    const page = await openBoard(owner, board.path)
    const { id } = board.cards.Card
    const partnerEdits = async (edits: { title?: string; description?: string }) =>
      must(await partner.db.from('cards').update(edits).eq('id', id).select())

    await cardNamed(page, 'Card').click()
    await page.getByLabel('Title').fill('My title')
    await partnerEdits({ description: 'Their description' })
    // Shown at once, and with no warning because the edits do not clash
    await expect(page.getByLabel('Description')).toHaveValue('Their description')
    await expect(page.getByLabel('Title')).toHaveValue('My title')
    await expect(page.getByText('Somebody else just changed')).toBeHidden()

    await partnerEdits({ title: 'Their title' })
    await expect(page.getByText('Somebody else just changed the title')).toBeVisible()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    const saved = must(await admin.from('cards').select().eq('id', id).single())
    expect(saved.title).toBe('My title')
    expect(saved.description).toBe('Their description')
  })

  test('what we typed survives the card being deleted', async ({ person }) => {
    const [owner, partner] = [await person('owner'), await person('partner')]
    const board = await createBoard(owner, { 'To do': ['Card'] })
    await addMember(board.workspaceId, partner)
    const page = await openBoard(owner, board.path)

    await cardNamed(page, 'Card').click()
    await page.getByLabel('Description').fill('A long thought')
    must(await partner.db.from('cards').delete().eq('id', board.cards.Card.id).select())
    await expect(page.getByText('Somebody deleted this card')).toBeVisible()
    await expect(page.getByLabel('Description')).toHaveValue('A long thought')
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

test('ticks a card off and back on', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Dishes'] })
  const page = await openBoard(owner, board.path)
  const isDone = async () =>
    must(await admin.from('cards').select().eq('id', board.cards.Dishes.id).single()).is_done

  const checkbox = page.getByRole('checkbox', { name: 'Finished: Dishes' })
  await checkbox.click()
  await expect(checkbox).toBeChecked()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(isDone).toBe(true)
  await page.reload()
  await expect(checkbox).toBeChecked()

  // With the keyboard, where Space on the rest of the card picks it up instead
  await checkbox.focus()
  await page.keyboard.press('Space')
  await expect(checkbox).not.toBeChecked()
  await expect.poll(isDone).toBe(false)
})

test('due dates stand out when they are close', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Late', 'Now', 'Soon', 'Far', 'Finished'] })
  const dueOn = { Late: '2030-05-31', Now: '2030-06-01', Soon: '2030-06-02', Far: '2030-06-03' }
  for (const [title, due_on] of Object.entries({ ...dueOn, Finished: '2030-05-31' })) {
    const edits = { due_on, is_done: title === 'Finished' }
    must(await owner.db.from('cards').update(edits).eq('id', board.cards[title].id).select())
  }
  const page = await owner.openPage()
  await page.clock.setFixedTime(new Date(2030, 5, 1, 12))
  await page.goto(board.path)

  await expect(cardNamed(page, 'Late')).toContainText('Overdue · 31 May 2030')
  await expect(cardNamed(page, 'Now').locator('.due')).toHaveText('Today')
  await expect(cardNamed(page, 'Soon').locator('.due')).toHaveText('Tomorrow')
  await expect(cardNamed(page, 'Far').locator('.due')).toHaveText('Due 3 Jun 2030')
  await expect(cardNamed(page, 'Finished').locator('.due')).toHaveText('Due 31 May 2030')
})
