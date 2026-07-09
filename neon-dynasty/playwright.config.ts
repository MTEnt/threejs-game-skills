import { defineConfig, devices } from '@playwright/test';

// Prefer a preinstalled Chromium (e.g. PLAYWRIGHT_BROWSERS_PATH environments)
// over downloading a pinned build; fall back to Playwright's default when the
// symlink is absent so local runs still work after `npx playwright install`.
import { existsSync } from 'node:fs';

const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';
// ND_PORT points the suite at an already-running server (parallel sessions).
const port = process.env.ND_PORT ?? '5188';
const reuse = Boolean(process.env.ND_PORT);
const launchOptions = existsSync(PREINSTALLED_CHROMIUM)
  ? { executablePath: PREINSTALLED_CHROMIUM }
  : {};

export default defineConfig({
  testDir: './tests',
  // One worker: parallel headless WebGL contexts share the software
  // rasterizer, and the frame-time collapse makes game time drift from wall
  // time, flaking timed gameplay phases and screenshot baselines.
  workers: 1,
  timeout: 100_000,
  expect: {
    timeout: 5_000,
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: reuse,
    timeout: 20_000,
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        launchOptions,
      },
    },
    {
      // Mobile checks run on Chromium (Pixel 7 profile): WebKit is not
      // available in the hosted test environment.
      name: 'mobile-chrome',
      use: {
        ...devices['Pixel 7'],
        launchOptions,
      },
    },
  ],
});
