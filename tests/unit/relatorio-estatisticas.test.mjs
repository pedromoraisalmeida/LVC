import { describe, expect, it } from 'vitest'
import {
  categoriaEstado, nivelAssiduidade, percentagem, porAtleta, totais,
} from '../../src/relatorio/estatisticas.js'

const p = (athlete_id, nome, estado) => ({ athlete_id, estado, athletes: { nome } })

describe('categoriaEstado', () => {
  it('o atraso e a saída antecipada contam como presença (A3)', () => {
    for (const estado of ['presente', 'atraso', 'saida_antecipada']) {
      expect(categoriaEstado(estado), estado).toBe('presenca')
    }
  })

  it('falta, falta justificada e estados desconhecidos', () => {
    expect(categoriaEstado('falta')).toBe('falta')
    expect(categoriaEstado('falta_justificada')).toBe('justificada')
    expect(categoriaEstado('confirmado')).toBeNull()
    expect(categoriaEstado(undefined)).toBeNull()
  })
})

describe('totais', () => {
  it('sem presenças dá tudo a 0', () => {
    expect(totais([])).toEqual({ media: 0, presencas: 0, faltas: 0, justificadas: 0, total: 0 })
  })

  it('conta por estado e calcula a média sobre o total de marcações', () => {
    const dados = [
      p('a', 'A', 'presente'), p('a', 'A', 'falta'),
      p('b', 'B', 'presente'), p('b', 'B', 'falta_justificada'),
      p('c', 'C', 'atraso'), p('c', 'C', 'falta'),
    ]
    expect(totais(dados)).toEqual({ media: 50, presencas: 3, faltas: 2, justificadas: 1, total: 6 })
  })
})

describe('porAtleta', () => {
  it('agrupa pelo id (duas atletas com o mesmo nome ficam separadas)', () => {
    const r = porAtleta([p('a', 'Ana', 'presente'), p('b', 'Ana', 'falta'), p('a', 'Ana', 'presente')])
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ athleteId: 'a', presencas: 2, total: 2, percentagem: 100 })
    expect(r[1]).toMatchObject({ athleteId: 'b', faltas: 1, total: 1, percentagem: 0 })
  })

  it('ordena por percentagem decrescente e depois pelo nome', () => {
    const r = porAtleta([
      p('z', 'Zita', 'presente'),
      p('b', 'Beatriz', 'presente'), p('b', 'Beatriz', 'falta'),
      p('a', 'Ágata', 'presente'),
    ])
    expect(r.map(a => a.nome)).toEqual(['Ágata', 'Zita', 'Beatriz'])
  })

  it('sem nome usa "Desconhecida"', () => {
    expect(porAtleta([{ athlete_id: 'x', estado: 'presente' }])[0].nome).toBe('Desconhecida')
  })
})

describe('percentagem e nivelAssiduidade', () => {
  it('arredonda e evita divisão por 0', () => {
    expect(percentagem(2, 3)).toBe(67)
    expect(percentagem(0, 0)).toBe(0)
  })

  it('limiares 80 e 60', () => {
    expect(nivelAssiduidade(80)).toBe('alta')
    expect(nivelAssiduidade(79)).toBe('media')
    expect(nivelAssiduidade(60)).toBe('media')
    expect(nivelAssiduidade(59)).toBe('baixa')
  })
})
