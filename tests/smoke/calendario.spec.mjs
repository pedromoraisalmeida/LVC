import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, abrirEvento, entrar, fixarDiaDoSeed, linhaDoEvento, vigiarConsola } from './helpers.mjs'

test.describe('Calendário e detalhe de evento', () => {
  test('lista os eventos da equipa', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    // O seed cria 8 eventos para a "E2E Teste".
    await page.locator('#calendarioMostrarAnteriores').check()
    await expect(page.locator('#eventsContainer .item-lista')).toHaveCount(8)
    const treino = await linhaDoEvento(page, SEED.treinoFuturo)
    await expect(treino.locator('.etiqueta')).toHaveText('Treino')
    // Hora em HH:MM, sem segundos
    await expect(treino.locator('.item-meta-parte').first()).toHaveText('18:30')
    expect(erros).toEqual([])
  })

  test('por omissão mostra de há 7 dias em diante; os anteriores a pedido', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await fixarDiaDoSeed(page)
    await page.evaluate(() => window.renderTeamEvents())

    // No dia do seed: anteriores são os treinos de há 45 e 14 dias; o de há 7 já conta
    await expect(page.locator('#listaEventos .item-lista')).toHaveCount(6)
    await expect(page.locator('#eventsContainer')).toContainText('2 eventos anteriores escondidos.')
    await expect(page.locator(`[data-event-id="${SEED.treinoPassado}"]`)).toHaveCount(0)

    await page.locator('#calendarioMostrarAnteriores').check()
    // Do mais recente para o mais antigo: há 14 dias primeiro
    await expect(page.locator('#listaEventosAnteriores .item-lista')).toHaveCount(2)
    await expect(page.locator('#listaEventosAnteriores .item-lista').first())
      .toHaveAttribute('data-event-id', SEED.treinoPassado)

    // Abrir um anterior e voltar mantém a escolha
    await abrirEvento(page, SEED.treinoPassado)
    await expect(page.locator('#eventDetailsContainer')).toContainText('18:30')
    await expect(page.locator('#eventDetailsContainer')).not.toContainText('18:30:00')
    await page.locator('#eventDetailsContainer').getByRole('button', { name: '← Voltar' }).click()
    await expect(page.locator('#listaEventosAnteriores .item-lista')).toHaveCount(2)
    expect(erros).toEqual([])
  })

  test('abre o detalhe de um jogo e volta', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    await abrirEvento(page, SEED.jogoFuturo)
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
