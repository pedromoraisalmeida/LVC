import { expect, test } from '@playwright/test'
import { SEED, entrar } from './helpers.mjs'

test.describe('Visibilidade por papel', () => {
  test('o treinador não vê equipas que não são suas', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await expect(page.locator('.team-card', { hasText: SEED.equipa.nome })).toBeVisible()
    await expect(page.locator('.team-card', { hasText: SEED.outraEquipa.nome })).toHaveCount(0)

    // Nem através de uma consulta direta à API com a sessão do treinador.
    const resultado = await page.evaluate(async (ids) => {
      const { data: equipas } = await supabaseClient.from('teams').select('id').eq('id', ids.equipa)
      const { data: eventos } = await supabaseClient.from('events').select('id').eq('id', ids.evento)
      return { equipas: equipas?.length ?? -1, eventos: eventos?.length ?? -1 }
    }, { equipa: SEED.outraEquipa.id, evento: SEED.eventoOutraEquipa })

    expect(resultado).toEqual({ equipas: 0, eventos: 0 })
  })

  test('o dashboard só mostra equipas da época atual', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await expect(page.locator('.team-card', { hasText: SEED.equipa.nome })).toBeVisible()
    await expect(page.locator('.team-card', { hasText: SEED.equipaEpocaAnterior.nome })).toHaveCount(0)

    // O treinador continua a ver a equipa da época anterior pela API (treina-a);
    // é o dashboard que filtra pela época atual.
    const visivel = await page.evaluate(async (id) => {
      const { data } = await supabaseClient.from('teams').select('id').eq('id', id)
      return data?.length ?? -1
    }, SEED.equipaEpocaAnterior.id)
    expect(visivel).toBe(1)
  })

  test('o coordenador vê todas as equipas da época atual', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'coordenador')
    await expect(page.locator('.team-card', { hasText: SEED.equipa.nome })).toBeVisible()
    const outra = page.locator('.team-card', { hasText: SEED.outraEquipa.nome })
    await expect(outra).toBeVisible()
    // Treina a E2E Teste (seed); a outra vê-a por ser coordenador.
    await expect(page.locator('.team-card', { hasText: SEED.equipa.nome })).toContainText('Treinador')
    await expect(outra).toContainText('Coordenação')
    await expect(page.locator('.team-card', { hasText: SEED.equipaEpocaAnterior.nome })).toHaveCount(0)
  })
})
