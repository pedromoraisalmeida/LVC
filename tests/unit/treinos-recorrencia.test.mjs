import { describe, expect, it } from 'vitest'
import {
  datasDaSerie, diaDaSemana, feriadosDaEpoca, feriadosNacionais, pascoa, somarDias,
} from '../../src/treinos/recorrencia.js'

// Os casos espelham supabase/tests/rls_series_treinos.sql (época de teste
// 2040/41), para o cliente e a base de dados darem as mesmas datas.
const EPOCA = { inicio: '2040-09-01', fim: '2041-08-31' }
const FERIADOS = feriadosDaEpoca(EPOCA.inicio, EPOCA.fim).map(f => ({ data_inicio: f.data, data_fim: f.data }))

describe('datas', () => {
  it('dia da semana ISO (1 = segunda, 7 = domingo)', () => {
    expect(diaDaSemana('2041-03-31')).toBe(7)
    expect(diaDaSemana('2041-06-10')).toBe(1)
    expect(diaDaSemana('2041-01-01')).toBe(2)
  })

  it('somar dias atravessa meses, anos e anos bissextos', () => {
    expect(somarDias('2040-02-28', 1)).toBe('2040-02-29')
    expect(somarDias('2040-12-31', 1)).toBe('2041-01-01')
    expect(somarDias('2041-03-01', -1)).toBe('2041-02-28')
  })

  it('recusa datas mal escritas', () => {
    expect(() => diaDaSemana('31/03/2041')).toThrow(/Data inválida/)
  })
})

describe('feriados nacionais', () => {
  it('Páscoa', () => {
    expect(pascoa(2026)).toBe('2026-04-05')
    expect(pascoa(2027)).toBe('2027-03-28')
    expect(pascoa(2028)).toBe('2028-04-16')
    expect(pascoa(2041)).toBe('2041-04-21')
  })

  it('13 feriados por ano, com os móveis a partir da Páscoa', () => {
    const f2027 = feriadosNacionais(2027)
    expect(f2027).toHaveLength(13)
    const porNome = Object.fromEntries(f2027.map(f => [f.nome, f.data]))
    expect(porNome['Sexta-feira Santa']).toBe('2027-03-26')
    expect(porNome['Corpo de Deus']).toBe('2027-05-27')
    expect(porNome['Natal']).toBe('2027-12-25')
    expect(f2027.map(f => f.data)).toEqual([...f2027.map(f => f.data)].sort())
  })

  it('uma época tem os 13 feriados que caem entre o início e o fim', () => {
    const f = feriadosDaEpoca(EPOCA.inicio, EPOCA.fim)
    expect(f).toHaveLength(13)
    expect(f[0]).toEqual({ data: '2040-10-05', nome: 'Implantação da República' })
    expect(f.at(-1)).toEqual({ data: '2041-08-15', nome: 'Assunção de Nossa Senhora' })
  })
})

describe('datasDaSerie', () => {
  it('seg/qua de maio de 2041', () => {
    expect(datasDaSerie({ diasSemana: [1, 3], inicio: '2041-05-01', fim: '2041-05-31' })).toEqual([
      '2041-05-01', '2041-05-06', '2041-05-08', '2041-05-13', '2041-05-15', '2041-05-20',
      '2041-05-22', '2041-05-27', '2041-05-29',
    ])
  })

  it('hora de verão: os domingos de 31/03/2041 e 27/10/2040 entram, como os outros', () => {
    expect(datasDaSerie({ diasSemana: [7], inicio: '2041-03-17', fim: '2041-04-07' }))
      .toEqual(['2041-03-17', '2041-03-24', '2041-03-31', '2041-04-07'])
    expect(datasDaSerie({ diasSemana: [7], inicio: '2040-10-14', fim: '2040-11-04' }))
      .toEqual(['2040-10-14', '2040-10-21', '2040-10-28', '2040-11-04'])
  })

  it('hora de verão com o fuso do browser em Europe/Lisbon (2027)', () => {
    // O resultado não pode depender do TZ do processo
    const antes = process.env.TZ
    process.env.TZ = 'Europe/Lisbon'
    try {
      expect(datasDaSerie({ diasSemana: [6, 7, 1], inicio: '2027-03-27', fim: '2027-03-29' }))
        .toEqual(['2027-03-27', '2027-03-28', '2027-03-29'])
      expect(datasDaSerie({ diasSemana: [7], inicio: '2027-10-24', fim: '2027-11-07' }))
        .toEqual(['2027-10-24', '2027-10-31', '2027-11-07'])
    } finally {
      process.env.TZ = antes
    }
  })

  it('salta feriados e férias; com saltarPausas = false não salta', () => {
    const serie = { diasSemana: [5], inicio: '2041-04-12', fim: '2041-04-26', pausas: FERIADOS }
    expect(datasDaSerie(serie)).toEqual(['2041-04-12', '2041-04-26'])
    expect(datasDaSerie({ ...serie, saltarPausas: false })).toEqual(['2041-04-12', '2041-04-19', '2041-04-26'])
    const ferias = { data_inicio: '2041-04-22', data_fim: '2041-04-30' }
    expect(datasDaSerie({ ...serie, pausas: [...FERIADOS, ferias] })).toEqual(['2041-04-12'])
  })

  it('a época inteira seg/qua não tem treinos em feriados (10/06/2041 é segunda)', () => {
    const datas = datasDaSerie({ diasSemana: [3, 1], ...EPOCA, pausas: FERIADOS })
    expect(datas).not.toContain('2041-06-10')
    expect(datas.length).toBeGreaterThan(90)
    expect(datas.every(d => [1, 3].includes(diaDaSemana(d)))).toBe(true)
  })

  it('começa hoje quando a série já começou, e não gera nada depois do fim', () => {
    const serie = { diasSemana: [1, 2, 3, 4, 5], inicio: '2041-06-03', fim: '2041-06-14', pausas: FERIADOS }
    expect(datasDaSerie({ ...serie, hoje: '2041-06-11' })).toEqual(['2041-06-11', '2041-06-12', '2041-06-13', '2041-06-14'])
    expect(datasDaSerie({ ...serie, hoje: '2041-06-20' })).toEqual([])
    expect(datasDaSerie({ ...serie, hoje: '2041-01-01' })[0]).toBe('2041-06-03')
  })

  it('sem dias da semana não gera nada', () => {
    expect(datasDaSerie({ diasSemana: [], inicio: '2041-05-01', fim: '2041-05-31' })).toEqual([])
  })
})
