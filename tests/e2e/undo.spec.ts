import {
  addMember,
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

test('undoes deleting a card, for everybody', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['A', 'B', 'C'] })
  await addMember(board.workspaceId, partner)
  const page = await openBoard(owner, board.path)
  const partnerPage = await openBoard(partner, board.path)

  await cardNamed(page, 'B').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('Deleted the card "B".')).toBeVisible()
  await expectCards(page, 'To do', ['A', 'C'])
  await expectCards(partnerPage, 'To do', ['A', 'C'])

  await page.getByRole('button', { name: 'Undo' }).click()
  await expectCards(partnerPage, 'To do', ['A', 'B', 'C'])
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden()
  await expectSavedCards(page, board.lists['To do'], ['A', 'B', 'C'])
})

test('undoing brings a checklist back too', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Shopping'] })
  const card_id = board.cards.Shopping.id
  must(
    await owner.db
      .from('checklist_items')
      .insert([{ card_id, text: 'Milk' }, { card_id, text: 'Eggs' }])
      .select()
  )
  must(
    await owner.db.from('checklist_items').update({ is_done: true }).eq('text', 'Milk').select()
  )
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'Shopping').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectCards(page, 'To do', [])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cardNamed(page, 'Shopping')).toContainText('1/2 done')
  await page.reload()
  await expect(cardNamed(page, 'Shopping')).toContainText('1/2 done')
})

test('undoes deleting a list with its cards', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { One: ['A', 'B'], Two: ['C'] })
  const page = await openBoard(owner, board.path)

  await page.getByRole('button', { name: 'Options for list One' }).click()
  await page.getByRole('button', { name: 'Delete list' }).click()
  await expect(page.getByText('Deleted the list "One" and its 2 cards.')).toBeVisible()
  await expect(listNamed(page, 'One')).toBeHidden()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('list').getByRole('heading')).toHaveText(['One', 'Two'])
  await expectSavedCards(page, board.lists.One, ['A', 'B'])
})

test('undoes deleting a board, also from another page', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['A'] })
  await addMember(board.workspaceId, partner)
  const partnerPage = await openBoard(partner, board.path)
  must(
    await owner.db
      .from('boards')
      .insert({ name: 'Other board', workspace_id: board.workspaceId })
      .select()
  )
  const page = await owner.openPage()
  await page.goto('/app/boards')

  await page.getByRole('button', { name: 'Options for board Test board' }).click()
  await page.getByRole('button', { name: 'Delete board' }).click()
  await expect(page.getByRole('link', { name: 'Test board' })).toBeHidden()
  await expect(partnerPage.getByRole('heading', { name: "You don't have access" })).toBeVisible()
  await page.getByRole('link', { name: 'Other board' }).click()
  await expect(page.getByRole('heading', { name: 'Other board' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden()

  await expectCards(partnerPage, 'To do', ['A']) // without a reload
  await page.goto(board.path)
  await expectCards(page, 'To do', ['A'])
})

test('says so when undo does not work', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'A').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.route('**/rpc/restore_item', (route) => route.abort())
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Could not undo')).toBeVisible()
  await page.unroute('**/rpc/restore_item')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expectCards(page, 'To do', ['A'])
})
