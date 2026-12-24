import { describe, expect, it } from 'vitest'
import {
  acoesTreino, avisosNovaData, mensagemErroExcecao, rotuloCancelar, textoAlterado, textoAvisoCancelar,
  textoConfirmarAnular, textoNotaAlterar, validarAlteracao, validarMotivoCancelamento,
} from '../../src/treinos/excecoes.js'

const treino = {
  id: 't1', tipo: 'treino', series_id: 's1', estado: 'agendado', alterado: false,
  data: '2027-01-06', data_original: '2027-01-06', hora_inicio: '18:30:00', hora_fim: '20:00:00', local: 'Pavilhão',
}
const epoca = { data_inicio: '2026-09-01', data_fim: '2027-08-31' }

describe('acoesTreino', () => {
  it('só em treinos de séries e para quem pode editar', () => {
    expect(acoesTreino(treino, true)).toEqual(['alterar', 'cancelar'])
    expect(acoesTreino({ ...treino, estado: 'cancelado' }, true)).toEqual(['anular'])
    expect(acoesTreino(treino, false)).toEqual([])
    expect(acoesTreino({ ...treino, series_id: null }, true)).toEqual([])
    expect(acoesTreino({ ...treino, tipo: 'jogo' }, true)).toEqual([])
  })
})

describe('cancelar', () => {
  it('motivo obrigatório, aparado e com limite', () => {
    expect(validarMotivoCancelamento('  ').ok).toBe(false)
    expect(validarMotivoCancelamento('x'.repeat(201)).ok).toBe(false)
    expect(validarMotivoCancelamento(' Pavilhão ocupado ')).toEqual({ ok: true, motivo: 'Pavilhão ocupado' })
  })

  it('aviso das presenças', () => {
    expect(textoAvisoCancelar(0)).toBe('')
    expect(rotuloCancelar(0)).toBe('Cancelar treino')
    expect(textoAvisoCancelar(1)).toContain('1 presença marcada. Não é apagada')
    expect(rotuloCancelar(1)).toBe('Cancelar treino com 1 presença')
    expect(textoAvisoCancelar(9)).toContain('9 presenças marcadas. Não são apagadas, mas deixam de contar')
    expect(rotuloCancelar(9)).toBe('Cancelar treino com 9 presenças')
  })

  it('anular diz o que acontece às presenças', () => {
    expect(textoConfirmarAnular(treino, 0)).toContain('qua, 6 jan, 18:30–20:00')
    expect(textoConfirmarAnular(treino, 0)).not.toContain('presença')
    expect(textoConfirmarAnular(treino, 1)).toContain('A presença guardada volta a contar')
    expect(textoConfirmarAnular(treino, 9)).toContain('As 9 presenças guardadas voltam a contar')
  })
})

describe('validarAlteracao', () => {
  const campos = { data: '2027-01-07', hora_inicio: '19:00', hora_fim: '', local: ' Escola ' }

  it('aceita e normaliza', () => {
    expect(validarAlteracao(campos, treino, epoca)).toEqual({
      ok: true, mudou: true, valores: { data: '2027-01-07', hora_inicio: '19:00', hora_fim: null, local: 'Escola' },
    })
  })

  it('sabe se nada mudou', () => {
    const iguais = { data: '2027-01-06', hora_inicio: '18:30', hora_fim: '20:00', local: 'Pavilhão' }
    expect(validarAlteracao(iguais, treino, epoca).mudou).toBe(false)
    expect(validarAlteracao({ ...iguais, hora_fim: '' }, treino, epoca).mudou).toBe(true)
  })

  it('recusa', () => {
    const erro = (c) => validarAlteracao({ ...campos, ...c }, treino, epoca).erro
    expect(erro({ data: '' })).toBe('Indica a data.')
    expect(erro({ data: '2027-09-01' })).toContain('dentro da época (1 set 2026 a 31 ago 2027)')
    expect(erro({ data: '2026-08-31' })).toContain('dentro da época')
    expect(erro({ hora_inicio: '' })).toBe('Indica a hora de início.')
    expect(erro({ hora_fim: '19:00' })).toContain('depois da hora de início')
    expect(erro({ local: ' ' })).toBe('Indica o local.')
  })
})

describe('avisosNovaData', () => {
  const contexto = {
    eventos: [
      treino,
      { ...treino, id: 't2', data: '2027-01-08' },
      { ...treino, id: 't3', data: '2027-01-09', estado: 'cancelado' },
      { ...treino, id: 'j1', data: '2027-01-10', tipo: 'jogo' },
    ],
    pausas: [
      { nome: 'Ano Novo', data_inicio: '2027-01-01', data_fim: '2027-01-01' },
      { nome: 'Carnaval', data_inicio: '2027-02-08', data_fim: '2027-02-10' },
    ],
  }
  const avisos = (data) => avisosNovaData(data, treino, contexto)

  it('outro treino da equipa no mesmo dia', () => {
    expect(avisos('2027-01-08')).toEqual(['A equipa já tem outro treino em sex, 8 jan: 18:30–20:00, Pavilhão.'])
  })

  it('pausas: um dia ou um período, com os limites', () => {
    expect(avisos('2027-01-01')).toEqual(['sex, 1 jan é uma pausa da época: Ano Novo.'])
    expect(avisos('2027-02-08')).toHaveLength(1)
    expect(avisos('2027-02-10')).toEqual(['qua, 10 fev calha numa pausa da época: Carnaval (8 fev 2027 a 10 fev 2027).'])
    expect(avisos('2027-02-11')).toEqual([])
  })

  it('os dois avisos juntos', () => {
    const c = { ...contexto, eventos: [{ ...treino, id: 't4', data: '2027-01-01' }] }
    expect(avisosNovaData('2027-01-01', treino, c)).toHaveLength(2)
  })

  it('sem aviso: a mesma data, um dia livre, um treino cancelado ou um jogo', () => {
    for (const d of ['2027-01-06', '2027-01-07', '2027-01-09', '2027-01-10', '']) expect(avisos(d)).toEqual([])
  })
})

describe('textos', () => {
  it('nota da janela', () => {
    expect(textoNotaAlterar(0)).toBe('Muda só este treino, que deixa de acompanhar as alterações da série.')
    expect(textoNotaAlterar(1)).toContain('Fica com a presença marcada.')
    expect(textoNotaAlterar(9)).toContain('Fica com as 9 presenças marcadas.')
  })

  it('treino alterado, com o dia original se mudou', () => {
    expect(textoAlterado(treino)).toBe('')
    expect(textoAlterado({ ...treino, alterado: true })).not.toContain('Na série era')
    expect(textoAlterado({ ...treino, alterado: true, data: '2027-01-07' })).toContain('Na série era qua, 6 jan.')
    expect(textoAlterado({ ...treino, alterado: true, estado: 'cancelado' })).toBe('')
  })

  it('erros', () => {
    expect(mensagemErroExcecao({ code: 'PGRST116', message: 'x' })).toContain('mudou entretanto')
    expect(mensagemErroExcecao({ code: '23514', message: 'violates "events_motivo_cancelamento_check"' })).toContain('motivo')
    expect(mensagemErroExcecao({ code: '42501', message: 'x' })).toContain('Sem permissão')
  })
})
