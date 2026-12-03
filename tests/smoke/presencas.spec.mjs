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
})
