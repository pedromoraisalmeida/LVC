import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, entrar, vigiarConsola } from './helpers.mjs'

// Escreve no LVC-dev: cria uma atleta temporária na equipa E2E Teste e apaga-a
// no fim. Não tem a tag @readonly: não corre contra previews.
// Desde a 2.3, a atleta (pessoa) e a inscrição são criadas pelo treinador, o que
// também exercita o RLS novo pela API; só o coordenador apaga atletas, por isso
// a limpeza é feita com a sessão dele. Tudo através do window.supabaseClient.

const NOME_XSS = '<img src=x onerror=alert(1)>'
const ATLETA_ID = 'e2e00000-0000-4000-8000-0000000000d1'
const NUMERO = 99

/** Abre uma página nova com login de um papel e corre fn(args) nela. */
async function comoPapel(browser, papel, fn, args) {
  const page = await browser.newPage()
  try {
    await entrar(page, papel)
    return await page.evaluate(fn, args)
  } finally {
    await page.close()
  }
}

// Desde a 3.4 a BD recusa apagar atletas com presenças (trigger
// athletes_impedir_apagar_com_presencas): apagam-se primeiro as presenças que
// tenham ficado de uma execução que falhou entre os dois cliques.
async function apagarAtleta(browser) {
  const erro = await comoPapel(browser, 'coordenador', async (id) => {
    const c = window.supabaseClient
    const presencas = await c.from('attendances').delete().eq('athlete_id', id)
    if (presencas.error) return `presenças: ${presencas.error.message}`
    const { error } = await c.from('athletes').delete().eq('id', id)
    return error?.message ?? null
  }, ATLETA_ID)
  expect(erro).toBeNull()
}

test.describe('Escape de HTML', () => {
  test.afterEach(async ({ browser }) => {
    await apagarAtleta(browser)
  })

  test('um nome de atleta com HTML aparece como texto nas presenças', async ({ browser, page }) => {
    // Limpa restos de uma execução anterior que tenha falhado a meio.
    await apagarAtleta(browser)
    const erroInsert = await comoPapel(browser, 'treinador', async ({ id, equipa, nome, numero }) => {
      const pessoa = await window.supabaseClient.from('athletes').insert({ id, nome })
      if (pessoa.error) return pessoa.error.message
      const inscricao = await window.supabaseClient
        .from('athlete_teams').insert({ athlete_id: id, team_id: equipa, numero, posicoes: ['central'] })
      return inscricao.error?.message ?? null
    }, { id: ATLETA_ID, equipa: SEED.equipa.id, nome: NOME_XSS, numero: NUMERO })
    expect(erroInsert).toBeNull()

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

    const nome = page.locator('.attendance-item .name', { hasText: NOME_XSS })
    await expect(nome).toHaveText(NOME_XSS)
    await expect(page.locator('#attendanceContainer img')).toHaveCount(0)

    // Os onclick gerados continuam a funcionar (os ids passam por jsArg).
    const linha = page.locator('.attendance-item', { has: page.locator('.name', { hasText: NOME_XSS }) })
    await linha.locator('.status-btn', { hasText: 'Presente' }).click()
    await expect(linha.locator('.status-btn', { hasText: 'Presente' })).toHaveClass(/active/)
    await linha.locator('.status-btn', { hasText: 'Presente' }).click()
    await expect(linha.locator('.status-btn.active')).toHaveCount(0)

    expect(erros).toEqual([])
  })
})
