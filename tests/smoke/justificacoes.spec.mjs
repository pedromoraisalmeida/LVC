// Os motivos de justificação existem e uma utilizadora com sessão consegue lê-los
// (RLS de `justifications`: SELECT só para `authenticated`).
// Precisa da migração 20261203180000_motivos_justificacao.sql aplicada.
import { expect, test } from '@playwright/test'
import { entrar } from './helpers.mjs'

const MOTIVOS = ['Doença', 'Lesão', 'Escola/Exames', 'Compromisso familiar', 'Transporte', 'Outro']

test.describe('Justificações', () => {
  test('o treinador lê os motivos de justificação, sem duplicados', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')

    const { data, error } = await page.evaluate(() =>
      window.supabaseClient.from('justifications').select('tipo'),
    )
    expect(error).toBeNull()

    const tipos = data.map((j) => j.tipo)
    for (const motivo of MOTIVOS) {
      expect(tipos.filter((t) => t === motivo), `motivo "${motivo}"`).toHaveLength(1)
    }
  })
})
