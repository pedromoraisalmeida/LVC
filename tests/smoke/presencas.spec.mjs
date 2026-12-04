import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, entrar, vigiarConsola } from './helpers.mjs'

// Escreve no LVC-dev (tabela attendances do treino futuro do seed).
// Não tem a tag @readonly: não corre contra previews.
test.describe('Presenças', () => {
  test('marcar e desmarcar uma presença', async ({ page }) => {
    const erros = vigiarConsola(page)
    page.on('dialog', (d) => {
      erros.push(`alert: ${d.message()}`)
      d.dismiss()
    })

    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await page.locator(`[data-event-id="${SEED.treinoFuturo}"]`).click()
    await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
    await expect(page.locator('#attendanceScreen')).toBeVisible()

    const linha = page.locator('.attendance-item', { hasText: SEED.atleta })
    const presente = linha.locator('.status-btn', { hasText: 'Presente' })
    await expect(linha).toBeVisible()

    // Se uma execução anterior falhou a meio, limpar o estado primeiro.
    const ativo = linha.locator('.status-btn.active')
    if (await ativo.count()) {
      await ativo.click()
      await expect(linha.locator('.status-btn.active')).toHaveCount(0)
    }

    await presente.click()
    await expect(linha.locator('.status-btn', { hasText: 'Presente' })).toHaveClass(/active/)

    // Clicar outra vez no mesmo estado apaga a marcação.
    await linha.locator('.status-btn', { hasText: 'Presente' }).click()
    await expect(linha.locator('.status-btn.active')).toHaveCount(0)

    expect(erros).toEqual([])
  })

  test('a lista segue as inscrições na data do evento', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    const abrirPresencas = async (eventId) => {
      await page.locator(`[data-event-id="${eventId}"]`).click()
      await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
      await expect(page.locator('#attendanceScreen')).toBeVisible()
      await expect(page.locator('#attendanceContainer .loading')).toHaveCount(0)
    }

    // Treino de há 14 dias: a atleta que saiu há 10 dias ainda estava inscrita.
    await abrirPresencas(SEED.treinoPassado)
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaSaida.nome })).toBeVisible()

    await page.getByRole('button', { name: '← Voltar ao Calendário' }).click()
    await expect(page.locator('#calendarScreen')).toBeVisible()

    // Treino futuro: já não aparece. A dupla aparece com o número e as posições
    // da inscrição nesta equipa.
    await abrirPresencas(SEED.treinoFuturo)
    await expect(page.locator('.attendance-item', { hasText: SEED.atleta })).toBeVisible()
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaSaida.nome })).toHaveCount(0)
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaDupla.nome }).locator('.position'))
      .toHaveText('#10 · Central, Zona 4')
    // Ordenadas por número: a nº 1 primeiro.
    await expect(page.locator('.attendance-item .name').first()).toHaveText(SEED.atleta)

    expect(erros).toEqual([])
  })
})
