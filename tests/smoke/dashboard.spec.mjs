import { expect, test } from '@playwright/test'
import { SEED, entrar, vigiarConsola } from './helpers.mjs'

test.describe('Dashboard', () => {
  test('carrega sem erros na consola', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await expect(page.locator('.team-card', { hasText: SEED.equipa.nome })).toBeVisible()
    // Dar tempo a pedidos que acabem depois de a lista aparecer.
    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('sem scroll horizontal da página', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    const larguras = await page.evaluate(() => ({
      conteudo: document.documentElement.scrollWidth,
      janela: window.innerWidth,
    }))
    expect(larguras.conteudo).toBeLessThanOrEqual(larguras.janela)
  })
})
