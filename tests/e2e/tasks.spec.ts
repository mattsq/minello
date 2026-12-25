import { addMember, admin, createBoard, expect, must, test } from '../fixtures'

test('lists my cards from every board, soonest first', async ({ person }) => {
  const [me, partner] = [await person('me'), await person('partner')]
  const mine = await createBoard(me, { 'To do': ['Someday', 'Later', 'Not mine'] })
  const shared = await createBoard(partner, { Errands: ['Sooner'] })
  await addMember(shared.workspaceId, me)
  const assign = async (id: string, assignee_id: string, due_on: string | null) =>
    must(await admin.from('cards').update({ assignee_id, due_on }).eq('id', id).select())
  await assign(mine.cards.Someday.id, me.id, null)
  await assign(mine.cards.Later.id, me.id, '2031-02-01')
  await assign(mine.cards['Not mine'].id, partner.id, '2030-01-01')
  await assign(shared.cards.Sooner.id, me.id, '2031-01-31')

  const page = await me.openPage()
  await page.goto('/app/boards')
  await page.getByRole('link', { name: 'My tasks' }).click()
  await expect(page.getByTestId('task').locator('.card-title')).toHaveText(['Sooner', 'Later', 'Someday'])
  await expect(page.getByTestId('task').first()).toContainText('Test board · Errands')
})

test('ticks a task off, and can undo that until the next visit', async ({ person }) => {
  const me = await person('me')
  const board = await createBoard(me, { 'To do': ['First', 'Second'] })
  must(await me.db.from('cards').update({ assignee_id: me.id }).eq('list_id', board.lists['To do'].id).select())
  const savedAsDone = async () =>
    must(await admin.from('cards').select('title').eq('list_id', board.lists['To do'].id).eq('is_done', true))

  const page = await me.openPage()
  await page.goto('/app/tasks')
  const box = page.getByLabel('Finished: First')
  await box.check()
  await expect.poll(savedAsDone).toEqual([{ title: 'First' }])
  await box.uncheck()
  await expect.poll(savedAsDone).toEqual([])
  await box.check()
  await expect.poll(savedAsDone).toEqual([{ title: 'First' }])

  await page.reload()
  await expect(page.getByTestId('task').locator('.card-title')).toHaveText(['Second'])
})

test('puts the tick back when it cannot be saved', async ({ person }) => {
  const me = await person('me')
  const board = await createBoard(me, { 'To do': ['Card'] })
  must(await me.db.from('cards').update({ assignee_id: me.id }).eq('id', board.cards.Card.id).select())
  const page = await me.openPage()
  await page.goto('/app/tasks')
  await page.route('**/rest/v1/cards*', (route) => route.abort())
  await page.getByLabel('Finished: Card').click()
  await expect(page.getByText('Could not save the change')).toBeVisible()
  await expect(page.getByLabel('Finished: Card')).not.toBeChecked()
})

test('says so when nothing is assigned to me', async ({ person }) => {
  const page = await (await person('me')).openPage()
  await page.goto('/app/tasks')
  await expect(page.getByText('Nothing to do.')).toBeVisible()
})

test('a task opens its card on the board', async ({ person }) => {
  const me = await person('me')
  const board = await createBoard(me, { 'To do': ['Card'] })
  must(await me.db.from('cards').update({ assignee_id: me.id }).eq('id', board.cards.Card.id).select())
  const page = await me.openPage()
  await page.goto('/app/tasks')
  const dialog = page.getByRole('dialog')
  const back = () => page.evaluate(() => window.history.back())

  // Back returns to the tasks
  await page.getByRole('link', { name: 'Card' }).click()
  await expect(dialog.getByLabel('Title')).toHaveValue('Card')
  await back()
  await expect(page).toHaveURL('/app/tasks')

  // With unsaved edits, it asks first
  await page.getByRole('link', { name: 'Card' }).click()
  await dialog.getByLabel('Description').fill('A long thought')
  // Typing adds a step for Back a moment later, which nobody is quick enough to beat
  await expect.poll(() => page.evaluate(() => window.history.state?.openedCard)).toBe(true)
  const asked = page.waitForEvent('dialog')
  const wentBack = back()
  await (await asked).dismiss()
  await wentBack
  await expect(dialog.getByLabel('Description')).toHaveValue('A long thought')
  await expect(page).toHaveURL(`${board.path}?card=${board.cards.Card.id}`)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(board.path)
})
