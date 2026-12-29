import { describe, expect, it } from 'vitest'
import {
  ESTADOS_PRESENCA, MOTIVOS_FALTA, apagarPresenca, etiquetaSemBotao, gravarPresenca, mensagemErroPresenca,
} from '../../src/presencas/presencas.js'

/** Cliente falso: guarda as chamadas e responde com o resultado dado. */
function clienteFalso(resultado = { error: null }) {
  const chamadas = []
  const alvo = new Proxy({}, {
    get: (_, nome) => nome === 'then'
      ? (ok) => ok(resultado)
      : (...args) => { chamadas.push([nome, ...args]); return alvo },
  })
  return { cliente: alvo, chamadas }
}

describe('estados e motivos', () => {
  it('são os 5 estados e os 4 motivos da base de dados', () => {
    expect(ESTADOS_PRESENCA.map(e => e.codigo))
      .toEqual(['presente', 'falta', 'falta_justificada', 'atraso', 'saida_antecipada'])
    expect(MOTIVOS_FALTA.map(m => m.codigo)).toEqual(['doenca', 'escola', 'lesao', 'outro'])
  })

  it('só o atraso e a saída antecipada precisam de etiqueta', () => {
    expect(etiquetaSemBotao('atraso')).toBe('Atraso')
    expect(etiquetaSemBotao('saida_antecipada')).toBe('Saída antecipada')
    for (const e of ['presente', 'falta', 'falta_justificada', null]) expect(etiquetaSemBotao(e)).toBe('')
  })
})

describe('gravarPresenca', () => {
  it('faz upsert pela chave e limpa o motivo quando não há; não envia o autor', async () => {
    const { cliente, chamadas } = clienteFalso()
    await gravarPresenca(cliente, { eventId: 'e', athleteId: 'a', estado: 'falta' })
    expect(chamadas).toEqual([
      ['from', 'attendances'],
      ['upsert', { event_id: 'e', athlete_id: 'a', estado: 'falta', motivo: null }, { onConflict: 'event_id,athlete_id' }],
    ])
  })

  it('lança o erro do Supabase', async () => {
    const { cliente } = clienteFalso({ error: { code: '23514', message: 'x' } })
    await expect(gravarPresenca(cliente, { eventId: 'e', athleteId: 'a', estado: 'falta' }))
      .rejects.toMatchObject({ code: '23514' })
  })
})

describe('apagarPresenca', () => {
  it('só apaga o estado que estava no ecrã', async () => {
    const { cliente, chamadas } = clienteFalso()
    await apagarPresenca(cliente, { eventId: 'e', athleteId: 'a', estado: 'presente' })
    expect(chamadas).toEqual([
      ['from', 'attendances'], ['delete'],
      ['eq', 'event_id', 'e'], ['eq', 'athlete_id', 'a'], ['eq', 'estado', 'presente'],
    ])
  })
})

describe('mensagemErroPresenca', () => {
  it('traduz o motivo em falta e a falta de permissão; as mensagens dos triggers passam', () => {
    expect(mensagemErroPresenca({ code: '23514', message: 'violates check constraint "attendances_motivo_estado_check"' }))
      .toBe('Escolhe o motivo da falta justificada.')
    expect(mensagemErroPresenca({ code: '42501', message: 'row-level security' })).toMatch(/permissão/)
    const trigger = 'A atleta não está inscrita nesta equipa na data do evento (06/05/2041).'
    expect(mensagemErroPresenca({ code: '23514', message: trigger })).toBe(trigger)
    expect(mensagemErroPresenca(null)).toBe('Não foi possível gravar a presença.')
  })
})
