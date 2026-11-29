import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT || 5173);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: {
    browserName: process.env.E2E_BROWSER_NAME || 'chromium',
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1365, height: 1000 },
    actionTimeout: 10_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: { command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`, url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI },
});
