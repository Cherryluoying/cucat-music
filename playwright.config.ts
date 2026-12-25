import { defineConfig } from '@playwright/test';
const port = Number(process.env.PW_PORT) || 3219;

export default defineConfig({
  testDir: './test', testMatch: '**/*.spec.js', workers: 1, timeout: 30_000,
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: process.env.PW_BROWSER || 'chromium', channel: process.env.PW_BROWSER && process.env.PW_BROWSER !== 'chromium' ? undefined : process.env.PW_CHANNEL || 'msedge', headless: true, viewport: { width: 1440, height: 900 }, screenshot: 'only-on-failure' },
  webServer: { command: 'node test/ui-server.js', url: `http://127.0.0.1:${port}/player/demo`, reuseExistingServer: false },
});
