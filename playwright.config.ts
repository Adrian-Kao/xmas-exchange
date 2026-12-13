import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests', testIgnore: /backend-ui\.spec\.ts/, fullyParallel: false, workers: 1, timeout: 120000,
  expect: { timeout: 8000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', viewport: { width: 1440, height: 900 }, trace: 'off', screenshot: 'only-on-failure',
    launchOptions: { args: process.env.SNOW_GLOBE_HARDWARE_GPU ? ['--enable-gpu', '--use-angle=d3d11'] : [] },
  },
  webServer: { command: 'npm run dev:web -- --port 5173 --strictPort', url: 'http://127.0.0.1:5173', reuseExistingServer: !process.env.CI },
});
