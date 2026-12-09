// Garante que a app construída pelo Vite arranca como antes (tarefa 1.3):
// - todos os handlers inline (onclick, onsubmit, ...) apontam para funções globais;
// - o cliente Supabase vem do bundle, sem env.js nem CDN;
// - (tarefa 2.5) o código da app já não usa auth.admin, o registo público nem
//   os helpers de debug.
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { vigiarConsola } from './helpers.mjs'

/** Nomes das funções chamadas em atributos on*="fn(...)" no index.html e nos templates do main.js. */
function handlersInline() {
  const fontes = ['index.html', 'main.js'].map((f) => readFileSync(f, 'utf8')).join('\n')
  const nomes = new Set()
  for (const [, nome] of fontes.matchAll(/\bon[a-z]+="\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\(/g)) {
    nomes.add(nome)
  }
  return [...nomes].sort()
}

test.describe('Build', () => {
  test('todos os handlers inline existem como funções globais', { tag: '@readonly' }, async ({ page }) => {
    const nomes = handlersInline()
    // Proteção contra a regex deixar de apanhar os handlers sem ninguém dar por isso.
    expect(nomes.length).toBeGreaterThan(20)

    const erros = vigiarConsola(page)
    await page.goto('/')
    await expect(page.locator('#loginScreen')).toBeVisible()

    const emFalta = await page.evaluate(
      (lista) => lista.filter((nome) => typeof window[nome] !== 'function'),
      nomes,
    )
    expect(emFalta).toEqual([])
    expect(erros).toEqual([])
  })

  test('não pede env.js nem o supabase-js do CDN', { tag: '@readonly' }, async ({ page }) => {
    const pedidos = []
    page.on('request', (req) => pedidos.push(req.url()))
    await page.goto('/')
    await expect(page.locator('#loginScreen')).toBeVisible()

    expect(pedidos.filter((url) => /\/env\.js(\?|$)/.test(url))).toEqual([])
    expect(pedidos.filter((url) => url.includes('cdn.jsdelivr.net'))).toEqual([])
    expect(await page.evaluate(() => typeof window.supabaseClient?.auth?.getUser)).toBe('function')
  })

  test('o código da app não usa auth.admin, signUp nem helpers de debug', { tag: '@readonly' }, () => {
    const ficheiros = [
      'index.html',
      'main.js',
      ...readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`),
    ]
    expect(ficheiros.length).toBeGreaterThan(5)
    const proibidos = ['auth.admin', 'signUp', 'window.test', 'Criar nova', 'toggleAuthMode']
    const encontrados = []
    for (const f of ficheiros) {
      const texto = readFileSync(f, 'utf8')
      for (const p of proibidos) if (texto.includes(p)) encontrados.push(`${f}: ${p}`)
    }
    expect(encontrados).toEqual([])
  })
})
