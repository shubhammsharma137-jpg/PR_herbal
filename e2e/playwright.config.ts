import { defineConfig, devices } from '@playwright/test';

/**
 * Browser acceptance suite. Starts the real API (serving the built web app) against a fresh
 * database loaded with the fictional demo workspace. Requires `pnpm --filter @crm/web build` first.
 * E2E_DATABASE_URL must point at an EMPTY database: the demo loader refuses otherwise.
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = 'http://localhost:' + port;
const databaseUrl = process.env.E2E_DATABASE_URL ?? 'postgres://crm:crm@localhost:5432/crm_e2e';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1, // tests share one demo workspace and some mutate it, in file order
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Local runs may point at an installed Chrome instead of the downloaded Chromium.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'pnpm --filter @crm/api seed:demo && pnpm --filter @crm/api exec tsx src/main.ts',
    cwd: '..',
    url: baseURL + '/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: databaseUrl, APP_ORIGIN: baseURL, PORT: String(port), SESSION_SECRET: 'e2e-'.padEnd(48, 'x'),
      LOGIN_RATE_LIMIT: '1000', LOG_LEVEL: 'warn', NODE_ENV: 'test',
    },
  },
});
