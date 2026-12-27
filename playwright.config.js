// UI and optimizer tests run in headless Chromium against the pages, served locally by tests/serve.js: static files only on
// 4173, and with the real server code over an in-memory database on 4174.
const { defineConfig, devices } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  webServer: [
    { command: 'node tests/serve.js', url: 'http://127.0.0.1:4173/', reuseExistingServer: !process.env.CI },
    { command: 'node tests/serve.js', url: 'http://127.0.0.1:4174/', env: { PORT: '4174', API: '1' }, reuseExistingServer: !process.env.CI },
  ],
  use: { baseURL: 'http://127.0.0.1:4173/' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], screenshot: 'only-on-failure', trace: 'retain-on-failure' } }],
});
