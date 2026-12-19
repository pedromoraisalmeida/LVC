import { expect, test } from '@playwright/test'
import { SEED, entrar, linhaDaLista, vigiarConsola } from './helpers.mjs'

test.describe('Dashboard', () => {
  test('carrega sem erros na consola', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await expect(linhaDaLista(page, '#teamsContainer', SEED.equipa.nome)).toBeVisible()
    // Dar tempo a pedidos que acabem depois de a lista aparecer.
    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('mostra a época atual e o estado de cada equipa', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await expect(page.locator('#teamsTitle')).toHaveText(/^Equipas · Época \d{4}\/\d{2}$/)
    // Lista compacta: escalão e papel na 2.ª linha; a etiqueta de estado só
    // aparece quando a equipa não está ativa.
    const linha = linhaDaLista(page, '#teamsContainer', SEED.equipa.nome)
    await expect(linha.locator('.item-meta-parte')).toHaveText(['Juvenis', 'Treinador'])
    await expect(linha.locator('.etiqueta')).toHaveCount(0)
    await expect(linha.locator('.item-abrir')).toBeVisible()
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
