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

test('says so when nothing is assigned to me', async ({ person }) => {
  const page = await (await person('me')).openPage()
  await page.goto('/app/tasks')
  await expect(page.getByText('Nothing to do.')).toBeVisible()
})
