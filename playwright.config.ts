import { defineConfig, devices } from '@playwright/test'
import dotenv from 'dotenv'

dotenv.config({ path: '.env.local', quiet: true })

// The tests create and change data, so they only ever run against a local Supabase.
// They fail, rather than skip, when it is missing: skipped tests look like passing ones.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url) || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('The tests need a local Supabase. See "Tests" in README.md.')
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'], testIgnore: '**/phone.spec.ts' },
    { name: 'phone', use: devices['Pixel 7'], testMatch: '**/phone.spec.ts' },
  ],
  webServer: {
    command: 'pnpm build && pnpm start',
    url: 'http://localhost:3000/login',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
