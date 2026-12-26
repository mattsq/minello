import {
  addMember,
  admin,
  cardNamed,
  createBoard,
  expect,
  expectCards,
  must,
  openBoard,
  test,
} from '../fixtures'

test('hides finished cards, and remembers that', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Dishes', 'Laundry'] })
  const page = await openBoard(owner, board.path)

  await expect(page.getByRole('button', { name: 'Hide finished' })).toBeHidden()
  await page.getByRole('checkbox', { name: 'Finished: Dishes' }).click()
  await page.getByRole('button', { name: 'Hide finished' }).click()
  await expectCards(page, 'To do', ['Laundry'])
  await page.reload()
  await expectCards(page, 'To do', ['Laundry'])

  // Deleting the list says how many cards go, including the hidden one
  await page.getByRole('button', { name: 'Options for list To do' }).click()
  await page.getByRole('button', { name: 'Delete list' }).click()
  await expect(page.getByText('Deleted the list "To do" and its 2 cards.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expectCards(page, 'To do', ['Laundry'])

  // A search finds finished cards as well
  await page.getByLabel('Search cards').fill('dish')
  await expectCards(page, 'To do', ['Dishes'])
  await page.getByLabel('Search cards').fill('')

  await page.getByRole('button', { name: 'Show 1 finished' }).click()
  await expectCards(page, 'To do', ['Dishes', 'Laundry'])
})

test('a checklist can be filled in, ticked off and trimmed', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Shopping'] })
  const page = await openBoard(owner, board.path)
  const items = page.getByTestId('checklist-item')

  await cardNamed(page, 'Shopping').click()
  // Enter adds the item, and does not save and close the card
  for (const item of ['Milk', 'Eggs', 'Bread']) {
    await page.getByLabel('New item').fill(item)
    await page.keyboard.press('Enter')
  }
  await expect(items).toHaveText([/Milk/, /Eggs/, /Bread/])
  await page.getByRole('checkbox', { name: 'Eggs' }).click()
  await page.getByRole('button', { name: 'Remove item Bread' }).click()
  await expect(items).toHaveCount(2)
  await expect(page.getByText('Checklist (1 of 2 done)')).toBeVisible()

  // An item that was typed but not added is kept when the card is saved
  await page.getByLabel('New item').fill('Butter')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(cardNamed(page, 'Shopping').getByTestId('checklist-progress')).toHaveText('1/3 done')

  await page.reload()
  await cardNamed(page, 'Shopping').click()
  await expect(items).toHaveText([/Milk/, /Eggs/, /Butter/])
  await expect(page.getByRole('checkbox', { name: 'Eggs' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Milk' })).not.toBeChecked()
})

test('checklist changes that cannot be saved are not lost or shown as saved', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Shopping'] })
  const card_id = board.cards.Shopping.id
  must(await owner.db.from('checklist_items').insert({ card_id, text: 'Milk' }).select())
  const page = await openBoard(owner, board.path)
  await cardNamed(page, 'Shopping').click()

  // Every request fails, but only after the next step has been taken
  let fail = () => {}
  const failing = new Promise<void>((resolve) => (fail = resolve))
  await page.route('**/rest/v1/checklist_items*', async (route) => {
    await failing
    await route.abort()
  })
  const milk = page.getByRole('dialog').getByRole('checkbox', { name: 'Milk' })
  await milk.click()
  await expect(milk).toBeChecked()
  await milk.click()
  await expect(milk).not.toBeChecked()
  await page.getByLabel('New item').fill('Eggs')
  await page.keyboard.press('Enter')
  await page.getByLabel('New item').fill('Bre')
  fail()

  await expect(page.getByLabel('New item')).toHaveValue('Eggs Bre')
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await page.waitForTimeout(500) // for the second tick to fail as well
  await expect(milk).not.toBeChecked()
})

test('two people see each other fill in a checklist', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['Shopping'] })
  await addMember(board.workspaceId, partner)
  const page = await openBoard(owner, board.path)
  const items = partner.db.from('checklist_items')

  await cardNamed(page, 'Shopping').click()
  const card_id = board.cards.Shopping.id
  const milk = must(await items.insert({ card_id, text: 'Milk' }).select().single())
  const checkbox = page.getByRole('dialog').getByRole('checkbox', { name: 'Milk' })
  await expect(checkbox).not.toBeChecked()
  must(await items.update({ is_done: true }).eq('id', milk.id).select())
  await expect(checkbox).toBeChecked()
  must(await items.delete().eq('id', milk.id).select())
  await expect(checkbox).toBeHidden()
})

test('web addresses in a description and a checklist are links', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['Passports'] })
  const card = board.cards.Passports
  const description = 'Form (https://example.com/form?a=1), or www.example.org/help. Not a.link'
  must(await owner.db.from('cards').update({ description }).eq('id', card.id).select())
  must(
    await owner.db
      .from('checklist_items')
      .insert({ card_id: card.id, text: 'Pay at https://example.com/pay!' })
      .select()
  )
  const page = await openBoard(owner, board.path)

  await cardNamed(page, 'Passports').click()
  const links = page.getByRole('dialog').getByRole('link')
  await expect(links).toHaveText([
    'https://example.com/form?a=1',
    'www.example.org/help',
    'https://example.com/pay',
  ])
  await expect(links.nth(1)).toHaveAttribute('href', 'https://www.example.org/help')
})

test('Back closes the card and stays on the board', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await owner.openPage()
  await page.goto('/app/boards')
  await page.getByRole('link', { name: 'Test board' }).click()
  const dialog = page.getByRole('dialog')

  await cardNamed(page, 'A').click()
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(`${board.path}?card=${board.cards.A.id}`)
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)

  // Closing with the button leaves no extra step behind
  await cardNamed(page, 'A').click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)
  await page.goBack()
  await expect(page).toHaveURL('/app/boards')
})

test('Back asks before it discards edits', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, board.path)
  const dialog = page.getByRole('dialog')
  const cardAddress = `${board.path}?card=${board.cards.A.id}`

  await cardNamed(page, 'A').click()
  await page.reload()
  await expect(page.getByText('Live', { exact: true })).toBeVisible() // so the page listens for Back
  await page.getByLabel('Description').fill('A long thought')
  for (let attempt = 0; attempt < 2; attempt++) {
    const asked = page.waitForEvent('dialog')
    const back = page.evaluate(() => window.history.back())
    const question = await asked
    expect(question.message()).toContain('Discard your changes')
    await question.dismiss()
    await back
    await page.waitForTimeout(300) // for the step forward again, which has no other sign
    await expect(page).toHaveURL(cardAddress)
    await expect(page.getByLabel('Description')).toHaveValue('A long thought')
  }

  page.once('dialog', (question) => question.accept())
  await page.evaluate(() => window.history.back())
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)

  // Saving does not ask
  let questions = 0
  page.on('dialog', (question) => {
    questions += 1
    void question.accept()
  })
  await cardNamed(page, 'A').click()
  await expect(page.getByLabel('Description')).toHaveValue('')
  await page.getByLabel('Description').fill('Kept')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(cardNamed(page, 'A')).toContainText('Kept')
  expect(questions).toBe(0)
})

test('a link to a card opens it', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const page = await openBoard(owner, `${board.path}?card=${board.cards.A.id}`)
  const dialog = page.getByRole('dialog')

  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)

  // Reloading with a card open keeps it open, and it still closes
  await cardNamed(page, 'A').click()
  await page.reload()
  await expect(dialog).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)
  await expect(cardNamed(page, 'A')).toBeVisible()
})

test('a checklist goes with its card', async ({ person }) => {
  const owner = await person('owner')
  const board = await createBoard(owner, { 'To do': ['A'] })
  const card_id = board.cards.A.id
  must(await owner.db.from('checklist_items').insert({ card_id, text: 'Item' }).select())
  must(await owner.db.from('cards').delete().eq('id', card_id).select())
  expect(must(await admin.from('checklist_items').select().eq('card_id', card_id))).toEqual([])
})
