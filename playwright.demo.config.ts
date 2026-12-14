import { defineConfig } from '@playwright/test';
import homepage from './playwright.config';

// The demo and workshop make no backend requests. Provide no live API target.
const baseURL = 'http://127.0.0.1:5175';
export default defineConfig({
  ...homepage,
  testMatch: 'backend-ui.spec.ts', testIgnore: [], grep: /@demo/, reporter: 'list',
  use: { ...homepage.use, baseURL, viewport: { width: 1280, height: 900 } },
  webServer: {
    command: 'npm run dev:web -- --port 5175 --strictPort', url: baseURL, reuseExistingServer: false,
    env: { XMAS_TEST_UI: '1', VITE_SERVER_URL: baseURL },
  },
});
