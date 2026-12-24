import { describe, expect, it } from 'vitest'
import {
  dataCurta, formatarHora, formatarHorario, hojeLisboa, linhaEvento, separarEventos, textoAnteriores,
} from '../../src/treinos/calendario.js'

describe('formatos', () => {
  it('horas em HH:MM', () => {
    expect(formatarHora('18:30:00')).toBe('18:30')
    expect(formatarHora(null)).toBe('')
    expect(formatarHorario('18:30:00', '20:00:00')).toBe('18:30–20:00')
    expect(formatarHorario('18:30:00', null)).toBe('18:30')
  })

  it('datas curtas', () => {
    expect(dataCurta('2027-01-06')).toBe('qua, 6 jan')
    expect(dataCurta('2027-03-28', { ano: true })).toBe('dom, 28 mar 2027')
  })

  it('hoje é a data de Lisboa, também no verão', () => {
    expect(hojeLisboa(new Date('2027-07-01T23:30:00Z'))).toBe('2027-07-02')
    expect(hojeLisboa(new Date('2027-01-01T23:30:00Z'))).toBe('2027-01-01')
  })
})

describe('separarEventos', () => {
  const ev = (data, hora_inicio = '18:30:00') => ({ data, hora_inicio })

  it('mostra de há 7 dias em diante; os anteriores do mais recente para o mais antigo', () => {
    const { recentes, anteriores } = separarEventos(
      [ev('2027-01-20'), ev('2027-01-03'), ev('2027-01-02'), ev('2026-12-01'), ev('2027-01-10')], '2027-01-10')
    expect(recentes.map(e => e.data)).toEqual(['2027-01-03', '2027-01-10', '2027-01-20'])
    expect(anteriores.map(e => e.data)).toEqual(['2027-01-02', '2026-12-01'])
  })

  it('no mesmo dia, ordena pela hora', () => {
    const { recentes } = separarEventos([ev('2027-01-10', '20:00:00'), ev('2027-01-10', '09:00:00')], '2027-01-10')
    expect(recentes.map(e => e.hora_inicio)).toEqual(['09:00:00', '20:00:00'])
  })

  it('nota dos anteriores', () => {
    expect(textoAnteriores(0)).toBe('')
    expect(textoAnteriores(1)).toBe('1 evento anterior escondido.')
    expect(textoAnteriores(3)).toBe('3 eventos anteriores escondidos.')
  })
})

describe('linhaEvento', () => {
  const base = { id: 'x', data: '2027-01-06', hora_inicio: '18:30:00', hora_fim: null, local: 'Pavilhão', notas: 'trazer rede' }

  it('treino', () => {
    expect(linhaEvento({ ...base, tipo: 'treino', estado: 'agendado', adversario: null })).toMatchObject({
      titulo: 'qua, 6 jan', etiquetas: [{ texto: 'Treino' }], meta: ['18:30', '', 'Pavilhão'], pesquisa: 'trazer rede',
    })
  })

  it('jogo cancelado', () => {
    const l = linhaEvento({ ...base, tipo: 'jogo', estado: 'cancelado', adversario: 'Académica' })
    expect(l.etiquetas.map(e => e.texto)).toEqual(['Jogo', 'Cancelado'])
    expect(l.meta).toEqual([{ texto: '18:30', classe: 'riscado' }, 'vs Académica', { texto: 'Pavilhão', classe: 'riscado' }])
  })

  it('treino cancelado: riscado, com o motivo; alterado: só a etiqueta', () => {
    const treino = { ...base, tipo: 'treino', adversario: null, alterado: true }
    const c = linhaEvento({ ...treino, estado: 'cancelado', motivo_cancelamento: 'Pavilhão ocupado' })
    expect(c.classe).toBe('cancelado')
    expect(c.etiquetas.map(e => e.texto)).toEqual(['Treino', 'Cancelado'])
    expect(c.meta[1]).toBe('Pavilhão ocupado')
    const a = linhaEvento({ ...treino, estado: 'agendado' })
    expect(a.classe).toBe('')
    expect(a.etiquetas.map(e => e.texto)).toEqual(['Treino', 'Alterado'])
    expect(a.meta).toEqual(['18:30', '', 'Pavilhão'])
  })
})
