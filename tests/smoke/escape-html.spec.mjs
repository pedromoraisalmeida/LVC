import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, entrar, vigiarConsola } from './helpers.mjs'

// Escreve no LVC-dev: cria uma atleta temporária na equipa E2E Teste e apaga-a
// no fim. Não tem a tag @readonly: não corre contra previews.
// Só o super_admin pode gerir athletes (RLS), por isso a criação e a limpeza
// são feitas com a sessão do admin, através do window.supabaseClient da app.

const NOME_XSS = '<img src=x onerror=alert(1)>'
const NUMERO = 99

/** Abre uma página nova com login de admin e corre fn(supabaseClient, args) nela. */
async function comoAdmin(browser, fn, args) {
  const page = await browser.newPage()
  try {
    await entrar(page, 'admin')
    return await page.evaluate(fn, args)
  } finally {
    await page.close()
  }
}

async function apagarAtleta(browser) {
  const erro = await comoAdmin(browser, async ({ equipa, numero }) => {
    const { error } = await window.supabaseClient
      .from('athletes').delete().eq('team_id', equipa).eq('numero', numero)
    return error?.message ?? null
  }, { equipa: SEED.equipa.id, numero: NUMERO })
  expect(erro).toBeNull()
}

test.describe('Escape de HTML', () => {
  test.afterEach(async ({ browser }) => {
    await apagarAtleta(browser)
  })

  test('um nome de atleta com HTML aparece como texto nas presenças', async ({ browser, page }) => {
    // Limpa restos de uma execução anterior que tenha falhado a meio.
    await apagarAtleta(browser)
    const erroInsert = await comoAdmin(browser, async ({ equipa, nome, numero }) => {
      const { error } = await window.supabaseClient
        .from('athletes').insert({ team_id: equipa, nome, numero, posicao: 'Central' })
      return error?.message ?? null
    }, { equipa: SEED.equipa.id, nome: NOME_XSS, numero: NUMERO })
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
