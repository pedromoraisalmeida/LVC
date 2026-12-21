// Propostas de equipa (tarefa 3.3): o treinador propõe no dashboard; o
// coordenador vê o aviso, aprova escolhendo o 2.º treinador (ou "Escolher
// depois") ou recusa com motivo, que o treinador vê em "As minhas propostas".
// As regras (pendente, só o coordenador aprova, recusa = arquivada com motivo)
// são do trigger teams_validar e estão em supabase/tests/rls_equipas.sql
// (testes 5, 6, 9 e 20 a 23).
//
// Precisa da migração 20261209100000_recusa_propostas no LVC-dev.
// Os testes que escrevem criam equipas "E2E Proposta <hora>" na época atual
// (como e2e_treinador) e apagam-nas no início e no fim, com a sessão do
// coordenador. O 2.º treinador é o perfil e2e_treinador2 do seed.
import { expect, test } from '@playwright/test'
import { acoesDaLinha, clicarAcao, entrar, esperarRede, linhaDaLista, seguirRede, vigiarConsola } from './helpers.mjs'

const PREFIXO = 'E2E Proposta '

/** Apaga, com a sessão do coordenador, as propostas de teste que existam. */
async function apagarPropostasTeste(page) {
  return page.evaluate(async (prefixo) => {
    const { error } = await supabaseClient.from('teams').delete().like('nome', `${prefixo}%`)
    return error?.message ?? null
  }, PREFIXO)
}

/**
 * Sai (depois de o dashboard acabar de carregar, incluindo o aviso do
 * coordenador) e entra com outro papel. Precisa de seguirRede(page) no início
 * do teste.
 */
async function trocarPara(page, papel) {
  await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
  await esperarRede(page)
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page.locator('#loginScreen')).toBeVisible()
  await entrar(page, papel, { navegar: false })
  await esperarRede(page)
}

/** Volta ao dashboard a partir de outro ecrã. */
async function voltarAoDashboard(page) {
  await page.getByRole('button', { name: '← Voltar' }).first().click()
  await expect(page.locator('#dashboardScreen')).toBeVisible()
  await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

/** Propõe uma equipa pelo formulário do dashboard (época por omissão: a atual). */
async function propor(page, nome, descricao = '') {
  await page.locator('#proporEquipaBtn').click()
  await expect(page.locator('#teamFormContainer')).toBeVisible()
  await expect(page.locator('#teamFormTitle')).toHaveText('Propor equipa')
  await page.locator('#teamFormNome').fill(nome)
  await page.locator('#teamFormEscalao').selectOption({ label: 'Minis' })
  if (descricao) await page.locator('#teamFormDescricao').fill(descricao)
  await page.locator('#teamFormGuardar').click()
  await expect(page.locator('#teamFormContainer')).toBeHidden()
  await expect(page.locator('#dashboardMensagem')).toContainText('fica pendente')
}

// Linhas das listas compactas (src/ui/lista.js)
const cartaoDashboard = (page, nome) => linhaDaLista(page, '#teamsContainer', nome)
const cartaoEquipas = (page, nome) => linhaDaLista(page, '#equipasListContainer', nome)
const estado = (linha) => linha.locator('.etiqueta')

test.describe('Propostas de equipa', () => {
  test('o treinador tem "Propor equipa" (só épocas atual e futuras); o coordenador não', { tag: '@readonly' }, async ({ page }) => {
    seguirRede(page)
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    const botao = page.locator('#proporEquipaBtn')
    await expect(botao).toBeVisible()
    await botao.click()

    const janela = page.locator('#teamFormContainer')
    await expect(janela).toBeVisible()
    await expect(page.locator('#teamFormTitle')).toHaveText('Propor equipa')
    await expect(page.locator('#teamFormGuardar')).toHaveText('Propor')
    await expect(page.locator('#teamFormNota')).toContainText('pendente')

    // Épocas: na lista (se houver mais de uma) ou no texto, nunca uma que já acabou
    const nomesEpocas = await page.evaluate(async () => {
      const select = document.getElementById('teamFormEpocaSelect')
      const grupoVisivel = getComputedStyle(document.getElementById('teamFormEpocaGrupo')).display !== 'none'
      const nomes = grupoVisivel
        ? [...select.options].map(o => o.textContent.replace(' (atual)', ''))
        : [document.getElementById('teamFormEpoca').textContent.replace('Época ', '')]
      const { data } = await supabaseClient.from('epocas').select('nome, data_fim')
      const hoje = new Date().toLocaleDateString('sv-SE')
      return { nomes, passadas: data.filter(e => e.data_fim < hoje).map(e => e.nome) }
    })
    expect(nomesEpocas.nomes.length).toBeGreaterThan(0)
    for (const passada of nomesEpocas.passadas) expect(nomesEpocas.nomes).not.toContain(passada)

    const medidas = await page.evaluate(() => ({
      conteudo: document.documentElement.scrollWidth,
      janela: window.innerWidth,
      caixa: document.querySelector('#teamFormContainer .modal-content').getBoundingClientRect().right,
    }))
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.janela)
    expect(medidas.caixa).toBeLessThanOrEqual(medidas.janela)

    await janela.getByRole('button', { name: 'Cancelar' }).click()
    await expect(janela).toBeHidden()

    await trocarPara(page, 'coordenador')
    await expect(page.locator('#proporEquipaBtn')).toBeHidden()
    expect(erros).toEqual([])
  })

  test('propor e editar (treinador); aviso, aprovar com o 2.º treinador -> ativa (coordenador)', async ({ page }) => {
    seguirRede(page)
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    expect(await apagarPropostasTeste(page)).toBeNull()

    const nome = `${PREFIXO}${Date.now()}`
    try {
      // Treinador: propõe e edita a proposta
      await trocarPara(page, 'treinador')
      await propor(page, nome, 'Proposta dos testes de fumo.')
      let c = cartaoDashboard(page, nome)
      await expect(estado(c)).toHaveText('Pendente')
      // Desde a 3.4 a proposta tem "Editar" e "Atletas" (A6), no menu "⋯"
      // (o "Editar" tem o aria-label "Editar proposta <nome>")
      expect(await acoesDaLinha(c)).toEqual(['Editar', 'Atletas'])
      await clicarAcao(c, `Editar proposta ${nome}`)
      await expect(page.locator('#teamFormTitle')).toHaveText('Editar proposta')
      await expect(page.locator('#teamFormNome')).toHaveValue(nome)
      await page.locator('#teamFormDescricao').fill('Descrição editada.')
      await page.locator('#teamFormGuardar').click()
      await expect(page.locator('#teamFormContainer')).toBeHidden()
      await expect(page.locator('#dashboardMensagem')).toHaveText(`Proposta ${nome} guardada.`)

      // Coordenador: aviso no dashboard -> "Ver propostas"
      await trocarPara(page, 'coordenador')
      await expect(page.locator('#dashboardAviso')).toBeVisible()
      await expect(page.locator('#dashboardAvisoPropostasTexto'))
        .toHaveText(/^📝 \d+ propostas? de equipa por aprovar\.$/)
      await page.locator('#dashboardAvisoPropostas').getByRole('button', { name: 'Ver propostas' }).click()
      await expect(page.locator('#teamsManagementScreen')).toBeVisible()
      await expect(page.locator('#equipasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
      await expect(page.locator('#equipasAvisoPropostas')).toContainText(nome)

      c = cartaoEquipas(page, nome)
      await expect(estado(c)).toHaveText('Pendente')
      await expect(c.locator('.equipa-proposta')).toHaveText(/^Proposta por .+ a \d{2}\/\d{2}\/\d{4}$/)
      expect(await acoesDaLinha(c)).toEqual(['Aprovar', 'Recusar', 'Editar', 'Treinadores', 'Atletas'])
      // as pendentes aparecem antes das outras
      const primeiroEstado = await page.locator('#equipasListContainer .item-lista .etiqueta').first().textContent()
      expect(primeiroEstado).toBe('Pendente')

      // Aprovar: a janela mostra a descrição (que não está na lista); sem
      // escolha dá erro; com o e2e_treinador2 fica ativa
      await clicarAcao(c, 'Aprovar')
      await expect(page.locator('#approveDescricao')).toHaveText('Descrição editada.')
      const janela = page.locator('#approveFormContainer')
      await expect(janela).toBeVisible()
      await expect(page.locator('#approveFormTitle')).toHaveText(`Aprovar ${nome}`)
      await expect(page.locator('#approveTreinador')).toBeVisible()
      await page.locator('#approveFormBtn').click()
      await expect(page.locator('#approveFormErro')).toContainText('Escolhe o 2.º treinador')
      const valor = await page.locator('#approveTreinador option', { hasText: '(e2e_treinador2)' }).getAttribute('value')
      await page.locator('#approveTreinador').selectOption(valor)
      await page.locator('#approveFormBtn').click()
      await expect(janela).toBeHidden()
      await expect(page.locator('#equipasListContainer .gestao-aviso')).toHaveText(`Proposta ${nome} aprovada: a equipa está ativa.`)
      await expect(estado(c)).toHaveText('Ativa')
      await expect(c.locator('.equipa-treinadores')).toHaveText(/^.+, .+$/)
      await expect(c.locator('.equipa-falta')).toHaveCount(0)
      await expect(page.locator('#equipasAvisoPropostas', { hasText: nome })).toHaveCount(0)

      expect(erros).toEqual([])
    } finally {
      expect(await apagarPropostasTeste(page)).toBeNull()
    }
  })

  test('aprovar com "Escolher depois" (aprovada, no aviso); recusar com motivo, que o treinador vê', async ({ page }) => {
    seguirRede(page)
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    expect(await apagarPropostasTeste(page)).toBeNull()

    const agora = Date.now()
    const nomeAprovar = `${PREFIXO}${agora} A`
    const nomeRecusar = `${PREFIXO}${agora} R`
    const motivo = 'Já há uma equipa de minis nesta época.'
    try {
      await trocarPara(page, 'treinador')
      await propor(page, nomeAprovar)
      await propor(page, nomeRecusar)

      await trocarPara(page, 'coordenador')
      await page.locator('#teamsMgmtBtn').click()
      await expect(page.locator('#teamsManagementScreen')).toBeVisible()
      await expect(page.locator('#equipasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)

      // "Escolher depois": aprovada só com o proponente, com a marca e no aviso
      let c = cartaoEquipas(page, nomeAprovar)
      await clicarAcao(c, 'Aprovar')
      await expect(page.locator('#approveFormContainer')).toBeVisible()
      await page.locator('#approveTreinador').selectOption('depois')
      await page.locator('#approveFormBtn').click()
      await expect(page.locator('#approveFormContainer')).toBeHidden()
      await expect(page.locator('#equipasListContainer .gestao-aviso'))
        .toHaveText(`Proposta ${nomeAprovar} aprovada: falta 1 treinador para ficar ativa.`)
      await expect(estado(c)).toHaveText('Aprovada')
      await expect(c.locator('.equipa-falta')).toHaveText('⚠️ Falta 1 treinador')
      await expect(page.locator('#equipasAvisoAprovadas')).toContainText(`${nomeAprovar} (1)`)

      // Recusar: sem motivo dá erro; com motivo fica arquivada e sai da lista
      c = cartaoEquipas(page, nomeRecusar)
      await clicarAcao(c, 'Recusar')
      const janela = page.locator('#rejectFormContainer')
      await expect(janela).toBeVisible()
      await expect(page.locator('#rejectFormNota')).toContainText('vê o motivo')
      await page.locator('#rejectMotivo').fill('   ')
      await page.locator('#rejectFormBtn').click()
      await expect(page.locator('#rejectFormErro')).toContainText('Indica o motivo')
      await page.locator('#rejectMotivo').fill(motivo)
      await page.locator('#rejectFormBtn').click()
      await expect(janela).toBeHidden()
      await expect(page.locator('#equipasListContainer .gestao-aviso')).toHaveText(`Proposta ${nomeRecusar} recusada.`)
      await expect(c).toHaveCount(0)
      await page.locator('#equipasMostrarArquivadas').check()
      await expect(estado(c)).toHaveText('Arquivada')
      await page.locator('#equipasMostrarArquivadas').uncheck()

      // Dashboard do coordenador: o aviso inclui a equipa aprovada sem os 2 treinadores
      await voltarAoDashboard(page)
      await expect(page.locator('#dashboardAvisoTexto')).toContainText('aprovada')

      // Treinador: a recusada aparece com o motivo e sai dos cartões
      await trocarPara(page, 'treinador')
      await expect(cartaoDashboard(page, nomeRecusar)).toHaveCount(0)
      await expect(estado(cartaoDashboard(page, nomeAprovar))).toHaveText('Aprovada')
      const recusada = linhaDaLista(page, '#minhasPropostas', nomeRecusar)
      await expect(estado(recusada)).toHaveText('Recusada')
      await expect(recusada.locator('.proposta-recusa')).toHaveText(new RegExp(`^Recusada a \\d{2}/\\d{2}/\\d{4}: ${motivo}$`))
      expect(await acoesDaLinha(recusada)).toEqual([])

      await trocarPara(page, 'coordenador')
      expect(erros).toEqual([])
    } finally {
      expect(await apagarPropostasTeste(page)).toBeNull()
    }
  })
})
