import type { APIRequestContext } from '@playwright/test'
import { expect, test, uniqueEmail } from '../fixtures'

/** Reads the newest email to an address from Mailpit, which local Supabase runs. */
async function readEmail(request: APIRequestContext, to: string) {
  const mailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324'
  let html = ''
  await expect(async () => {
    const found = await request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${to}` } })
    const { messages } = await found.json()
    expect(messages).toHaveLength(1)
    html = (await (await request.get(`${mailpit}/api/v1/message/${messages[0].ID}`)).json()).HTML
  }).toPass({ timeout: 10_000 })
  return {
    link: html.match(/href="([^"]+)"/)![1].replaceAll('&amp;', '&'),
    code: html.replace(/<[^>]+>/g, ' ').match(/\b\d{6}\b/)![0],
  }
}

test('the app pages need a login', async ({ page }) => {
  for (const path of ['/', '/app/boards', '/app/board/00000000-0000-0000-0000-000000000000']) {
    await page.goto(path)
    await expect(page).toHaveURL('/login')
  }
})

test('logs in with the emailed link, then logs out', async ({ page, request }) => {
  const email = uniqueEmail('link')
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send login email' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()

  await page.goto((await readEmail(request, email)).link)
  await expect(page).toHaveURL('/app/boards')
  await expect(page.getByTestId('user-name')).toHaveText(email.split('@')[0])
  // A first login comes with a workspace, ready to use
  await expect(page.getByRole('button', { name: 'Create a board' })).toBeVisible()

  await page.goto('/login')
  await expect(page).toHaveURL('/app/boards')

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/app/boards')
  await expect(page).toHaveURL('/login')
})

test('logs in with the emailed code', async ({ page, request }) => {
  const email = uniqueEmail('code')
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send login email' }).click()

  const { code } = await readEmail(request, email)
  await page.getByLabel('Code').fill(code === '000000' ? '111111' : '000000')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()

  await page.getByLabel('Code').fill(code)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL('/app/boards')
})

test('explains a login link that does not work', async ({ page }) => {
  await page.goto('/auth/callback?code=not-a-real-code')
  await expect(page.getByText('That login link did not work.')).toBeVisible()
})
