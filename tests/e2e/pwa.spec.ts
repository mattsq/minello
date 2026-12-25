import { expect, test } from '../fixtures'

test('can be installed', async ({ page, request }) => {
  await page.goto('/login')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await request.get(href!)).json()
  expect(manifest).toMatchObject({ name: 'FamilyBoard', display: 'standalone' })

  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  for (const icon of [...manifest.icons.map(({ src }: { src: string }) => src), appleIcon]) {
    const response = await request.get(icon)
    expect(response.headers()['content-type']).toContain('image/png')
  }
})

test('follows the device between light and dark', async ({ page }) => {
  const colours = () =>
    page.evaluate(() => {
      const { color, backgroundColor } = getComputedStyle(document.body)
      return { color, backgroundColor }
    })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/login')
  expect(await colours()).toEqual({
    color: 'rgb(31, 41, 55)',
    backgroundColor: 'rgb(241, 243, 246)',
  })
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await colours()).toEqual({
    color: 'rgb(229, 231, 235)',
    backgroundColor: 'rgb(13, 18, 27)',
  })
})
