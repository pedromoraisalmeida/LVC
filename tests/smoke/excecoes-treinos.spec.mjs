import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, abrirEvento, entrar, linhaDaLista, linhaDoEvento, vigiarConsola } from './helpers.mjs'

// Exceções e cancelamentos de treinos de uma série (4.3).
// Precisa da migração 20261224100000_excecoes_cancelamentos e do seed (o
// último treino da série da E2E Outra Equipa está cancelado).
// O teste que escreve cria uma equipa "E2E Tmp Exceções <hora>", que o
// coordenador apaga no início e no fim.
const PREFIXO = 'E2E Tmp Exceções '

/** Apaga o que o teste criou: primeiro anula, porque as presenças de um cancelado não se apagam. */
async function limpar(page) {
  return page.evaluate(async (prefixo) => {
    const c = window.supabaseClient
    const falhas = []
    const ver = ({ error }) => { if (error) falhas.push(error.message) }
    const { data } = await c.from('teams').select('id').like('nome', `${prefixo}%`)
    for (const { id } of data ?? []) {
      ver(await c.from('events').update({ estado: 'agendado', motivo_cancelamento: null }).eq('team_id', id).eq('estado', 'cancelado'))
      const { data: eventos } = await c.from('events').select('id').eq('team_id', id)
      if (eventos?.length) ver(await c.from('attendances').delete().in('event_id', eventos.map(e => e.id)))
      ver(await c.from('training_series').delete().eq('team_id', id))
      ver(await c.from('events').delete().eq('team_id', id))
      ver(await c.from('teams').delete().eq('id', id))
    }
    return falhas
  }, PREFIXO)
}

const somarDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const riscado = (locator) => locator.evaluate(el => getComputedStyle(el).textDecorationLine)
const semScrollHorizontal = (page) => page.evaluate(() =>
  document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** Treinos da série do seed, por ordem, com a sessão da página. */
const treinosDoSeed = (page) => page.evaluate(async (serie) => {
  const { data } = await supabaseClient.from('events').select('id, estado').eq('series_id', serie).order('data')
  return data
}, SEED.serieOutraEquipa.id)

test.describe('Exceções e cancelamentos', () => {
  test('um treino cancelado fica no calendário, riscado e com o motivo', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    const cancelado = (await treinosDoSeed(page)).at(-1)
    expect(cancelado.estado).toBe('cancelado')
    await abrirEquipa(page, SEED.outraEquipa.nome)

    const linha = await linhaDoEvento(page, cancelado.id)
    await expect(linha.locator('.etiqueta')).toHaveText(['Treino', 'Cancelado'])
    await expect(linha).toContainText('Pavilhão ocupado (E2E)')
    expect(await riscado(linha.locator('.item-titulo'))).toBe('line-through')
    expect(await riscado(linha.locator('.item-meta-parte').first())).toBe('line-through')
    expect(await riscado(linha.locator('.item-meta-parte').nth(1))).toBe('none')

    await linha.locator('.item-abrir').click()
    await expect(page.locator('#eventoCancelado')).toContainText('Pavilhão ocupado (E2E)')
    await expect(page.locator('#anularCancelamentoBtn')).toBeVisible()
    await expect(page.locator('#cancelarTreinoBtn')).toHaveCount(0)
    await expect(page.locator('#alterarTreinoBtn')).toHaveCount(0)
    expect(await semScrollHorizontal(page)).toBe(true)

    await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
    await expect(page.locator('#presencasCancelado')).toBeVisible()
    await expect(page.locator('.status-btn').first()).toBeDisabled()
    await expect(page.locator('.status-btn:not([disabled])')).toHaveCount(0)
    expect(erros).toEqual([])
  })

  test('sem ações num treino solto, nem para quem não pode editar o calendário', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await abrirEvento(page, SEED.treinoFuturo)
    await expect(page.getByRole('button', { name: '📋 Ver Presenças' })).toBeVisible()
    await expect(page.locator('.evento-acoes')).toHaveCount(0)

    // A base de dados decide quem edita (can_edit_calendar): simula-se um "não"
    await entrar(page, 'coordenador')
    const alterado = (await treinosDoSeed(page))[0]
    await abrirEquipa(page, SEED.outraEquipa.nome)
    await abrirEvento(page, alterado.id)
    await expect(page.locator('.evento-acoes button')).toHaveCount(2)
    await expect(page.locator('#eventoAlterado')).toBeVisible()
    await page.route(/\/rpc\/can_edit_calendar/, (r) => r.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'false',
    }))
    await page.locator('#eventDetailsScreen .btn-back').click()
    await abrirEvento(page, alterado.id)
    await expect(page.locator('#eventoAlterado')).toBeVisible()
    await expect(page.locator('.evento-acoes')).toHaveCount(0)
  })

  test('cancelar com e sem presenças, anular e alterar só um treino', async ({ page }) => {
    test.setTimeout(90_000)
    page.setDefaultTimeout(10_000)
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    expect(await limpar(page)).toEqual([])
    const equipa = `${PREFIXO}${Date.now()}`
    try {
      // Série semanal a partir de hoje, no dia da semana de hoje: 4 treinos.
      // O 1.º (hoje) tem uma presença, para entrar no relatório.
      const { serie, treinos, natal } = await page.evaluate(async ({ nome, atleta }) => {
        const c = window.supabaseClient
        const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data }
        const epoca = ok(await c.from('epocas').select('id').eq('atual', true).single())
        const team = ok(await c.from('teams').insert({ epoca_id: epoca.id, nome, escalao: 'juvenis', estado: 'aprovada' }).select('id').single())
        const hoje = ok(await c.rpc('hoje_lisboa'))
        const fim = new Date(`${hoje}T12:00:00Z`)
        const dia = fim.getUTCDay() || 7
        fim.setUTCDate(fim.getUTCDate() + 21)
        const serie = ok(await c.from('training_series').insert({
          team_id: team.id, dias_semana: [dia], hora_inicio: '18:30', hora_fim: '20:00', local: 'Pavilhão Tmp',
          data_inicio: hoje, data_fim: fim.toISOString().slice(0, 10), saltar_pausas: false,
        }).select('id').single())
        const treinos = ok(await c.from('events').select('id, data').eq('series_id', serie.id).order('data'))
        // Só se marca presença a quem está inscrita na equipa (5.1)
        ok(await c.from('athlete_teams').insert({ athlete_id: atleta, team_id: team.id, entrada_em: hoje }))
        ok(await c.from('attendances').insert({ event_id: treinos[0].id, athlete_id: atleta, estado: 'presente' }))
        const natal = ok(await c.from('epoca_pausas').select('data_inicio').eq('epoca_id', epoca.id).eq('nome', 'Natal').single())
        return { serie: serie.id, treinos, natal: natal.data_inicio }
      }, { nome: equipa, atleta: SEED.atletaUm.id })
      expect(treinos).toHaveLength(4)

      const abrirTreino = async (id) => {
        await page.evaluate(() => window.goToDashboard())
        await expect(linhaDaLista(page, '#teamsContainer', equipa)).toBeVisible()
        await abrirEquipa(page, equipa)
        await abrirEvento(page, id)
        await expect(page.locator('.evento-acoes')).toBeVisible()
      }
      const presencasNoRelatorio = async (n) => {
        await page.evaluate(() => window.goToDashboard())
        await expect(linhaDaLista(page, '#teamsContainer', equipa)).toBeVisible()
        await page.locator('.action-btn', { hasText: 'Assiduidade' }).click()
        await page.locator('#reportTeam').selectOption({ label: equipa })
        await expect(page.locator('#kpiPresent')).toHaveText(String(n))
      }
      const mudarHoraDaSerie = (hora) => page.evaluate(async ({ id, hora }) => {
        const { error } = await supabaseClient.from('training_series').update({ hora_inicio: hora, hora_fim: null }).eq('id', id)
        return error?.message ?? null
      }, { id: serie, hora })
      const mensagem = page.locator('#eventoMensagem')

      // --- Cancelar com presenças: aviso claro, motivo obrigatório
      await presencasNoRelatorio(1)
      await abrirTreino(treinos[0].id)
      await page.locator('#cancelarTreinoBtn').click()
      await expect(page.locator('#cancelTrainingAviso')).toContainText('1 presença marcada. Não é apagada, mas deixa de contar')
      await expect(page.locator('#cancelTrainingBtn')).toHaveText('Cancelar treino com 1 presença')
      expect(await semScrollHorizontal(page)).toBe(true)
      await page.locator('#cancelTrainingBtn').click()
      await expect(page.locator('#cancelTrainingErro')).toContainText('Indica o motivo')
      await page.locator('#cancelTrainingMotivo').fill('Pavilhão <b>ocupado</b>')
      await page.locator('#cancelTrainingBtn').click()
      await expect(mensagem).toContainText('Treino cancelado.')
      await expect(page.locator('#eventoCancelado')).toContainText('Pavilhão <b>ocupado</b>')

      // Continua no calendário, sai do relatório e a presença fica guardada
      await page.locator('#eventDetailsScreen .btn-back').click()
      await expect(page.locator('#listaEventos .item-lista')).toHaveCount(4)
      await expect((await linhaDoEvento(page, treinos[0].id)).locator('.etiqueta')).toHaveText(['Treino', 'Cancelado'])
      await presencasNoRelatorio(0)
      const presenca = await page.evaluate(async (id) => {
        const c = window.supabaseClient
        const mudar = await c.from('attendances').update({ estado: 'falta' }).eq('event_id', id)
        const apagar = await c.from('attendances').delete().eq('event_id', id)
        const { data } = await c.from('attendances').select('estado').eq('event_id', id)
        return { mudar: mudar.error?.code, apagar: apagar.error?.code, data }
      }, treinos[0].id)
      expect(presenca).toEqual({ mudar: '23514', apagar: '23514', data: [{ estado: 'presente' }] })

      // --- Anular: volta a contar
      const dialogos = []
      page.on('dialog', (d) => { dialogos.push(d.message()); d.accept() })
      await abrirTreino(treinos[0].id)
      await page.locator('#anularCancelamentoBtn').click()
      await expect(mensagem).toContainText('Cancelamento anulado')
      expect(dialogos.at(-1)).toContain('A presença guardada volta a contar')
      await expect(page.locator('#eventoCancelado')).toHaveCount(0)
      await expect(page.locator('#eventoAlterado')).toHaveCount(0)
      await presencasNoRelatorio(1)

      // --- Sem presenças: sem aviso. Se a série mudar entretanto, volta como alterado
      await abrirTreino(treinos[1].id)
      await page.locator('#cancelarTreinoBtn').click()
      await expect(page.locator('#cancelTrainingBtn')).toHaveText('Cancelar treino')
      await expect(page.locator('#cancelTrainingAviso')).toBeHidden()
      await page.locator('#cancelTrainingMotivo').fill('Torneio')
      await page.locator('#cancelTrainingBtn').click()
      await expect(mensagem).toContainText('Treino cancelado.')
      expect(await mudarHoraDaSerie('19:00')).toBeNull()
      await page.locator('#anularCancelamentoBtn').click()
      await expect(mensagem).toContainText('ficou como alterado')
      await expect(page.locator('#eventoAlterado')).toBeVisible()

      // --- Alterar só um treino: avisos que não impedem
      // (mudar a hora da série criou outra vez os treinos por fazer, com ids novos)
      const idAlterar = await page.evaluate(async ({ serie, data }) => {
        const r = await supabaseClient.from('events').select('id').eq('series_id', serie).eq('data', data).single()
        return r.data.id
      }, { serie, data: treinos[2].data })
      const outroDia = somarDias(treinos[2].data, 1)
      await abrirTreino(idAlterar)
      await page.locator('#alterarTreinoBtn').click()
      const avisos = page.locator('#changeTrainingAvisos')
      await expect(page.locator('#changeTrainingInicio')).toHaveValue('19:00')
      await expect(avisos).toBeHidden()
      await page.locator('#changeTrainingData').fill(natal)
      await expect(avisos).toContainText('é uma pausa da época: Natal')
      await page.locator('#changeTrainingData').fill(treinos[3].data)
      await expect(avisos).toContainText('A equipa já tem outro treino em')
      await expect(page.locator('#changeTrainingBtn')).toHaveText('Guardar mesmo assim')
      expect(await semScrollHorizontal(page)).toBe(true)
      await page.locator('#changeTrainingBtn').click()
      await expect(mensagem).toContainText('Treino alterado')

      // Outra vez, com hora e local novos
      await page.locator('#alterarTreinoBtn').click()
      await page.locator('#changeTrainingData').fill(outroDia)
      await page.locator('#changeTrainingInicio').fill('17:00')
      await page.locator('#changeTrainingFim').fill('16:00')
      await page.locator('#changeTrainingLocal').fill('Escola Tmp')
      await page.locator('#changeTrainingBtn').click()
      await expect(page.locator('#changeTrainingErro')).toContainText('depois da hora de início')
      await page.locator('#changeTrainingFim').fill('18:15')
      await page.locator('#changeTrainingBtn').click()
      await expect(mensagem).toContainText('Treino alterado')
      await expect(page.locator('#eventoAlterado')).toContainText('Na série era')
      await expect(page.locator('#eventDetailsContainer')).toContainText('17:00–18:15')

      // Editar a série não desfaz a exceção nem os outros protegidos
      expect(await mudarHoraDaSerie('19:30')).toBeNull()
      await page.locator('#eventDetailsScreen .btn-back').click()
      const linhas = page.locator('#listaEventos .item-lista')
      await expect(linhas).toHaveCount(4)
      const linha = await linhaDoEvento(page, idAlterar)
      await expect(linha.locator('.etiqueta')).toHaveText(['Treino', 'Alterado'])
      await expect(linha).toContainText('17:00–18:15')
      await expect(linha).toContainText('Escola Tmp')
      await expect(linhas.filter({ hasText: '19:30' })).toHaveCount(1)

      // As únicas respostas de erro são as das presenças do cancelado (400)
      expect(erros.filter(e => !/status of 400/.test(e))).toEqual([])
    } finally {
      expect(await limpar(page)).toEqual([])
    }
  })
})
