// Gestão de atletas e inscrições pela interface (tarefa 3.4): ecrã "Atletas"
// de uma equipa, formulário de criar/editar, remover = saída, anular saída,
// apagar (só o coordenador e só sem presenças), contactos do EE só para quem
// os pode ver e rótulos das posições pelo escalão.
// As regras estão no RLS e nos triggers (supabase/tests/rls_atletas.sql e
// supabase/tests/rls_atletas_gestao.sql).
//
// Precisa da migração 20261221100000_gestao_atletas no LVC-dev (os testes que
// criam atletas usam a função criar_atleta_inscrita).
// Os testes que escrevem criam atletas "E2E Tmp Atleta <hora>" e equipas
// "E2E Tmp Equipa Atletas <hora>", que o coordenador apaga no início e no fim.
// Não mexem nas atletas do seed (o teste do "Apagar" é recusado de propósito).
import { expect, test } from '@playwright/test'
import { SEED, acoesDaLinha, clicarAcao, entrar, linhaDaLista, vigiarConsola } from './helpers.mjs'

const PREFIXO_ATLETA = 'E2E Tmp Atleta '
const PREFIXO_EQUIPA = 'E2E Tmp Equipa Atletas '

/** Data local (AAAA-MM-DD) a n dias de hoje. */
function dia(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

/** Apaga, com a sessão do coordenador, as atletas e equipas de teste. */
async function limpar(coord) {
  return coord.evaluate(async ({ prefixoAtleta, prefixoEquipa }) => {
    const c = window.supabaseClient
    const a = await c.from('athletes').delete().like('nome', `${prefixoAtleta}%`)
    if (a.error) return `atletas: ${a.error.message}`
    const e = await c.from('teams').delete().like('nome', `${prefixoEquipa}%`)
    return e.error ? `equipas: ${e.error.message}` : null
  }, { prefixoAtleta: PREFIXO_ATLETA, prefixoEquipa: PREFIXO_EQUIPA })
}

/**
 * Salta o teste se o LVC-dev ainda não tiver a migração da 3.4. Sem ela, o
 * DELETE direto de uma atleta com presenças apagava-a mesmo (cascade).
 * Chama a função sem nome: com a migração dá o erro 23502 da própria função.
 */
async function exigirMigracao(page) {
  const codigo = await page.evaluate(async () => {
    const { error } = await window.supabaseClient.rpc('criar_atleta_inscrita', { p_nome: null, p_team_id: null })
    return error?.code ?? 'sem erro'
  })
  test.skip(codigo !== '23502', `Falta a migração 20261221100000_gestao_atletas no LVC-dev (rpc deu ${codigo})`)
}

/** Abre o ecrã Atletas de uma equipa a partir do dashboard. */
async function abrirAtletas(page, nomeEquipa) {
  await clicarAcao(linhaDaLista(page, '#teamsContainer', nomeEquipa), `Atletas de ${nomeEquipa}`)
  await expect(page.locator('#athletesScreen')).toBeVisible()
  await expect(page.locator('#atletasEquipaNome')).toHaveText(nomeEquipa)
  await expect(page.locator('#atletasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

const linhaAtleta = (page, nome) => linhaDaLista(page, '#atletasListContainer', nome)
// Partes da 2.ª linha. Usar com expect.poll: a lista volta a ser desenhada
// depois de gravar, de forma assíncrona.
const metaDe = async (linha) => (await linha.locator('.item-meta-parte').allTextContents()).map(t => t.trim())

/** Preenche o formulário de atleta (que já tem de estar aberto). */
async function preencher(page, { nome, numero, ano, posicoes = [], entrada, ee }) {
  if (nome !== undefined) await page.locator('#athleteNome').fill(nome)
  if (numero !== undefined) await page.locator('#athleteNumero').fill(String(numero))
  if (ano !== undefined) await page.locator('#athleteAno').fill(String(ano))
  for (const rotulo of posicoes) {
    await page.locator('#athletePosicoes .posicao-opcao', { hasText: new RegExp(`^\\s*${rotulo.replace('/', '\\/')}\\s*$`) }).click()
  }
  if (entrada) await page.locator('#athleteEntrada').fill(entrada)
  if (ee) {
    const detalhes = page.locator('#athleteContacto')
    if (!(await detalhes.evaluate(d => d.open))) await detalhes.locator('summary').click()
    await page.locator('#athleteEeNome').fill(ee.nome ?? '')
    await page.locator('#athleteEeTelefone').fill(ee.telefone ?? '')
    await page.locator('#athleteEeEmail').fill(ee.email ?? '')
  }
}

/** Abre a edição de uma atleta (tocar no nome) e espera pelo contacto do EE. */
async function abrirEdicao(page, nome) {
  await linhaAtleta(page, nome).locator('.item-abrir').click()
  await expect(page.locator('#athleteFormContainer')).toBeVisible()
  await expect(page.locator('#athleteFormTitle')).toHaveText('Editar atleta')
  await expect(page.locator('#athleteNome')).toHaveValue(nome)
  await expect(page.locator('#athleteFormGuardar')).toBeEnabled()
}

test.describe('Gestão de atletas', () => {
  test('treinador: lista da equipa, rótulos neutros, ações e contactos do EE só de quem está inscrita', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirAtletas(page, SEED.equipa.nome)

    // E2E Teste é Juvenis: rótulos neutros
    const um = linhaAtleta(page, SEED.atletaUm.nome)
    await expect.poll(() => metaDe(um)).toEqual(['#1', 'Distribuidor/a', ''])
    await expect.poll(() => metaDe(linhaAtleta(page, 'Atleta Teste Dois'))).toEqual(['#2', 'Oposto/a', ''])
    expect(await acoesDaLinha(um)).toEqual(['Remover'])

    // A que saiu só aparece com "Mostrar as que saíram"
    await expect(linhaAtleta(page, SEED.atletaSaida.nome)).toHaveCount(0)
    await expect(page.locator('#atletasListContainer')).toContainText('1 atleta que saiu escondida.')
    await page.locator('#atletasMostrarSaidas').check()
    const saida = linhaAtleta(page, SEED.atletaSaida.nome)
    await expect(saida.locator('.etiqueta')).toHaveText(/^Saiu a \d{2}\/\d{2}\/\d{4}$/)
    expect(await acoesDaLinha(saida)).toEqual(['Anular saída'])

    // Atleta em vigor: o contacto do EE aparece (secção aberta, por ter dados)
    await abrirEdicao(page, SEED.atletaUm.nome)
    await expect(page.locator('#athleteEeNome')).toBeVisible()
    await expect(page.locator('#athleteEeNome')).toHaveValue('EE Teste Um')
    await expect(page.locator('#athleteEeEmail')).toHaveValue('ee.um@example.invalid')
    await page.locator('#athleteFormContainer').getByRole('button', { name: 'Cancelar' }).click()

    // Atleta que saiu: sem campos do EE, com a nota, e sem erros
    await abrirEdicao(page, SEED.atletaSaida.nome)
    await expect(page.locator('#athleteContactoCampos')).toBeHidden()
    await expect(page.locator('#athleteContactoNota')).toBeVisible()
    await expect(page.locator('#athleteContactoNota')).toContainText('só estão disponíveis')
    await expect(page.locator('#athleteFormContainer')).not.toContainText('null')
    // Nome e ano só de leitura (mesma regra), com a nota; a inscrição edita-se
    await expect(page.locator('#athleteNome')).toBeDisabled()
    await expect(page.locator('#athleteAno')).toBeDisabled()
    await expect(page.locator('#athletePessoaNota')).toContainText('Podes corrigir a inscrição')
    await expect(page.locator('#athleteNumero')).toBeEnabled()
    await page.locator('#athleteFormContainer').getByRole('button', { name: 'Cancelar' }).click()

    // Voltar regressa ao dashboard
    await page.getByRole('button', { name: '← Voltar' }).first().click()
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    expect(erros).toEqual([])
  })

  test('treinador: adiciona (com EE e "adicionar outra"), número repetido, edita, remove e anula a saída', async ({ page, browser }) => {
    const coord = await browser.newPage()
    await entrar(coord, 'coordenador')
    await exigirMigracao(coord)
    expect(await limpar(coord)).toBeNull()
    const erros = vigiarConsola(page)
    const hora = Date.now()
    const nome1 = `${PREFIXO_ATLETA}${hora} A`
    const nome2 = `${PREFIXO_ATLETA}${hora} B`

    try {
      await entrar(page, 'treinador')
      await abrirAtletas(page, SEED.equipa.nome)

      // Nova atleta, com entrada há 10 dias (para a saída de ontem a tirar de vigor)
      await page.locator('#novaAtletaBtn').click()
      await expect(page.locator('#athleteFormTitle')).toHaveText('Nova atleta')
      await expect(page.locator('#athleteEntrada')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
      // Botões das posições, pela ordem da lista (Universal depois do Líbero)
      await expect(page.locator('#athletePosicoes .posicao-opcao')).toHaveText(
        ['Distribuidor/a', 'Oposto/a', 'Central', 'Zona 4', 'Líbero', 'Universal'])
      await preencher(page, {
        nome: nome1, numero: 98, ano: 2011, posicoes: ['Distribuidor/a', 'Zona 4'], entrada: dia(-10),
        ee: { nome: 'EE Tmp', telefone: '912 345 678', email: 'ee.tmp@example.invalid' },
      })
      await page.locator('#athleteFormGuardarOutra').click()

      // "Guardar e adicionar outra": formulário limpo e aberto
      await expect(page.locator('#atletasMensagem')).toContainText(`${nome1} adicionada.`)
      await expect(page.locator('#athleteFormContainer')).toBeVisible()
      await expect(page.locator('#athleteNome')).toHaveValue('')
      await expect(page.locator('#athleteNumero')).toHaveValue('')
      await expect(page.locator('#athletePosicoes input:checked')).toHaveCount(0)
      await expect.poll(() => metaDe(linhaAtleta(page, nome1))).toEqual(['#98', 'Distribuidor/a, Zona 4', '2011'])

      // Número repetido: mensagem traduzida, nada criado
      await preencher(page, { nome: nome2, numero: 98 })
      await page.locator('#athleteFormGuardar').click()
      await expect(page.locator('#athleteFormErro')).toHaveText('❌ O número 98 já está atribuído a outra atleta desta equipa.')
      await expect(linhaAtleta(page, nome2)).toHaveCount(0)
      await preencher(page, { numero: 97 })
      await page.locator('#athleteFormGuardar').click()
      await expect(page.locator('#athleteFormContainer')).toBeHidden()
      await expect.poll(() => metaDe(linhaAtleta(page, nome2))).toEqual(['#97', '', ''])

      // Editar: número e posições; o contacto do EE vem preenchido
      await abrirEdicao(page, nome1)
      await expect(page.locator('#athleteEeTelefone')).toHaveValue('912 345 678')
      await preencher(page, { numero: 96, posicoes: ['Zona 4', 'Líbero'] })
      await page.locator('#athleteFormGuardar').click()
      await expect(page.locator('#athleteFormContainer')).toBeHidden()
      await expect(page.locator('#atletasMensagem')).toContainText(`${nome1} atualizada.`)
      await expect.poll(() => metaDe(linhaAtleta(page, nome1))).toEqual(['#96', 'Distribuidor/a, Líbero', '2011'])

      // Remover = saída (ontem): sai da lista e o contacto deixa de estar visível
      await clicarAcao(linhaAtleta(page, nome1), `Remover ${nome1}`)
      await expect(page.locator('#removeAthleteFormContainer')).toBeVisible()
      // Nunca mexer nas atletas do seed: confirma que é a atleta temporária
      await expect(page.locator('#removeAthleteTitle')).toHaveText(`Remover ${nome1}`)
      await expect(page.locator('#removeAthleteSaida')).toHaveValue(dia(0))
      await page.locator('#removeAthleteSaida').fill(dia(-1))
      await page.locator('#removeAthleteBtn').click()
      await expect(page.locator('#removeAthleteFormContainer')).toBeHidden()
      await expect(page.locator('#atletasMensagem')).toContainText(`${nome1} removida`)
      await expect(linhaAtleta(page, nome1)).toHaveCount(0)

      await page.locator('#atletasMostrarSaidas').check()
      await expect(linhaAtleta(page, nome1).locator('.etiqueta')).toHaveText(/^Saiu a /)
      await abrirEdicao(page, nome1)
      await expect(page.locator('#athleteContactoCampos')).toBeHidden()
      await expect(page.locator('#athleteContactoNota')).toContainText('só estão disponíveis')
      await page.locator('#athleteFormContainer').getByRole('button', { name: 'Cancelar' }).click()

      // Anular a saída: volta a contar. A confirmação só é aceite se for a da
      // atleta temporária (a "Atleta Teste Saída" do seed fica na linha ao
      // lado, com o mesmo botão; um clique na linha errada não a pode alterar).
      let confirmacao = ''
      page.once('dialog', d => {
        confirmacao = d.message()
        return d.message().includes(nome1) ? d.accept() : d.dismiss()
      })
      await clicarAcao(linhaAtleta(page, nome1), `Anular a saída de ${nome1}`)
      await expect.poll(() => confirmacao).toContain(nome1)
      await expect(page.locator('#atletasMensagem')).toContainText(`Saída de ${nome1} anulada.`)
      await page.locator('#atletasMostrarSaidas').uncheck()
      await expect(linhaAtleta(page, nome1)).toHaveCount(1)
      await expect(linhaAtleta(page, nome1).locator('.etiqueta')).toHaveCount(0)

      // O treinador não tem "Apagar"
      expect(await acoesDaLinha(linhaAtleta(page, nome1))).toEqual(['Remover'])
      // Só os erros do número repetido, provocado de propósito acima (o
      // browser regista o 409 e a app o erro original)
      const esperado = /status of 409|athlete_teams_numero_key/
      expect(erros.filter(e => !esperado.test(e))).toEqual([])
    } finally {
      expect(await limpar(coord)).toBeNull()
      await coord.close()
    }
  })

  test('coordenador: abre pelo ecrã Equipas, vê os contactos, não apaga atletas com presenças e apaga as criadas por engano', async ({ page, browser }) => {
    const coord = await browser.newPage()
    await entrar(coord, 'coordenador')
    await exigirMigracao(coord)
    expect(await limpar(coord)).toBeNull()
    const nome = `${PREFIXO_ATLETA}${Date.now()} Engano`

    try {
      await entrar(page, 'coordenador')
      await page.locator('#teamsMgmtBtn').click()
      await expect(page.locator('#teamsManagementScreen')).toBeVisible()
      await clicarAcao(linhaDaLista(page, '#equipasListContainer', SEED.equipa.nome), 'Atletas')
      await expect(page.locator('#athletesScreen')).toBeVisible()
      await expect(page.locator('#atletasEquipaNome')).toHaveText(SEED.equipa.nome)
      await expect(page.locator('#atletasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)

      // O coordenador vê o contacto mesmo de quem já saiu
      await page.locator('#atletasMostrarSaidas').check()
      await abrirEdicao(page, SEED.atletaSaida.nome)
      await expect(page.locator('#athleteEeNome')).toHaveValue('EE Teste Saída')
      await expect(page.locator('#athleteEeEmail')).toHaveValue('') // null na BD
      await page.locator('#athleteFormContainer').getByRole('button', { name: 'Cancelar' }).click()

      // Atleta com presenças: "Apagar" explica e sugere "Remover" (recusa-se a sugestão)
      const um = linhaAtleta(page, SEED.atletaUm.nome)
      expect(await acoesDaLinha(um)).toEqual(['Remover', 'Apagar'])
      let mensagem = ''
      page.once('dialog', d => { mensagem = d.message(); d.dismiss() })
      await clicarAcao(um, `Apagar ${SEED.atletaUm.nome}`)
      await expect.poll(() => mensagem).toContain('presenças registadas')
      expect(mensagem).toContain('«Remover»')
      await expect(page.locator('#removeAthleteFormContainer')).toBeHidden()
      await expect(um).toHaveCount(1)

      // A base de dados também recusa (trigger), com a mensagem traduzida
      const r = await page.evaluate(async (id) => {
        const { data, error } = await window.supabaseClient.from('athletes').delete().eq('id', id).select('id')
        return { code: error?.code ?? null, message: error?.message ?? null, apagadas: data?.length ?? 0 }
      }, SEED.atletaUm.id)
      expect(r.code).toBe('23001')
      expect(r.message).toContain('tem presenças registadas')
      expect(r.apagadas).toBe(0)

      // Atleta criada por engano: apaga-se
      await page.locator('#novaAtletaBtn').click()
      await preencher(page, { nome })
      await page.locator('#athleteFormGuardar').click()
      await expect(page.locator('#athleteFormContainer')).toBeHidden()
      const engano = linhaAtleta(page, nome)
      await expect(engano).toHaveCount(1)
      // Só aceita a confirmação da atleta criada pelo teste
      page.once('dialog', d => (d.message().includes(nome) ? d.accept() : d.dismiss()))
      await clicarAcao(engano, `Apagar ${nome}`)
      await expect(page.locator('#atletasMensagem')).toContainText(`${nome} apagada.`)
      await expect(engano).toHaveCount(0)

      // Voltar regressa ao ecrã Equipas
      await page.getByRole('button', { name: '← Voltar' }).first().click()
      await expect(page.locator('#teamsManagementScreen')).toBeVisible()
    } finally {
      expect(await limpar(coord)).toBeNull()
      await coord.close()
    }
  })

  test('equipa pendente de Seniores F (A6): o treinador inscreve atletas e as posições aparecem no feminino', async ({ page, browser }) => {
    const coord = await browser.newPage()
    await entrar(coord, 'coordenador')
    await exigirMigracao(coord)
    expect(await limpar(coord)).toBeNull()
    const hora = Date.now()
    const equipa = `${PREFIXO_EQUIPA}${hora}`
    const nome = `${PREFIXO_ATLETA}${hora} F`

    try {
      await entrar(page, 'treinador')
      // Proposta pela API (o formulário é testado em propostas.spec.mjs)
      const erro = await page.evaluate(async (nomeEquipa) => {
        const c = window.supabaseClient
        const { data: epoca } = await c.from('epocas').select('id').eq('atual', true).single()
        const { error } = await c.from('teams').insert({ epoca_id: epoca.id, nome: nomeEquipa, escalao: 'seniores_f' })
        return error?.message ?? null
      }, equipa)
      expect(erro).toBeNull()
      await page.reload()
      await expect(page.locator('#dashboardScreen')).toBeVisible()
      await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)

      await abrirAtletas(page, equipa)
      await expect(page.locator('#atletasEquipaInfo')).toContainText('Seniores F')
      await expect(page.locator('#atletasEquipaInfo')).toContainText('Pendente')
      await expect(page.locator('#atletasListContainer')).toContainText('Ainda não há atletas inscritas')

      await page.locator('#novaAtletaBtn').click()
      await expect(page.locator('#athletePosicoes')).toContainText('Distribuidora')
      await expect(page.locator('#athletePosicoes')).toContainText('Oposta')
      await preencher(page, { nome, numero: 5, posicoes: ['Distribuidora', 'Oposta'] })
      await page.locator('#athleteFormGuardar').click()
      await expect(page.locator('#athleteFormContainer')).toBeHidden()
      await expect.poll(() => metaDe(linhaAtleta(page, nome))).toEqual(['#5', 'Distribuidora, Oposta', ''])
    } finally {
      expect(await limpar(coord)).toBeNull()
      await coord.close()
    }
  })
})
