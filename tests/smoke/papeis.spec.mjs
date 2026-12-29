// Papéis e privilégios da tarefa 2.1 (migração 20261204100000_papeis_epocas_escaloes).
// Os testes de SQL completos estão em supabase/tests/rls_utilizadores.sql; aqui
// confirma-se o mesmo pela API, como a app a usa.
import { expect, test } from '@playwright/test'
import { entrar, vigiarConsola } from './helpers.mjs'

const PAPEIS_ESPERADOS = {
  admin: 'super_admin',
  coordenador: 'coordenador',
  treinador: 'treinador',
}

/** users.role e users.ativo do utilizador com sessão iniciada na página. */
async function perfilAtual(page) {
  return page.evaluate(async () => {
    const { data: { user } } = await supabaseClient.auth.getUser()
    const { data, error } = await supabaseClient
      .from('users')
      .select('role, ativo')
      .eq('id', user.id)
      .single()
    return { ...data, erro: error?.message ?? null }
  })
}

test.describe('Papéis', () => {
  for (const [papel, role] of Object.entries(PAPEIS_ESPERADOS)) {
    test(`${papel}: dashboard sem erros e users.role = ${role}`, { tag: '@readonly' }, async ({ page }) => {
      const erros = vigiarConsola(page)
      await entrar(page, papel)
      expect(await perfilAtual(page)).toEqual({ role, ativo: true, erro: null })
      await page.waitForLoadState('networkidle')
      expect(erros).toEqual([])
    })
  }

  test('o treinador não consegue mudar o próprio role', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    const erro = await page.evaluate(async () => {
      const { data: { user } } = await supabaseClient.auth.getUser()
      const { error } = await supabaseClient
        .from('users')
        .update({ role: 'coordenador' })
        .eq('id', user.id)
      return error?.code ?? null
    })
    expect(erro).toBe('42501')
    expect(await perfilAtual(page)).toEqual({ role: 'treinador', ativo: true, erro: null })
  })
})

test.describe('Sem login (anon)', () => {
  test('não lê nenhuma tabela', { tag: '@readonly' }, async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#loginScreen')).toBeVisible()
    const resultados = await page.evaluate(async () => {
      const tabelas = ['users', 'teams', 'team_coaches', 'teams_alertas', 'athletes',
        'athlete_teams', 'athlete_contacts', 'v_historico_atleta', 'events',
        'attendances', 'attendance_log', 'justifications', 'epocas', 'escaloes']
      const saida = {}
      for (const t of tabelas) {
        const { data, error } = await supabaseClient.from(t).select('*').limit(1)
        saida[t] = error?.code ?? `leu ${data?.length ?? 0} linhas`
      }
      return saida
    })
    for (const [tabela, codigo] of Object.entries(resultados)) {
      expect(codigo, tabela).toBe('42501')
    }
  })

  test('não escreve em epocas', { tag: '@readonly' }, async ({ page }) => {
    await page.goto('/')
    const codigo = await page.evaluate(async () => {
      const { error } = await supabaseClient
        .from('epocas')
        .insert({ nome: '2099/00', data_inicio: '2099-09-01', data_fim: '2100-08-31' })
      return error?.code ?? null
    })
    expect(codigo).toBe('42501')
  })
})
