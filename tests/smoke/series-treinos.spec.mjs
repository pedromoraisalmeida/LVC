import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, clicarAcao, entrar, linhaDaLista, vigiarConsola } from './helpers.mjs'

// Séries de treinos (4.1 e 4.2) e pausas da época (4.2).
// Os testes que escrevem criam equipas "E2E Tmp Séries <hora>" e pausas
// "E2E Tmp Pausa <hora>", que o coordenador apaga no início e no fim.
const PREFIXO_EQUIPA = 'E2E Tmp Séries '
const PREFIXO_PAUSA = 'E2E Tmp Pausa '
const HORA_SERIE = { hasText: '19:15–20:45' }

/** Abre as séries da equipa a partir do calendário aberto. */
async function abrirSeries(page) {
  await page.locator('#calendarTreinosBtn').click()
  await expect(page.locator('#trainingSeriesScreen')).toBeVisible()
  await expect(page.locator('#seriesListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

/** Apaga o que os testes criaram. events e attendances não têm cascade. */
async function limpar(page) {
  return page.evaluate(async ({ equipas, pausas }) => {
    const c = window.supabaseClient
    const falhas = []
    const ver = ({ error }) => { if (error) falhas.push(error.message) }
    const { data } = await c.from('teams').select('id').like('nome', `${equipas}%`)
    for (const { id } of data ?? []) {
      const { data: eventos } = await c.from('events').select('id').eq('team_id', id)
      if (eventos?.length) ver(await c.from('attendances').delete().in('event_id', eventos.map(e => e.id)))
      ver(await c.from('training_series').delete().eq('team_id', id))
      ver(await c.from('events').delete().eq('team_id', id))
      ver(await c.from('teams').delete().eq('id', id))
    }
    ver(await c.from('epoca_pausas').delete().like('nome', `${pausas}%`))
    return falhas
  }, { equipas: PREFIXO_EQUIPA, pausas: PREFIXO_PAUSA })
}

/** Data local (AAAA-MM-DD) a n dias de hoje. */
function dia(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

const numero = (texto) => Number(/(\d+) treinos?/.exec(texto)[1])

test.describe('Séries de treinos', () => {
  test('os treinos gerados pela série aparecem no calendário, com a exceção', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirEquipa(page, SEED.outraEquipa.nome)
    await page.locator('#calendarioMostrarAnteriores').check()

    const treinos = page.locator('#eventsContainer .item-lista', { hasText: SEED.serieOutraEquipa.local })
    await expect(treinos).toHaveCount(4)
    await expect(treinos.filter(HORA_SERIE)).toHaveCount(3)
    await expect(treinos.filter({ hasText: '20:00–21:30' })).toHaveCount(1)
    expect(erros).toEqual([])
  })

  test('o coordenador vê a série e a pré-visualização da edição, sem gravar', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirEquipa(page, SEED.outraEquipa.nome)
    await abrirSeries(page)
    const linha = linhaDaLista(page, '#seriesListContainer', 'Seg e qua · 19:15–20:45')
    await expect(linha).toContainText(SEED.serieOutraEquipa.local)
    await clicarAcao(linha, 'Editar')
    await expect(page.locator('#seriesPrevisao')).toContainText('Nenhum treino muda.')
    // Sem dias: pede-os
    for (const nome of ['Segunda', 'Quarta']) {
      await page.locator('#seriesDias .posicao-opcao', { has: page.getByLabel(nome) }).click()
    }
    await expect(page.locator('#seriesPrevisao')).toContainText('Escolhe pelo menos um dia da semana.')
    await page.locator('#seriesFormContainer').getByRole('button', { name: 'Cancelar' }).click()
    await page.locator('#trainingSeriesScreen .btn-back').click()
    await expect(page.locator('#calendarScreen')).toBeVisible()
    expect(erros).toEqual([])
  })

  test('o treinador pode criar séries na sua equipa ativa, mas não gere pausas', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await abrirSeries(page)
    await expect(page.locator('#novaSerieBtn')).toBeVisible()

    const avisos = []
    page.on('dialog', (d) => { avisos.push(d.message()); d.accept() })
    await page.evaluate(() => window.showSeasonBreaks())
    expect(avisos).toEqual(['❌ Só o coordenador gere as pausas da época'])
    await expect(page.locator('#seasonBreaksScreen')).toBeHidden()
    // O RLS também não deixa
    const codigo = await page.evaluate(async (nome) => {
      const c = window.supabaseClient
      const { data: epoca } = await c.from('epocas').select('id, data_fim').eq('atual', true).single()
      const { error } = await c.from('epoca_pausas').insert({
        epoca_id: epoca.id, nome, tipo: 'ferias', data_inicio: epoca.data_fim, data_fim: epoca.data_fim,
      })
      return error?.code ?? null
    }, `${PREFIXO_PAUSA}treinador`)
    expect(codigo).toBe('42501')
    expect(erros.filter(e => !/403/.test(e))).toEqual([])
  })

  test('criar, editar com presenças, pausar e apagar: a previsão bate com o calendário', async ({ page }) => {
    test.setTimeout(90_000)
    page.setDefaultTimeout(10_000)
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    expect(await limpar(page)).toEqual([])
    const equipa = `${PREFIXO_EQUIPA}${Date.now()}`
    const pausa = `${PREFIXO_PAUSA}${Date.now()}`
    try {
      const teamId = await page.evaluate(async (nome) => {
        const c = window.supabaseClient
        const { data: epoca } = await c.from('epocas').select('id').eq('atual', true).single()
        const { data, error } = await c.from('teams')
          .insert({ epoca_id: epoca.id, nome, escalao: 'juvenis', estado: 'aprovada' }).select('id').single()
        if (error) throw new Error(error.message)
        return data.id
      }, equipa)
      await page.evaluate(() => window.goToDashboard())
      await expect(linhaDaLista(page, '#teamsContainer', equipa)).toBeVisible()
      await abrirEquipa(page, equipa)
      await abrirSeries(page)

      // --- Criar seg/qua 18:30 com o período da época (por omissão)
      await page.locator('#novaSerieBtn').click()
      for (const nome of ['Segunda', 'Quarta']) {
        await page.locator('#seriesDias .posicao-opcao', { has: page.getByLabel(nome) }).click()
      }
      await page.locator('#seriesInicio').fill('18:30')
      await page.locator('#seriesLocal').fill('Pavilhão Tmp')
      await expect(page.locator('#seriesPrevisao .previsao-resumo')).toContainText('Vão ser criados')
      const n = numero(await page.locator('#seriesPrevisao .previsao-resumo').textContent())
      await expect(page.locator('#seriesFormGuardar')).toHaveText(`Criar ${n} treinos`)
      await page.locator('#seriesFormGuardar').click()
      await expect(page.locator('#seriesMensagem')).toContainText(`criada: ${n} treinos por fazer`)

      await page.locator('#trainingSeriesScreen .btn-back').click()
      const linhas = page.locator('#listaEventos .item-lista')
      await expect(linhas).toHaveCount(n)
      await expect(linhas.filter({ hasText: '18:30' })).toHaveCount(n)
      const titulos = await linhas.locator('.item-titulo').allTextContents()
      expect(titulos.every(t => /^(seg|qua), /.test(t))).toBe(true)

      // --- Mudar a hora: o treino com presenças fica como está
      await page.evaluate(async ({ teamId, atleta }) => {
        const c = window.supabaseClient
        const { data } = await c.from('events').select('id, data').eq('team_id', teamId).order('data').limit(1).single()
        // Só se marca presença a quem está inscrita na equipa (5.1)
        const inscrita = await c.from('athlete_teams').insert({ athlete_id: atleta, team_id: teamId, entrada_em: data.data })
        if (inscrita.error) throw new Error(inscrita.error.message)
        const { error } = await c.from('attendances').insert({ event_id: data.id, athlete_id: atleta, estado: 'presente' })
        if (error) throw new Error(error.message)
      }, { teamId, atleta: SEED.atletaUm.id })
      await abrirSeries(page)
      await clicarAcao(linhaDaLista(page, '#seriesListContainer', 'Seg e qua · 18:30'), 'Editar')
      await page.locator('#seriesInicio').fill('19:00')
      await expect(page.locator('#seriesPrevisao .previsao-aviso')).toContainText('1 treino com presenças fica como está')
      await expect(page.locator('#seriesPrevisao .previsao-aviso li')).toHaveText(`${titulos[0]} 18:30`)
      await expect(page.locator('#seriesPrevisao')).toContainText(`${n - 1} atualizados`)
      await page.locator('#seriesFormGuardar').click()
      await expect(page.locator('#seriesMensagem')).toContainText(`guardada: ${n} treinos por fazer`)
      await page.locator('#trainingSeriesScreen .btn-back').click()
      await expect(linhas.filter({ hasText: '19:00' })).toHaveCount(n - 1)
      await expect(linhas.filter({ hasText: '18:30' })).toHaveCount(1)

      // --- Pausa: o efeito anunciado é o que acontece aos treinos
      const contar = () => page.evaluate(async () => {
        const { count } = await window.supabaseClient.from('events')
          .select('id', { count: 'exact', head: true }).not('series_id', 'is', null)
        return count
      })
      const antes = await contar()
      await page.evaluate(() => window.showTeamsManagement())
      await page.locator('#pausasBtn').click()
      await expect(page.locator('#novaPausaBtn')).toBeVisible()
      await expect(linhaDaLista(page, '#pausasListContainer', 'Natal')).toBeVisible()
      await page.locator('#novaPausaBtn').click()
      await page.locator('#breakNome').fill(pausa)
      await page.locator('#breakInicio').fill(dia(30))
      await page.locator('#breakFim').fill(dia(43))
      await expect(page.locator('#breakPrevisao .previsao-resumo')).toContainText('Saem')
      const saem = numero(await page.locator('#breakPrevisao .previsao-resumo').textContent())
      expect(await contar()).toBe(antes) // nada gravado antes de guardar
      await page.locator('#breakFormGuardar').click()
      await expect(page.locator('#pausasMensagem')).toContainText('guardada')
      expect(await contar()).toBe(antes - saem)

      const dialogos = []
      page.on('dialog', (d) => { dialogos.push(d.message()); d.accept() })
      await clicarAcao(linhaDaLista(page, '#pausasListContainer', pausa), 'Apagar')
      await expect(page.locator('#pausasMensagem')).toContainText('apagada')
      expect(dialogos.at(-1)).toContain(`Voltam ${saem} treinos`)
      expect(await contar()).toBe(antes)

      // --- Apagar a série (a partir do ecrã Equipas): fica só o que tem presenças
      await page.locator('#seasonBreaksScreen .btn-back').click()
      await clicarAcao(linhaDaLista(page, '#equipasListContainer', equipa), 'Treinos')
      await clicarAcao(linhaDaLista(page, '#seriesListContainer', 'Seg e qua · 19:00'), 'Apagar')
      await expect(page.locator('#seriesMensagem')).toContainText('apagada')
      expect(dialogos.at(-1)).toContain(`Saem ${n - 1} treinos`)
      expect(dialogos.at(-1)).toContain('Fica 1 treino')
      const restantes = await page.evaluate(async (id) => {
        const { data } = await window.supabaseClient.from('events').select('series_id').eq('team_id', id)
        return data
      }, teamId)
      expect(restantes).toEqual([{ series_id: null }])
      expect(erros).toEqual([])
    } finally {
      expect(await limpar(page)).toEqual([])
    }
  })

  // Série e treinos lidos pela API com a sessão de cada papel
  const lerSerie = (page) => page.evaluate(async (serie) => {
    const { data: series } = await supabaseClient
      .from('training_series').select('id, dias_semana, hora_inicio').eq('id', serie)
    const { data: treinos } = await supabaseClient
      .from('events').select('id, alterado').eq('series_id', serie)
    return {
      series: series ?? null,
      treinos: treinos?.length ?? -1,
      excecoes: treinos?.filter(t => t.alterado).length ?? -1,
    }
  }, SEED.serieOutraEquipa.id)

  test('o coordenador vê a série e os seus treinos', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'coordenador')
    expect(await lerSerie(page)).toEqual({
      series: [{ id: SEED.serieOutraEquipa.id, dias_semana: [1, 3], hora_inicio: '19:15:00' }],
      treinos: 4,
      excecoes: 1,
    })
  })

  test('o treinador não vê a série de uma equipa que não treina', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    expect(await lerSerie(page)).toEqual({ series: [], treinos: 0, excecoes: 0 })
  })
})
