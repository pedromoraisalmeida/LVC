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
})
