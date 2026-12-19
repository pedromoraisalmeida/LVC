// Equipas por época, propostas e alertas (tarefa 2.2), pela API e com as sessões
// da app. Os testes SQL completos estão em supabase/tests/rls_equipas.sql.
//
// Escreve no LVC-dev: o treinador cria uma proposta "E2E Proposta <hora>", que o
// coordenador apaga no fim (e no início, se tiver ficado alguma de uma execução
// anterior que falhou a meio).
import { expect, test } from '@playwright/test'
import { SEED, entrar, linhaDaLista } from './helpers.mjs'

/** Apaga, com a sessão do coordenador, as propostas de teste que existam. */
async function apagarPropostas(page) {
  return page.evaluate(async () => {
    const { error } = await supabaseClient.from('teams').delete().like('nome', 'E2E Proposta %')
    return error?.message ?? null
  })
}

test.describe('Equipas', () => {
  test('o treinador propõe uma equipa: fica pendente e com ele como treinador; não a aprova', async ({ page, browser }) => {
    // Coordenador noutro contexto (sessão separada), só para limpar.
    const coord = await browser.newPage()
    await entrar(coord, 'coordenador')
    expect(await apagarPropostas(coord)).toBeNull()

    try {
      await entrar(page, 'treinador')
      const nome = `E2E Proposta ${Date.now()}`

      const proposta = await page.evaluate(async (nome) => {
        const { data: { user } } = await supabaseClient.auth.getUser()
        // Tenta entrar já ativa: o trigger força 'pendente'.
        const { data, error } = await supabaseClient
          .from('teams')
          .insert({ nome, escalao: 'minis', estado: 'ativa' })
          .select('id, estado, proposta_por')
          .single()
        if (error) return { erro: error.message }
        const { data: ligacoes } = await supabaseClient
          .from('team_coaches').select('user_id').eq('team_id', data.id)
        const aprovar = await supabaseClient
          .from('teams').update({ estado: 'aprovada' }).eq('id', data.id)
        return {
          estado: data.estado,
          propostaPorMim: data.proposta_por === user.id,
          treinadores: ligacoes.map(l => l.user_id === user.id ? 'eu' : 'outro'),
          erroAprovar: aprovar.error?.message ?? null,
        }
      }, nome)

      expect(proposta).toEqual({
        estado: 'pendente',
        propostaPorMim: true,
        treinadores: ['eu'],
        erroAprovar: expect.stringContaining('Só o coordenador'),
      })

      // A proposta aparece no dashboard do treinador como pendente (a sessão
      // mantém-se ao recarregar e a app abre logo no dashboard).
      await page.reload()
      await expect(page.locator('#dashboardScreen')).toBeVisible()
      const linha = linhaDaLista(page, '#teamsContainer', nome)
      await expect(linha.locator('.etiqueta')).toHaveText('Pendente')
      await expect(linha.locator('.item-meta')).toContainText('Treinador')
    } finally {
      expect(await apagarPropostas(coord)).toBeNull()
      await coord.close()
    }
  })

  test('teams_alertas: o coordenador vê a equipa ativa sem 2 treinadores; o treinador não vê alertas', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'coordenador')
    const alertas = await page.evaluate(async () => {
      const { data, error } = await supabaseClient.from('teams_alertas').select('team_id, n_treinadores')
      return error ? { erro: error.message } : data
    })
    expect(alertas).toContainEqual({ team_id: SEED.outraEquipa.id, n_treinadores: 0 })
    expect(alertas.map(a => a.team_id)).not.toContain(SEED.equipa.id)

    await page.getByRole('button', { name: 'Sair' }).click()
    await entrar(page, 'treinador', { navegar: false })
    const doTreinador = await page.evaluate(async () => {
      const { data, error } = await supabaseClient.from('teams_alertas').select('team_id')
      return error ? { erro: error.message } : data.length
    })
    expect(doTreinador).toBe(0)
  })
})
