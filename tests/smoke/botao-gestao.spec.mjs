// O botão "Gestão" do dashboard só pode aparecer ao super_admin e (desde a 2.5)
// ao coordenador, mesmo quando outro utilizador entra no mesmo separador depois
// de um logout (a app não recarrega a página ao sair).
import { expect, test } from '@playwright/test'
import { entrar, entrarManual, esperarRede, seguirRede, vigiarConsola } from './helpers.mjs'

test.describe('Botão Gestão', () => {
  test('não fica visível para o treinador depois de um logout do admin', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)

    seguirRede(page)
    await entrarManual(page, 'admin')
    await expect(page.locator('#managementBtn')).toBeVisible()

    // Sair com pedidos do dashboard em curso dava 401 na consola
    await esperarRede(page)
    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(page.locator('#loginScreen')).toBeVisible()

    await entrarManual(page, 'treinador', { navegar: false })
    await expect(page.locator('#managementBtn')).toHaveCount(0)

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('aparece ao coordenador', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await expect(page.locator('#managementBtn')).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })
})
