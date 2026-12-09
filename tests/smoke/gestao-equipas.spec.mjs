// Ecrã "Equipas" do coordenador (tarefa 3.1): lista por época, criar, editar,
// arquivar e desarquivar. As regras (estados, nome por época, quem pode) são do
// RLS e dos triggers e estão em supabase/tests/rls_equipas.sql.
//
// O teste de CRUD escreve no LVC-dev: cria uma equipa "E2E Gestão <hora>" na
// época atual e apaga-a no fim (e no início, se tiver ficado alguma de uma
// execução anterior que falhou a meio).
import { expect, test } from '@playwright/test'
import { SEED, entrar, vigiarConsola } from './helpers.mjs'

/** Abre o ecrã a partir do dashboard e espera pela lista. */
async function abrirEquipas(page) {
  await page.locator('#teamsMgmtBtn').click()
  await expect(page.locator('#teamsManagementScreen')).toBeVisible()
  await expect(page.locator('#equipasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

const cartao = (page, nome) =>
  page.locator('#equipasListContainer .team-card', { has: page.locator('h3', { hasText: new RegExp(`^${nome}$`) }) })

/** Apaga, com a sessão do coordenador, as equipas de teste que existam. */
async function apagarEquipasTeste(page) {
  return page.evaluate(async () => {
    const { error } = await supabaseClient.from('teams').delete().like('nome', 'E2E Gestão %')
    return error?.message ?? null
  })
}

test.describe('Equipas do coordenador', () => {
  test('o coordenador vê as equipas por época, com estado e treinadores', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirEquipas(page)

    // Época atual por defeito
    await expect(page.locator('#equipasEpoca option:checked')).toHaveText(/\(atual\)$/)
    await expect(page.locator('#novaEquipaBtn')).toBeVisible()

    const teste = cartao(page, SEED.equipa.nome)
    await expect(teste.locator('.team-badge')).toHaveText('Juvenis')
    await expect(teste.locator('.team-estado')).toHaveText('Ativa')
    await expect(teste.locator('.equipa-treinadores')).toHaveText('2/2 treinadores')
    await expect(teste.getByRole('button', { name: 'Editar' })).toBeVisible()
    await expect(teste.getByRole('button', { name: 'Arquivar' })).toBeVisible()

    const outra = cartao(page, SEED.outraEquipa.nome)
    await expect(outra.locator('.team-estado')).toHaveText('Ativa')
    await expect(outra.locator('.equipa-treinadores')).toHaveText('0/2 treinadores')

    await expect(cartao(page, SEED.equipaEpocaAnterior.nome)).toHaveCount(0)

    // Época anterior (já acabou): sem "Nova Equipa"
    await page.locator('#equipasEpoca').selectOption({ label: '2025/26' })
    await expect(cartao(page, SEED.equipaEpocaAnterior.nome).locator('.team-estado')).toHaveText('Ativa')
    await expect(cartao(page, SEED.equipa.nome)).toHaveCount(0)
    await expect(page.locator('#novaEquipaBtn')).toBeHidden()

    // Sem scroll horizontal da página (a 390 px no projeto telemovel), e o
    // seletor de época não fica por baixo do cabeçalho fixo.
    const medidas = await page.evaluate(() => ({
      conteudo: document.documentElement.scrollWidth,
      janela: window.innerWidth,
      fimCabecalho: document.querySelector('#teamsManagementScreen .header').getBoundingClientRect().bottom,
      topoSeletor: document.querySelector('label[for="equipasEpoca"]').getBoundingClientRect().top,
    }))
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.janela)
    expect(medidas.topoSeletor).toBeGreaterThanOrEqual(medidas.fimCabecalho)
    expect(erros).toEqual([])
  })

  test('o treinador não tem o ecrã: sem botão e devolvido ao dashboard', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await expect(page.locator('#teamsMgmtBtn')).toBeHidden()
    await page.evaluate(() => window.showTeamsManagement())
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    await expect(page.locator('#teamsManagementScreen')).toBeHidden()
  })

  test('criar (aprovada, não ativa), editar, nome repetido, arquivar e desarquivar', async ({ page }) => {
    const erros = vigiarConsola(page)
    const dialogos = []
    page.on('dialog', (d) => {
      dialogos.push(d.message())
      d.accept()
    })

    await entrar(page, 'coordenador')
    expect(await apagarEquipasTeste(page)).toBeNull()

    const nome = `E2E Gestão ${Date.now()}`
    const nomeNovo = `${nome} B`
    try {
      await abrirEquipas(page)

      // Criar
      await page.locator('#novaEquipaBtn').click()
      await expect(page.locator('#teamFormContainer')).toBeVisible()
      await expect(page.locator('#teamFormEpoca')).toHaveText(/^Época \d{4}\/\d{2}$/)
      await page.locator('#teamFormNome').fill(nome)
      await page.locator('#teamFormEscalao').selectOption({ label: 'Minis' })
      await page.locator('#teamFormDescricao').fill('Criada pelos testes de fumo.')
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()
      await expect(page.locator('#equipasListContainer .gestao-aviso')).toContainText('fica aprovada')

      let c = cartao(page, nome)
      await expect(c.locator('.team-estado')).toHaveText('Aprovada')
      await expect(c.locator('.team-badge')).toHaveText('Minis')
      await expect(c.locator('.equipa-treinadores')).toHaveText('0/2 treinadores')
      await expect(c.locator('.equipa-descricao')).toHaveText('Criada pelos testes de fumo.')

      // Aprovada não aparece nos alertas (só as ativas com menos de 2 treinadores)
      const nosAlertas = await page.evaluate(async (nome) => {
        const { data, error } = await supabaseClient.from('teams_alertas').select('nome').eq('nome', nome)
        return error ? error.message : data.length
      }, nome)
      expect(nosAlertas).toBe(0)

      // Editar nome e escalão
      await c.getByRole('button', { name: 'Editar' }).click()
      await expect(page.locator('#teamFormNome')).toHaveValue(nome)
      await expect(page.locator('#teamFormEscalao')).toHaveValue('minis')
      await page.locator('#teamFormNome').fill(nomeNovo)
      await page.locator('#teamFormEscalao').selectOption({ label: 'Infantis' })
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()
      c = cartao(page, nomeNovo)
      await expect(c.locator('.team-badge')).toHaveText('Infantis')
      await expect(c.locator('.team-estado')).toHaveText('Aprovada')

      // Nome repetido na mesma época: erro no formulário, que fica aberto
      await c.getByRole('button', { name: 'Editar' }).click()
      await page.locator('#teamFormNome').fill(SEED.equipa.nome)
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormErro')).toHaveText('❌ Já existe uma equipa com esse nome nesta época.')
      await expect(page.locator('#teamFormContainer')).toBeVisible()
      await page.locator('#teamFormContainer').getByRole('button', { name: 'Cancelar' }).click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()

      // Aparece no dashboard (época atual, não arquivada)
      await page.getByRole('button', { name: '← Voltar' }).first().click()
      await expect(page.locator('#dashboardScreen')).toBeVisible()
      await expect(page.locator('#teamsContainer .team-card', { hasText: nomeNovo }).locator('.team-estado'))
        .toHaveText('Aprovada')

      // Arquivar: a confirmação avisa dos contactos dos EE
      await abrirEquipas(page)
      await cartao(page, nomeNovo).getByRole('button', { name: 'Arquivar' }).click()
      await expect(page.locator('#equipasListContainer .gestao-aviso')).toHaveText(`Equipa ${nomeNovo} arquivada.`)
      expect(dialogos.at(-1)).toContain('Os treinadores deixam de ver os contactos dos encarregados de educação')
      await expect(cartao(page, nomeNovo)).toHaveCount(0)
      await expect(page.locator('#equipasListContainer')).toContainText(/arquivadas? escondidas?\./)

      await page.locator('#equipasMostrarArquivadas').check()
      c = cartao(page, nomeNovo)
      await expect(c.locator('.team-estado')).toHaveText('Arquivada')
      await expect(c.getByRole('button', { name: 'Editar' })).toHaveCount(0)

      // Sai do dashboard
      await page.getByRole('button', { name: '← Voltar' }).first().click()
      await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
      await expect(page.locator('#teamsContainer .team-card', { hasText: nomeNovo })).toHaveCount(0)

      // Desarquivar: volta a aprovada (sem treinadores)
      await abrirEquipas(page)
      await page.locator('#equipasMostrarArquivadas').check()
      await cartao(page, nomeNovo).getByRole('button', { name: 'Desarquivar' }).click()
      await expect(page.locator('#equipasListContainer .gestao-aviso'))
        .toHaveText(`Equipa ${nomeNovo} desarquivada (Aprovada).`)
      await expect(cartao(page, nomeNovo).locator('.team-estado')).toHaveText('Aprovada')

      // O nome repetido dá um 409 do PostgREST, que o Chromium regista na consola
      // como erro de rede; é o único esperado.
      const naoEsperados = erros.filter(e => !/status of 409/.test(e))
      expect(erros.length - naoEsperados.length).toBe(1)
      expect(naoEsperados).toEqual([])
    } finally {
      expect(await apagarEquipasTeste(page)).toBeNull()
    }
  })
})
