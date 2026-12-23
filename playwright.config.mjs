// Testes de fumo (Playwright). Ver tests/README.md.
import { defineConfig, devices } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'

// Carrega o .env.test, se existir (variáveis já definidas no ambiente têm prioridade).
if (existsSync('.env.test')) process.loadEnvFile('.env.test')

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173'
const usarServidorLocal = !process.env.BASE_URL

// tests/smoke/correr.mjs (npm run test:smoke) corre a suite em duas passagens:
// 'leitura' (@readonly, em paralelo) e 'escrita' (os outros, um de cada vez).
// Sem LVC_PASSAGEM (npx playwright test) corre tudo, um teste de cada vez.
const passagem = process.env.LVC_PASSAGEM
const leitura = passagem === 'leitura'
const filtro = !passagem ? {} : leitura ? { grep: /@readonly/ } : { grepInvert: /@readonly/ }
const pasta = passagem ? `/${passagem}` : ''

// A 2.ª passagem usa o build da 1.ª, se esta o chegou a fazer.
const inicio = Number(process.env.LVC_INICIO || Infinity)
const buildFeito = existsSync('dist/index.html') && statSync('dist/index.html').mtimeMs >= inicio
const servir = 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort'

export default defineConfig({
  testDir: './tests/smoke',
  // Os testes que escrevem tocam nos mesmos dados do seed: correm um de cada vez.
  // Os @readonly não escrevem nem terminam as sessões guardadas: podem ir a par.
  fullyParallel: leitura,
  workers: leitura ? 3 : 1,
  outputDir: `test-results${pasta}`,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `playwright-report${pasta}` }]],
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
      // Entra uma vez por papel e guarda a sessão em tests/.auth/
      name: 'sessoes',
      testMatch: 'sessoes.setup.mjs',
      use: { ...devices['Desktop Chrome'], trace: 'off', screenshot: 'off' },
    },
    {
      name: 'telemovel',
      dependencies: ['sessoes'],
      ...filtro,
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
      dependencies: ['sessoes'],
      ...filtro,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: usarServidorLocal
    ? {
        // Testa sempre o build de produção (dist/), não o servidor de desenvolvimento.
        command: buildFeito ? servir : `npx vite build && ${servir}`,
        timeout: 120_000,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
})
