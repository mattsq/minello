import { addMember, createBoard, expect, test } from '../fixtures'

test('invites someone who already uses the app', async ({ person }) => {
  const [owner, guest] = [await person('owner'), await person('guest')]
  await createBoard(owner, {})

  // The guest has their own workspace first, and keeps it
  const guestPage = await guest.openPage()
  await guestPage.goto('/app/boards')
  await expect(guestPage.getByRole('region')).toHaveCount(1)

  const page = await owner.openPage()
  await page.goto('/app/boards')
  await page.getByText('Members (1)').click()
  const invite = async (email: string) => {
    await page.getByLabel('Email to invite').fill(email)
    await page.getByRole('button', { name: 'Invite', exact: true }).click()
  }
  await invite(guest.email.toUpperCase())
  await expect(page.getByText(`${guest.email} is invited`)).toBeVisible()
  await expect(page.getByTestId('invite')).toContainText(guest.email)
  await invite(guest.email)
  await expect(page.getByText('is already invited')).toBeVisible()

  await guestPage.reload()
  await expect(guestPage.getByRole('region')).toHaveCount(2)
  await guestPage.getByRole('link', { name: 'Test board' }).click()
  await expect(guestPage.getByRole('heading', { name: 'Test board' })).toBeVisible()

  await page.reload()
  await page.getByText('Members (2)').click()
  await expect(page.getByTestId('member')).toContainText([owner.email, guest.email])
  await expect(page.getByTestId('invite')).toHaveCount(0)
  await invite(guest.email)
  await expect(page.getByText('is already a member')).toBeVisible()
})

test('a revoked invite does not work', async ({ person }) => {
  const [owner, guest] = [await person('owner'), await person('guest')]
  await createBoard(owner, {})
  const page = await owner.openPage()
  await page.goto('/app/boards')
  await page.getByText('Members (1)').click()
  await page.getByLabel('Email to invite').fill(guest.email)
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await page.getByRole('button', { name: 'Revoke' }).click()
  await expect(page.getByTestId('invite')).toHaveCount(0)

  const guestPage = await guest.openPage()
  await guestPage.goto('/app/boards')
  await expect(guestPage.getByRole('button', { name: 'Create a board' })).toBeVisible()
  await expect(guestPage.getByRole('link', { name: 'Test board' })).toBeHidden()
})

test('the owner removes a member, who can be invited again', async ({ person }) => {
  const [owner, guest] = [await person('owner'), await person('guest')]
  const board = await createBoard(owner, {})
  await addMember(board.workspaceId, guest)

  const page = await owner.openPage()
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto('/app/boards')
  await page.getByText('Members (2)').click()
  await page.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Members (1)')).toBeVisible()

  const guestPage = await guest.openPage()
  await guestPage.goto(board.path)
  await expect(guestPage.getByRole('heading', { name: "You don't have access" })).toBeVisible()

  await page.getByLabel('Email to invite').fill(guest.email)
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await expect(page.getByTestId('invite')).toHaveCount(1)
  await guestPage.getByRole('link', { name: 'Go to boards' }).click()
  await expect(guestPage.getByRole('link', { name: 'Test board' })).toBeVisible()
})

test('only the owner can rename the workspace', async ({ person }) => {
  const [owner, guest] = [await person('owner'), await person('guest')]
  const board = await createBoard(owner, {})
  await addMember(board.workspaceId, guest)

  const page = await owner.openPage()
  await page.goto('/app/boards')
  await page.getByRole('button', { name: /'s workspace$/ }).click()
  await page.getByLabel('Workspace name').fill('Home')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible()

  const guestPage = await guest.openPage()
  await guestPage.goto('/app/boards')
  await expect(guestPage.getByRole('heading', { name: 'Home' })).toBeVisible()
  await expect(guestPage.getByRole('button', { name: 'Home', exact: true })).toBeHidden()
})
