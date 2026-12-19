import { describe, expect, it } from 'vitest'
import { etiquetaEstado, ordenarEquipas, papelNaEquipa, rotuloEstado } from '../../src/equipas/estados.js'

describe('rotuloEstado', () => {
  it('dá o rótulo dos 4 estados', () => {
    expect(['pendente', 'aprovada', 'ativa', 'arquivada'].map(rotuloEstado))
      .toEqual(['Pendente', 'Aprovada', 'Ativa', 'Arquivada'])
  })

  it('devolve o próprio valor se for desconhecido, e vazio se faltar', () => {
    expect(rotuloEstado('outro')).toBe('outro')
    expect(rotuloEstado(undefined)).toBe('')
  })
})

describe('papelNaEquipa', () => {
  const treino = new Set(['e1'])

  it('Treinador quando está em team_coaches, seja qual for o papel global', () => {
    expect(papelNaEquipa('e1', treino, 'treinador')).toBe('Treinador')
    expect(papelNaEquipa('e1', treino, 'coordenador')).toBe('Treinador')
  })

  it('Coordenação para coordenador e super_admin nas equipas que não treinam', () => {
    expect(papelNaEquipa('e2', treino, 'coordenador')).toBe('Coordenação')
    expect(papelNaEquipa('e2', treino, 'super_admin')).toBe('Coordenação')
  })

  it('Proposta para um treinador numa equipa que vê sem a treinar', () => {
    expect(papelNaEquipa('e2', treino, 'treinador')).toBe('Proposta')
  })
})

describe('ordenarEquipas', () => {
  it('ordena por ordem do escalão e depois por nome, sem mexer na lista original', () => {
    const lista = [
      { nome: 'Seniores', escalaoOrdem: 9 },
      { nome: 'Juvenis B', escalaoOrdem: 6 },
      { nome: 'Juvenis A', escalaoOrdem: 6 },
      { nome: 'Sem escalão' },
      { nome: 'Minis', escalaoOrdem: 3 },
    ]
    expect(ordenarEquipas(lista).map(e => e.nome))
      .toEqual(['Minis', 'Juvenis A', 'Juvenis B', 'Seniores', 'Sem escalão'])
    expect(lista[0].nome).toBe('Seniores')
  })

  it('compara nomes com acentos à portuguesa', () => {
    // Por código Unicode, "Á" viria depois de "Z".
    const lista = [{ nome: 'Zeta', escalaoOrdem: 1 }, { nome: 'Águias', escalaoOrdem: 1 }]
    expect(ordenarEquipas(lista).map(e => e.nome)).toEqual(['Águias', 'Zeta'])
  })
})

describe('etiquetaEstado', () => {
  it('rótulo e classe do estado, para as listas compactas', () => {
    expect(etiquetaEstado('pendente')).toEqual({ texto: 'Pendente', classe: 'estado-pendente' })
    expect(etiquetaEstado('ativa')).toEqual({ texto: 'Ativa', classe: 'estado-ativa' })
  })
})
