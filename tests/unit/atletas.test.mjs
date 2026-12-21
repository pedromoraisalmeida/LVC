import { describe, expect, it } from 'vitest'
import {
  POSICOES,
  atletasDoEvento,
  descricaoInscricao,
  formatarPosicoes,
  generoDoEscalao,
  inscritaNaData,
  nomePosicao,
} from '../../src/atletas/inscricoes.js'

describe('formatarPosicoes', () => {
  it('usa os nomes da lista fixa, pela ordem dada', () => {
    expect(formatarPosicoes(['central', 'zona_4'])).toBe('Central, Zona 4')
    expect(formatarPosicoes(['libero'])).toBe('Líbero')
    expect(formatarPosicoes(['libero', 'universal'])).toBe('Líbero, Universal')
  })

  it('vazio sem posições; códigos desconhecidos ficam como estão', () => {
    expect(formatarPosicoes([])).toBe('')
    expect(formatarPosicoes(null)).toBe('')
    expect(formatarPosicoes(['ponta'])).toBe('ponta')
  })

  it('a lista tem as 6 posições da base de dados, pela ordem do trigger (universal depois do líbero)', () => {
    expect(POSICOES.map(p => p.codigo)).toEqual(['distribuidora', 'oposta', 'central', 'zona_4', 'libero', 'universal'])
  })
})

describe('rótulos das posições por escalão (3.4)', () => {
  it('neutros fora dos seniores (o clube tem equipas masculinas e femininas)', () => {
    for (const escalao of ['giravolei', 'minis_a', 'minis', 'infantis', 'iniciados', 'juvenis', 'juniores', undefined, null]) {
      expect(generoDoEscalao(escalao)).toBe('neutro')
    }
    expect(formatarPosicoes(['distribuidora', 'oposta', 'libero'], 'juvenis')).toBe('Distribuidor/a, Oposto/a, Líbero')
  })

  it('Seniores F no feminino e Seniores M no masculino', () => {
    expect(formatarPosicoes(['distribuidora', 'oposta'], 'seniores_f')).toBe('Distribuidora, Oposta')
    expect(formatarPosicoes(['distribuidora', 'oposta'], 'seniores_m')).toBe('Distribuidor, Oposto')
  })

  it('Central, Zona 4, Líbero e Universal são iguais em todos; os códigos não mudam', () => {
    for (const escalao of ['juvenis', 'seniores_f', 'seniores_m']) {
      expect(nomePosicao('central', escalao)).toBe('Central')
      expect(nomePosicao('zona_4', escalao)).toBe('Zona 4')
      expect(nomePosicao('libero', escalao)).toBe('Líbero')
      expect(nomePosicao('universal', escalao)).toBe('Universal')
    }
    expect(nomePosicao('ponta', 'seniores_f')).toBe('ponta')
  })
})

describe('inscritaNaData', () => {
  const insc = { entrada_em: '2026-09-01', saida_em: '2026-11-15' }

  it('conta a partir do dia de entrada e até ao dia de saída, inclusive', () => {
    expect(inscritaNaData(insc, '2026-09-01')).toBe(true)
    expect(inscritaNaData(insc, '2026-11-15')).toBe(true)
    expect(inscritaNaData(insc, '2026-08-31')).toBe(false)
    expect(inscritaNaData(insc, '2026-11-16')).toBe(false)
  })

  it('sem saída, conta para sempre depois da entrada', () => {
    expect(inscritaNaData({ entrada_em: '2026-09-01', saida_em: null }, '2027-06-30')).toBe(true)
  })

  it('falso sem inscrição ou sem data', () => {
    expect(inscritaNaData(null, '2026-10-01')).toBe(false)
    expect(inscritaNaData(insc, null)).toBe(false)
  })
})

describe('descricaoInscricao', () => {
  it('junta número e posições', () => {
    expect(descricaoInscricao({ numero: 7, posicoes: ['central', 'zona_4'] })).toBe('#7 · Central, Zona 4')
  })

  it('mostra só o que existir (o número 0 conta)', () => {
    expect(descricaoInscricao({ numero: 0, posicoes: [] })).toBe('#0')
    expect(descricaoInscricao({ numero: null, posicoes: ['oposta'] })).toBe('Oposto/a')
    expect(descricaoInscricao({ numero: null, posicoes: ['oposta'] }, 'seniores_f')).toBe('Oposta')
    expect(descricaoInscricao({ numero: null, posicoes: [] })).toBe('')
  })
})

describe('atletasDoEvento', () => {
  const insc = (id, nome, numero, entrada_em, saida_em = null, posicoes = []) =>
    ({ athlete_id: id, numero, posicoes, entrada_em, saida_em, athletes: { nome } })

  const inscricoes = [
    insc('a3', 'Carla', 3, '2026-09-01'),
    insc('a1', 'Ana', 1, '2026-09-01', null, ['central']),
    insc('ax', 'Saiu', 9, '2026-09-01', '2026-10-31'),
    insc('an', 'Nova', 5, '2026-11-20'),
    insc('bz', 'Beatriz', null, '2026-09-01'),
    insc('az', 'Alice', null, '2026-09-01'),
  ]

  it('só as inscritas na data, ordenadas por número e depois por nome (sem número no fim)', () => {
    expect(atletasDoEvento(inscricoes, [], '2026-11-10').map(a => a.nome))
      .toEqual(['Ana', 'Carla', 'Alice', 'Beatriz'])
  })

  it('inclui quem saiu, até ao dia da saída', () => {
    expect(atletasDoEvento(inscricoes, [], '2026-10-31').map(a => a.id)).toContain('ax')
  })

  it('junta quem tem presença marcada mesmo sem estar inscrita nesse dia', () => {
    const lista = atletasDoEvento(inscricoes, [{ athlete_id: 'ax' }, { athlete_id: 'zz', athletes: { nome: 'Zé' } }], '2026-11-10')
    expect(lista.find(a => a.id === 'ax')).toMatchObject({ nome: 'Saiu', numero: 9 })
    expect(lista.find(a => a.id === 'zz')).toMatchObject({ nome: 'Zé', numero: null })
  })

  it('não repete uma atleta inscrita que também tem presença', () => {
    const lista = atletasDoEvento(inscricoes, [{ athlete_id: 'a1' }], '2026-11-10')
    expect(lista.filter(a => a.id === 'a1')).toHaveLength(1)
    expect(lista[0]).toEqual({ id: 'a1', nome: 'Ana', numero: 1, posicoes: ['central'] })
  })

  it('sem nome visível, usa um texto de recurso', () => {
    const lista = atletasDoEvento([], [{ athlete_id: 'q', athletes: null }], '2026-11-10')
    expect(lista[0].nome).toBe('Atleta sem inscrição')
  })
})
