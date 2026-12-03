import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, entrar, vigiarConsola } from './helpers.mjs'

test.describe('Calendário e detalhe de evento', () => {
  test('lista os eventos da equipa', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    // O seed cria 7 eventos para a "E2E Teste".
    await expect(page.locator('#eventsContainer .event-card')).toHaveCount(7)
    await expect(page.locator(`[data-event-id="${SEED.treinoFuturo}"]`)).toBeVisible()
    expect(erros).toEqual([])
  })

  test('abre o detalhe de um jogo e volta', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    await page.locator(`[data-event-id="${SEED.jogoFuturo}"]`).click()
    const detalhe = page.locator('#eventDetailsContainer')
    await expect(page.locator('#eventDetailsScreen')).toBeVisible()
    await expect(detalhe.getByRole('heading', { name: 'Jogo' })).toBeVisible()
    await expect(detalhe).toContainText('Pavilhão E2E')
    await expect(detalhe).toContainText('Adversário E2E')

    await detalhe.getByRole('button', { name: '← Voltar' }).click()
    await expect(page.locator('#calendarScreen')).toBeVisible()
    expect(erros).toEqual([])
  })
})
