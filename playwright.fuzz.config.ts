import { defineConfig, devices } from '@playwright/test'
import e2e from './playwright.config'

/** Random use of a board, to find what the end-to-end tests do not think of. See README.md. */
export default defineConfig({
  ...e2e,
  testDir: './tests/fuzz',
  testMatch: '**/*.fuzz.ts',
  retries: 0,
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'safari', use: devices['Desktop Safari'] },
  ],
})
