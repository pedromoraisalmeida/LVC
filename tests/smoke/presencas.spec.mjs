import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, abrirEvento, entrar, vigiarConsola } from './helpers.mjs'

// Escreve no LVC-dev (tabela attendances do treino e5 do seed).
// Não depende do dia em que o seed foi corrido: as datas que contam são as do
// seed entre si (o treino e1 é antes da saída da Atleta Teste Saída, o e5 é
// depois), e a app não impede marcar presenças em treinos passados.
// Precisa da migração 20261229100000_presencas_registo e do seed da 5.1.
test.describe('Presenças', () => {
  test('marcar e desmarcar uma presença', async ({ page }) => {
    const erros = vigiarConsola(page)
    page.on('dialog', (d) => {
      erros.push(`alert: ${d.message()}`)
      d.dismiss()
    })

    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await abrirEvento(page, SEED.treinoFuturo)
    await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
    await expect(page.locator('#attendanceScreen')).toBeVisible()

    const linha = page.locator('.attendance-item', { hasText: SEED.atleta })
    const presente = linha.locator('.status-btn', { hasText: 'Presente' })
    await expect(linha).toBeVisible()

    // Se uma execução anterior falhou a meio, limpar o estado primeiro.
    const ativo = linha.locator('.status-btn.active')
    if (await ativo.count()) {
      await ativo.click()
      await expect(linha.locator('.status-btn.active')).toHaveCount(0)
    }

    await presente.click()
    await expect(linha.locator('.status-btn', { hasText: 'Presente' })).toHaveClass(/active/)

    // Clicar outra vez no mesmo estado apaga a marcação.
    await linha.locator('.status-btn', { hasText: 'Presente' }).click()
    await expect(linha.locator('.status-btn.active')).toHaveCount(0)

    expect(erros).toEqual([])
  })

  test('mudar de estado, justificar com motivo e desmarcar ficam no registo, com o autor', async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    const chave = { evento: SEED.treinoFuturo, atleta: SEED.atletaUm.id }
    const limpar = () => page.evaluate(async ({ evento, atleta }) => {
      const { error } = await supabaseClient.from('attendances').delete().eq('event_id', evento).eq('athlete_id', atleta)
      return error?.message ?? null
    }, chave)
    /** Linhas do registo desta presença, depois da linha `desde`. */
    const registo = (desde) => page.evaluate(async ({ evento, atleta, desde }) => {
      const { data: { user } } = await supabaseClient.auth.getUser()
      const { data, error } = await supabaseClient.from('attendance_log').select('*')
        .eq('event_id', evento).eq('athlete_id', atleta).gt('id', desde).order('id')
      if (error) throw new Error(error.message)
      return data.map(l => ({
        id: l.id,
        texto: [l.operacao, l.estado_antes, l.estado_depois, l.motivo_antes, l.motivo_depois].map(v => v ?? '-').join(' '),
        meu: l.alterado_por === user.id,
      }))
    }, { ...chave, desde })

    expect(await limpar()).toBeNull()
    const desde = (await registo(0)).at(-1)?.id ?? 0
    try {
      await abrirEquipa(page, SEED.equipa.nome)
      await abrirEvento(page, SEED.treinoFuturo)
      await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
      const linha = page.locator('.attendance-item', { hasText: SEED.atleta })
      const botao = (nome) => linha.locator('.status-btn', { hasText: nome })
      const motivo = linha.locator('.presenca-motivo')

      await expect(motivo).toBeHidden()
      await botao('Presente').click()
      await expect(botao('Presente')).toHaveClass(/active/)
      await botao('Falta').click()
      await expect(botao('Falta')).toHaveClass(/active/)

      // "Justif." só abre os motivos; grava ao escolher
      await botao('Justif.').click()
      await expect(motivo).toBeVisible()
      await expect(botao('Falta')).toHaveClass(/active/)
      expect(await page.evaluate(() =>
        document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      await motivo.selectOption('lesao')
      await expect(botao('Justif.')).toHaveClass(/active/)
      await expect(motivo).toHaveValue('lesao')
      await motivo.selectOption('doenca')
      await expect(motivo).toHaveValue('doenca')
      await expect.poll(async () => (await registo(desde)).length).toBe(4)

      await botao('Justif.').click()
      await expect(linha.locator('.status-btn.active')).toHaveCount(0)

      const linhas = await registo(desde)
      expect(linhas.map(l => l.texto)).toEqual([
        'marcar - presente - -',
        'alterar presente falta - -',
        'alterar falta falta_justificada - lesao',
        'alterar falta_justificada falta_justificada lesao doenca',
        'apagar falta_justificada - doenca -',
      ])
      expect(linhas.every(l => l.meu)).toBe(true)
      expect(erros).toEqual([])
    } finally {
      expect(await limpar()).toBeNull()
    }
  })

  test('a base de dados recusa atletas fora da inscrição e a escrita no registo', async ({ page }) => {
    await entrar(page, 'treinador')
    // A Atleta Teste Saída saiu antes do treino e5
    const codigos = await page.evaluate(async ({ evento, saiu, equipa }) => {
      const c = window.supabaseClient
      const { data: { user } } = await c.auth.getUser()
      const presenca = { event_id: evento, athlete_id: saiu, estado: 'presente' }
      const fora = await c.from('attendances').insert(presenca)
      const autor = await c.from('attendances').insert({ ...presenca, criado_por: user.id })
      const registo = await c.from('attendance_log').insert({ event_id: evento, athlete_id: saiu, team_id: equipa, operacao: 'marcar' })
      return { fora: fora.error?.code, mensagem: fora.error?.message, autor: autor.error?.code, registo: registo.error?.code }
    }, { evento: SEED.treinoFuturo, saiu: SEED.atletaSaida.id, equipa: SEED.equipa.id })
    expect(codigos).toMatchObject({ fora: '23514', autor: '42501', registo: '42501' })
    expect(codigos.mensagem).toContain('não está inscrita nesta equipa na data do evento')
  })

  test('atraso, saída antecipada e motivo aparecem no ecrã', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)
    await abrirEvento(page, SEED.treinoAntigo)
    await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
    const linha = (nome) => page.locator('.attendance-item', { hasText: nome })
    await expect(linha('Atleta Teste Três').locator('.presenca-estado')).toHaveText('Atraso')
    await expect(linha('Atleta Teste Três').locator('.status-btn.active')).toHaveCount(0)
    await expect(linha('Atleta Teste Quatro').locator('.presenca-estado')).toHaveText('Saída antecipada')
    await expect(linha('Atleta Teste Um').locator('.presenca-estado')).toHaveCount(0)
    await expect(linha('Atleta Teste Oito').locator('.status-btn.active')).toContainText('Justif.')
    await expect(linha('Atleta Teste Oito').locator('.presenca-motivo')).toHaveValue('doenca')
    expect(erros).toEqual([])
  })

  test('a lista segue as inscrições na data do evento', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'treinador')
    await abrirEquipa(page, SEED.equipa.nome)

    const abrirPresencas = async (eventId) => {
      await abrirEvento(page, eventId)
      await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
      await expect(page.locator('#attendanceScreen')).toBeVisible()
      await expect(page.locator('#attendanceContainer .loading')).toHaveCount(0)
    }

    // Treino e1 (dia do seed - 14): a atleta que saiu no dia do seed - 10 ainda
    // estava inscrita.
    await abrirPresencas(SEED.treinoPassado)
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaSaida.nome })).toBeVisible()

    await page.getByRole('button', { name: '← Voltar ao Calendário' }).click()
    await expect(page.locator('#calendarScreen')).toBeVisible()

    // Treino e5 (dia do seed + 2), depois da saída: já não aparece. A dupla
    // aparece com o número e as posições da inscrição nesta equipa.
    await abrirPresencas(SEED.treinoFuturo)
    await expect(page.locator('.attendance-item', { hasText: SEED.atleta })).toBeVisible()
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaSaida.nome })).toHaveCount(0)
    await expect(page.locator('.attendance-item', { hasText: SEED.atletaDupla.nome }).locator('.position'))
      .toHaveText('#10 · Central, Zona 4')
    // Ordenadas por número: a nº 1 primeiro.
    await expect(page.locator('.attendance-item .name').first()).toHaveText(SEED.atleta)

    expect(erros).toEqual([])
  })
})
