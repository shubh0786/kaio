import { defineConfig, devices } from '@playwright/test';

// Phase 0 (0.2): minimal Playwright setup — one smoke spec in e2e/.
// The app is built/served under the /kaio/ base path (see vite.config.ts),
// so baseURL includes it and specs navigate relative to it.
// Browsers are not installed by `npm ci`; run `npx playwright install chromium`
// once locally before `npm run test:e2e`. E2E is not part of CI yet.
const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // Under .test-dist/ because that path is already gitignored.
  outputDir: '.test-dist/playwright-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/kaio/`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/kaio/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
