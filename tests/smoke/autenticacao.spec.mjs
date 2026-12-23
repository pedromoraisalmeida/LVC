import { expect, test } from '@playwright/test'
import { credenciais, entrarManual, vigiarConsola } from './helpers.mjs'

test.describe('Autenticação', () => {
  test('o ecrã de login aparece', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await page.goto('/')
    await expect(page.locator('#loginScreen')).toBeVisible()
    await expect(page.locator('#username')).toBeVisible()
    await expect(page.locator('#password')).toBeVisible()
    await expect(page.locator('#authBtn')).toHaveText('Entrar')
    expect(erros).toEqual([])
  })

  test('password errada mostra erro e não entra', { tag: '@readonly' }, async ({ page }) => {
    const { user } = credenciais('treinador')
    await page.goto('/')
    await page.locator('#username').fill(user)
    await page.locator('#password').fill('password-errada-de-proposito')
    await page.locator('#authBtn').click()
    await expect(page.locator('#authError')).toBeVisible()
    await expect(page.locator('#dashboardScreen')).toBeHidden()
  })

  test('login e logout', { tag: '@readonly' }, async ({ page }) => {
    await entrarManual(page, 'treinador')
    await expect(page.locator('#userEmail')).toContainText('@')

    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(page.locator('#loginScreen')).toBeVisible()
    await expect(page.locator('#dashboardScreen')).toBeHidden()

    // Depois de sair, recarregar a página não volta a entrar.
    await page.reload()
    await expect(page.locator('#loginScreen')).toBeVisible()
  })
})
