import { describe, expect, it } from 'vitest'
import {
  categoriaEstado, nivelAssiduidade, percentagem, porAtleta, totais,
} from '../../src/relatorio/estatisticas.js'

const p = (athlete_id, nome, status) => ({ athlete_id, status, athletes: { nome } })

describe('categoriaEstado', () => {
  it('conta "ausente" (o que a app grava) e "falta" (dados antigos) como falta', () => {
    expect(categoriaEstado('ausente')).toBe('falta')
    expect(categoriaEstado('falta')).toBe('falta')
  })

  it('presença, justificada e estados desconhecidos', () => {
    expect(categoriaEstado('confirmado')).toBe('presenca')
    expect(categoriaEstado('justificado')).toBe('justificada')
    expect(categoriaEstado('outro')).toBeNull()
  })
})

describe('totais', () => {
  it('sem presenças dá tudo a 0', () => {
    expect(totais([])).toEqual({ media: 0, presencas: 0, faltas: 0, justificadas: 0, total: 0 })
  })

  it('conta por estado e calcula a média sobre o total de marcações', () => {
    const dados = [
      p('a', 'A', 'confirmado'), p('a', 'A', 'ausente'),
      p('b', 'B', 'confirmado'), p('b', 'B', 'justificado'),
      p('c', 'C', 'confirmado'), p('c', 'C', 'falta'),
    ]
    expect(totais(dados)).toEqual({ media: 50, presencas: 3, faltas: 2, justificadas: 1, total: 6 })
  })
})

describe('porAtleta', () => {
  it('agrupa pelo id (duas atletas com o mesmo nome ficam separadas)', () => {
    const r = porAtleta([p('a', 'Ana', 'confirmado'), p('b', 'Ana', 'ausente'), p('a', 'Ana', 'confirmado')])
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ athleteId: 'a', presencas: 2, total: 2, percentagem: 100 })
    expect(r[1]).toMatchObject({ athleteId: 'b', faltas: 1, total: 1, percentagem: 0 })
  })

  it('ordena por percentagem decrescente e depois pelo nome', () => {
    const r = porAtleta([
      p('z', 'Zita', 'confirmado'),
      p('b', 'Beatriz', 'confirmado'), p('b', 'Beatriz', 'ausente'),
      p('a', 'Ágata', 'confirmado'),
    ])
    expect(r.map(a => a.nome)).toEqual(['Ágata', 'Zita', 'Beatriz'])
  })

  it('sem nome usa "Desconhecida"', () => {
    expect(porAtleta([{ athlete_id: 'x', status: 'confirmado' }])[0].nome).toBe('Desconhecida')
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
