import { addMember, admin, cardNamed, createBoard, expect, must, openBoard, test } from '../fixtures'

test('a chosen name replaces the email address everywhere', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['Card'] })
  await addMember(board.workspaceId, partner)

  const partnerPage = await partner.openPage()
  await partnerPage.goto('/app/boards')
  await partnerPage.getByRole('link', { name: 'Choose your name' }).click()
  await expect(partnerPage.getByText(partner.email)).toBeVisible()
  await partnerPage.getByLabel('Your name').fill('  Grandma ')
  await partnerPage.getByRole('button', { name: 'Save' }).click()
  await expect(partnerPage.getByText('Saved.')).toBeVisible()
  await expect(partnerPage.getByTestId('user-name')).toHaveText('Grandma')
  await partnerPage.goto('/app/boards')
  await expect(partnerPage.getByRole('heading', { name: 'My boards' })).toBeVisible()
  await expect(partnerPage.getByRole('link', { name: 'Choose your name' })).toBeHidden()

  const page = await openBoard(owner, board.path)
  await cardNamed(page, 'Card').click()
  await page.getByLabel('Assignee').selectOption('Grandma')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(cardNamed(page, 'Card').locator('.avatar')).toHaveText('G')
  await expect(cardNamed(page, 'Card').locator('.person-name')).toHaveText('Grandma')

  await page.goto('/app/boards')
  await page.getByText('Members (2)').click()
  await expect(page.getByTestId('member').filter({ hasText: 'Grandma' })).toContainText(partner.email)
})

test('two people with the same name can be told apart when assigning', async ({ person }) => {
  const [owner, partner] = [await person('owner'), await person('partner')]
  const board = await createBoard(owner, { 'To do': ['Card'] })
  await addMember(board.workspaceId, partner)
  for (const { db, id } of [owner, partner]) {
    must(await db.from('profiles').update({ name: 'Sam' }).eq('id', id).select())
  }

  const page = await openBoard(owner, board.path)
  await cardNamed(page, 'Card').click()
  await expect(page.getByLabel('Assignee').locator('option')).toHaveText([
    'Nobody',
    `Sam (${owner.email})`,
    `Sam (${partner.email})`,
  ])
})

test('members of a workspace get different colours', async ({ person }) => {
  const people = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((name) => person(name)))
  const board = await createBoard(people[0], { 'To do': people.map(({ email }) => email) })
  for (const member of people.slice(1)) await addMember(board.workspaceId, member)
  for (const { id, email } of people) {
    must(await admin.from('cards').update({ assignee_id: id }).eq('id', board.cards[email].id).select())
  }

  const page = await openBoard(people[0], board.path)
  await expect(page.locator('.avatar')).toHaveCount(people.length)
  const colors = await page
    .locator('.avatar')
    .evaluateAll((avatars) => avatars.map((avatar) => getComputedStyle(avatar).backgroundColor))
  expect(new Set(colors).size).toBe(people.length)
})
