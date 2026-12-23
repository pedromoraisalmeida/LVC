// Ecrã "Equipas" do coordenador (tarefa 3.1): lista por época, criar, editar,
// arquivar e desarquivar; desde a 3.2, os treinadores de cada equipa e o aviso
// das equipas ativas com menos de 2 treinadores (também no dashboard). As
// regras (estados, nome por época, máximo 2 treinadores, quem pode) são do RLS
// e dos triggers e estão em supabase/tests/rls_equipas.sql.
//
// Os testes que escrevem no LVC-dev criam equipas "E2E Gestão <hora>" e
// "E2E Treinadores <hora>" na época atual e apagam-nas no fim (e no início, se
// tiver ficado alguma de uma execução anterior que falhou a meio). O teste dos
// treinadores usa as contas e2e_treinador, e2e_coordenador e o perfil
// e2e_treinador2 criado pelo seed.
import { expect, test } from '@playwright/test'
import { SEED, acoesDaLinha, clicarAcao, entrar, entrarManual, esperarRede, linhaDaLista, seguirRede, vigiarConsola } from './helpers.mjs'

/** Abre o ecrã a partir do dashboard e espera pela lista. */
async function abrirEquipas(page) {
  await page.locator('#teamsMgmtBtn').click()
  await expect(page.locator('#teamsManagementScreen')).toBeVisible()
  await expect(page.locator('#equipasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

// Linha da lista compacta do ecrã Equipas (src/ui/lista.js)
const cartao = (page, nome) => linhaDaLista(page, '#equipasListContainer', nome)
const escalao = (linha) => linha.locator('.item-meta-parte').first()
const estado = (linha) => linha.locator('.etiqueta')

/** Apaga, com a sessão do coordenador, as equipas de teste que existam. */
async function apagarEquipasTeste(page, prefixo = 'E2E Gestão ') {
  return page.evaluate(async (prefixo) => {
    const { error } = await supabaseClient.from('teams').delete().like('nome', `${prefixo}%`)
    return error?.message ?? null
  }, prefixo)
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
    await expect(escalao(teste)).toHaveText('Juvenis')
    await expect(estado(teste)).toHaveText('Ativa')
    await expect(teste.locator('.equipa-treinadores')).toHaveText(/^.+, .+$/)
    await expect(teste.locator('.equipa-falta')).toHaveCount(0)
    // Ações no menu "⋯"
    expect(await acoesDaLinha(teste)).toEqual(['Editar', 'Treinadores', 'Arquivar', 'Atletas', 'Treinos'])

    const outra = cartao(page, SEED.outraEquipa.nome)
    await expect(estado(outra)).toHaveText('Ativa')
    // Ativa sem treinadores (A1): só o aviso na linha, e aviso no topo
    await expect(outra.locator('.equipa-treinadores')).toHaveCount(0)
    await expect(outra.locator('.equipa-falta')).toHaveText('⚠️ Faltam 2 treinadores')
    await expect(page.locator('#equipasAvisoTreinadores')).toContainText(`${SEED.outraEquipa.nome} (0)`)

    await expect(cartao(page, SEED.equipaEpocaAnterior.nome)).toHaveCount(0)

    // Época anterior (já acabou): sem "Nova Equipa"
    await page.locator('#equipasEpoca').selectOption({ label: '2025/26' })
    await expect(estado(cartao(page, SEED.equipaEpocaAnterior.nome))).toHaveText('Ativa')
    await expect(cartao(page, SEED.equipa.nome)).toHaveCount(0)
    await expect(page.locator('#novaEquipaBtn')).toBeHidden()

    // Sem scroll horizontal da página (a 390 px no projeto telemovel), e o
    // seletor de época não fica tapado pelo cabeçalho.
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
      await expect(estado(c)).toHaveText('Aprovada')
      await expect(escalao(c)).toHaveText('Minis')
      // desde a 3.3 a aprovada também mostra os treinadores em falta
      await expect(c.locator('.equipa-falta')).toHaveText('⚠️ Faltam 2 treinadores')
      // A descrição não aparece na lista compacta, mas entra na pesquisa
      await expect(c).not.toContainText('Criada pelos testes de fumo.')
      await expect(c).toHaveAttribute('data-pesquisa', /criada pelos testes de fumo/)

      // Aprovada não aparece nos alertas (só as ativas com menos de 2 treinadores)
      const nosAlertas = await page.evaluate(async (nome) => {
        const { data, error } = await supabaseClient.from('teams_alertas').select('nome').eq('nome', nome)
        return error ? error.message : data.length
      }, nome)
      expect(nosAlertas).toBe(0)

      // Editar nome e escalão
      await clicarAcao(c, 'Editar')
      await expect(page.locator('#teamFormNome')).toHaveValue(nome)
      await expect(page.locator('#teamFormDescricao')).toHaveValue('Criada pelos testes de fumo.')
      await expect(page.locator('#teamFormEscalao')).toHaveValue('minis')
      await page.locator('#teamFormNome').fill(nomeNovo)
      await page.locator('#teamFormEscalao').selectOption({ label: 'Infantis' })
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()
      c = cartao(page, nomeNovo)
      await expect(escalao(c)).toHaveText('Infantis')
      await expect(estado(c)).toHaveText('Aprovada')

      // Nome repetido na mesma época: erro no formulário, que fica aberto
      await clicarAcao(c, 'Editar')
      await page.locator('#teamFormNome').fill(SEED.equipa.nome)
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormErro')).toHaveText('❌ Já existe uma equipa com esse nome nesta época.')
      await expect(page.locator('#teamFormContainer')).toBeVisible()
      await page.locator('#teamFormContainer').getByRole('button', { name: 'Cancelar' }).click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()

      // Aparece no dashboard (época atual, não arquivada)
      await page.getByRole('button', { name: '← Voltar' }).first().click()
      await expect(page.locator('#dashboardScreen')).toBeVisible()
      await expect(linhaDaLista(page, '#teamsContainer', nomeNovo).locator('.etiqueta')).toHaveText('Aprovada')

      // Arquivar: a confirmação avisa dos contactos dos EE
      await abrirEquipas(page)
      await clicarAcao(cartao(page, nomeNovo), 'Arquivar')
      await expect(page.locator('#equipasListContainer .gestao-aviso')).toHaveText(`Equipa ${nomeNovo} arquivada.`)
      expect(dialogos.at(-1)).toContain('Os treinadores deixam de ver os contactos dos encarregados de educação')
      await expect(cartao(page, nomeNovo)).toHaveCount(0)
      await expect(page.locator('#equipasListContainer')).toContainText(/arquivadas? escondidas?\./)

      await page.locator('#equipasMostrarArquivadas').check()
      c = cartao(page, nomeNovo)
      await expect(estado(c)).toHaveText('Arquivada')
      // Só "Desarquivar", como botão na linha (sem menu)
      expect(await acoesDaLinha(c)).toEqual(['Desarquivar'])
      await expect(c.locator('details.menu-acoes')).toHaveCount(0)

      // Sai do dashboard
      await page.getByRole('button', { name: '← Voltar' }).first().click()
      await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
      await expect(linhaDaLista(page, '#teamsContainer', nomeNovo)).toHaveCount(0)

      // Desarquivar: volta a aprovada (sem treinadores)
      await abrirEquipas(page)
      await page.locator('#equipasMostrarArquivadas').check()
      await clicarAcao(cartao(page, nomeNovo), 'Desarquivar')
      await expect(page.locator('#equipasListContainer .gestao-aviso'))
        .toHaveText(`Equipa ${nomeNovo} desarquivada (Aprovada).`)
      await expect(estado(cartao(page, nomeNovo))).toHaveText('Aprovada')

      // O nome repetido dá um 409 do PostgREST, que o Chromium regista na consola
      // como erro de rede; é o único esperado.
      const naoEsperados = erros.filter(e => !/status of 409/.test(e))
      expect(erros.length - naoEsperados.length).toBe(1)
      expect(naoEsperados).toEqual([])
    } finally {
      expect(await apagarEquipasTeste(page)).toBeNull()
    }
  })

  test('a janela Treinadores de uma equipa com 2/2: sem "Adicionar" e sem scroll horizontal', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirEquipas(page)
    await clicarAcao(cartao(page, SEED.equipa.nome), 'Treinadores')

    const janela = page.locator('#coachesFormContainer')
    await expect(janela).toBeVisible()
    await expect(page.locator('#coachesFormTitle')).toHaveText(`Treinadores de ${SEED.equipa.nome}`)
    await expect(page.locator('#coachesInfo')).toContainText('2/2 treinadores')
    await expect(janela.locator('.treinadores-lista li')).toHaveCount(2)
    await expect(janela.getByRole('button', { name: 'Retirar' })).toHaveCount(2)
    await expect(page.locator('#coachesCheia')).toHaveText('A equipa já tem 2 treinadores: retira um para trocar.')
    await expect(page.locator('#coachesCandidato')).toHaveCount(0)

    const medidas = await page.evaluate(() => ({
      conteudo: document.documentElement.scrollWidth,
      janela: window.innerWidth,
      caixa: document.querySelector('#coachesFormContainer .modal-content').getBoundingClientRect().right,
    }))
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.janela)
    expect(medidas.caixa).toBeLessThanOrEqual(medidas.janela)

    await janela.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await expect(janela).toBeHidden()
    expect(erros).toEqual([])
  })

  test('aviso no dashboard: o coordenador vê-o e vai para Equipas; o treinador não', { tag: '@readonly' }, async ({ page }) => {
    // E2E Outra Equipa está ativa sem treinadores (seed): o aviso aparece sempre
    const erros = vigiarConsola(page)
    seguirRede(page)
    await entrarManual(page, 'coordenador')
    const aviso = page.locator('#dashboardAviso')
    await expect(aviso).toBeVisible()
    // desde a 3.3 o texto pode incluir equipas aprovadas sem os 2 treinadores
    await expect(page.locator('#dashboardAvisoTexto')).toHaveText(/^⚠️ \d+ equipas? .*precisa(m)? de treinador/)
    await expect(page.locator('#dashboardAvisoTexto')).toContainText(/ativa/)
    await aviso.getByRole('button', { name: 'Ver equipas' }).click()
    await expect(page.locator('#teamsManagementScreen')).toBeVisible()
    await expect(page.locator('#equipasAvisoTreinadores')).toContainText(SEED.outraEquipa.nome)

    // Sair e entrar como treinador no mesmo separador: o aviso não fica
    // (sair só depois de o dashboard acabar de carregar, senão os pedidos em
    // curso seguem sem sessão e dão 401; numa SPA o 'networkidle' não espera
    // por eles, por isso usa-se esperarRede)
    await page.getByRole('button', { name: '← Voltar' }).first().click()
    await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
    await esperarRede(page)
    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(page.locator('#loginScreen')).toBeVisible()
    await entrarManual(page, 'treinador', { navegar: false })
    await esperarRede(page)
    await expect(page.locator('#dashboardAviso')).toBeHidden()
    expect(erros).toEqual([])
  })

  test('atribuir 2 treinadores: ativa; 3.º recusado; tirar 1: continua ativa e aparece o aviso', async ({ page }) => {
    const erros = vigiarConsola(page)
    const dialogos = []
    page.on('dialog', (d) => {
      dialogos.push(d.message())
      d.accept()
    })

    await entrar(page, 'coordenador')
    expect(await apagarEquipasTeste(page, 'E2E Treinadores ')).toBeNull()

    const nome = `E2E Treinadores ${Date.now()}`
    try {
      // Equipa aprovada na época atual, sem treinadores
      const criada = await page.evaluate(async (nome) => {
        const { error } = await supabaseClient.from('teams').insert({ nome, escalao: 'minis', estado: 'aprovada' })
        return error?.message ?? null
      }, nome)
      expect(criada).toBeNull()

      await abrirEquipas(page)
      const c = cartao(page, nome)
      await expect(estado(c)).toHaveText('Aprovada')
      await clicarAcao(c, 'Treinadores')
      const janela = page.locator('#coachesFormContainer')
      await expect(janela).toBeVisible()
      await expect(janela).toContainText('Ainda sem treinadores.')

      // A opção de uma conta pelo username ("Nome (username) · N equipas")
      const escolher = async (username) => {
        const valor = await page.locator('#coachesCandidato option', { hasText: `(${username})` }).getAttribute('value')
        await page.locator('#coachesCandidato').selectOption(valor)
        await page.locator('#coachesAddBtn').click()
      }

      // 1.º treinador: continua aprovada
      await escolher('e2e_treinador')
      await expect(page.locator('#coachesFormAviso')).toHaveText(/passou a treinar .+\.$/)
      await expect(page.locator('#coachesFormAviso')).not.toContainText('ativa')
      await expect(janela.locator('.treinadores-lista li')).toHaveCount(1)
      await expect(estado(c)).toHaveText('Aprovada')
      await expect(c.locator('.equipa-falta')).toHaveText('⚠️ Falta 1 treinador')

      // 2.º treinador: passa a ativa e deixa de haver "Adicionar"
      await escolher('e2e_coordenador')
      await expect(page.locator('#coachesFormAviso')).toContainText('A equipa passou a ativa.')
      await expect(janela.locator('.treinadores-lista li')).toHaveCount(2)
      await expect(page.locator('#coachesCheia')).toBeVisible()
      await expect(page.locator('#coachesCandidato')).toHaveCount(0)
      await expect(estado(c)).toHaveText('Ativa')
      await expect(c.locator('.equipa-falta')).toHaveCount(0)
      await expect(page.locator('#equipasAvisoTreinadores')).not.toContainText(nome)

      // 3.º treinador pelo cliente (sem a interface): o trigger recusa
      const terceiro = await page.evaluate(async (nome) => {
        const { data: t } = await supabaseClient.from('teams').select('id').eq('nome', nome).single()
        const { data: u } = await supabaseClient.from('users').select('id').eq('email', 'e2e_treinador2@lvc.local').single()
        if (!u) return 'falta o perfil e2e_treinador2 (correr o seed)'
        const { error } = await supabaseClient.from('team_coaches').insert({ team_id: t.id, user_id: u.id })
        return error?.message ?? 'aceite'
      }, nome)
      expect(terceiro).toContain('2 treinadores')

      // Tirar 1: a confirmação avisa; continua ativa, com a marca e no aviso
      await janela.locator('.treinadores-lista li').first().getByRole('button', { name: 'Retirar' }).click()
      await expect(page.locator('#coachesFormAviso')).toHaveText(/deixou de treinar/)
      expect(dialogos.at(-1)).toContain('A equipa continua ativa, mas fica só com 1 treinador')
      await expect(janela.locator('.treinadores-lista li')).toHaveCount(1)
      await expect(estado(c)).toHaveText('Ativa')
      await expect(c.locator('.equipa-falta')).toHaveText('⚠️ Falta 1 treinador')
      await expect(page.locator('#equipasAvisoTreinadores')).toContainText(`${nome} (1)`)

      // Repor com o e2e_treinador2: sai do aviso
      await escolher('e2e_treinador2')
      await expect(page.locator('#coachesFormAviso')).toHaveText(/passou a treinar/)
      await expect(c.locator('.equipa-falta')).toHaveCount(0)
      await expect(page.locator('#equipasAvisoTreinadores')).not.toContainText(nome)

      await janela.getByRole('button', { name: 'Fechar', exact: true }).last().click()
      await expect(janela).toBeHidden()

      // O 3.º treinador recusado dá um 400 do PostgREST, que o Chromium regista
      // na consola como erro de rede; é o único esperado.
      const naoEsperados = erros.filter(e => !/status of 400/.test(e))
      expect(erros.length - naoEsperados.length).toBe(1)
      expect(naoEsperados).toEqual([])
    } finally {
      expect(await apagarEquipasTeste(page, 'E2E Treinadores ')).toBeNull()
    }
  })
})
