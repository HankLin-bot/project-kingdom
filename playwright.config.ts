import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:4173', ...devices['Pixel 7'], browserName: 'chromium',
    // 本机已有 Chromium 时可用 PK_CHROMIUM 指定，否则先运行 npx playwright install chromium
    launchOptions: process.env.PK_CHROMIUM ? { executablePath: process.env.PK_CHROMIUM } : {} },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
});
