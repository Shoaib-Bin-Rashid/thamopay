import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 120_000,
  retries: 0,
  use: { baseURL: 'http://localhost:3100', trace: 'retain-on-failure', ...devices['Pixel 7'] },
  webServer: {
    command: 'node scripts/demo.ts',
    url: 'http://localhost:3100/login',
    timeout: 90_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    env: { PORT: '3100', DEMO_DB_DIR: '.local-e2e-db', DEMO_DB_PORT: '54332', HOLD_MINUTES: '1' },
  },
});
