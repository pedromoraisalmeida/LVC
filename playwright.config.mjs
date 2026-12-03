// Testes de fumo (Playwright). Ver tests/README.md.
import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'

// Carrega o .env.test, se existir (variáveis já definidas no ambiente têm prioridade).
if (existsSync('.env.test')) process.loadEnvFile('.env.test')

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173'
const usarServidorLocal = !process.env.BASE_URL

export default defineConfig({
  testDir: './tests/smoke',
  // Os testes que escrevem tocam nos mesmos dados do seed: correm um de cada vez.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    locale: 'pt-PT',
    timezoneId: 'Europe/Lisbon',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    extraHTTPHeaders: process.env.VERCEL_BYPASS_TOKEN
      ? { 'x-vercel-protection-bypass': process.env.VERCEL_BYPASS_TOKEN }
      : undefined,
  },
  projects: [
    {
      name: 'telemovel',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: usarServidorLocal
    ? {
        // Testa sempre o build de produção (dist/), não o servidor de desenvolvimento.
        command: 'npx vite build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
        timeout: 120_000,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
})
