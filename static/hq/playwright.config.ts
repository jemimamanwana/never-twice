import { defineConfig } from '@playwright/test';

// The public replay, built and served the way GitHub Pages serves it, checked with axe on every screen.
export default defineConfig({
  testDir: './replay/e2e',
  timeout: 30_000,
  reporter: [['list'], ['json', { outputFile: 'replay-dist/axe-report.json' }]],
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 1280, height: 900 } },
  webServer: {
    command: 'npx vite build -c vite.replay.config.ts && npx vite preview -c vite.replay.config.ts --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
