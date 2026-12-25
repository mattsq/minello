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
