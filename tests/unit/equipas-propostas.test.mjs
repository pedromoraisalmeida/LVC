import { describe, expect, it } from 'vitest'
import {
  ESCOLHER_DEPOIS, MOTIVO_MAX, epocaPorOmissao, epocasParaProposta, formatarData, mensagemErroProposta,
  propostasParaMostrar, resumoParaCoordenador, rotuloProposta, rotuloRecusa, textoAvisoAprovadas,
  textoAvisoPropostas, textoAvisoPropostasEpoca, textoDepoisDeAprovar, validarMotivo, validarSegundoTreinador,
} from '../../src/equipas/propostas.js'

describe('validarMotivo', () => {
  it('obrigatório: vazio ou só espaços é rejeitado', () => {
    expect(validarMotivo('').ok).toBe(false)
    expect(validarMotivo('   ').ok).toBe(false)
    expect(validarMotivo(null).ok).toBe(false)
    expect(validarMotivo('').erro).toMatch(/motivo/)
  })

  it('apara e aceita até ao máximo', () => {
    expect(validarMotivo('  Já há minis.  ')).toEqual({ ok: true, valor: 'Já há minis.' })
    expect(validarMotivo('x'.repeat(MOTIVO_MAX)).ok).toBe(true)
    expect(validarMotivo('x'.repeat(MOTIVO_MAX + 1)).ok).toBe(false)
  })
})

describe('validarSegundoTreinador', () => {
  it('uma conta, "Escolher depois" ou nada escolhido', () => {
    expect(validarSegundoTreinador('abc')).toEqual({ ok: true, userId: 'abc' })
    expect(validarSegundoTreinador(ESCOLHER_DEPOIS)).toEqual({ ok: true, userId: null })
    expect(validarSegundoTreinador('').ok).toBe(false)
  })
})

describe('épocas para propor', () => {
  const epocas = [
    { id: 'f', nome: '2027/28', data_inicio: '2027-09-01', data_fim: '2028-08-31', atual: false },
    { id: 'a', nome: '2026/27', data_inicio: '2026-09-01', data_fim: '2027-08-31', atual: true },
    { id: 'p', nome: '2025/26', data_inicio: '2025-09-01', data_fim: '2026-08-31', atual: false },
  ]

  it('só a atual e as futuras (nunca passadas), da mais antiga para a mais recente', () => {
    expect(epocasParaProposta(epocas, '2026-12-09').map(e => e.id)).toEqual(['a', 'f'])
    // o último dia ainda conta
    expect(epocasParaProposta(epocas, '2026-08-31').map(e => e.id)).toEqual(['p', 'a', 'f'])
    expect(epocasParaProposta([], '2026-12-09')).toEqual([])
  })

  it('por omissão a atual; senão a primeira', () => {
    expect(epocaPorOmissao(epocasParaProposta(epocas, '2026-12-09')).id).toBe('a')
    expect(epocaPorOmissao([epocas[0]]).id).toBe('f')
    expect(epocaPorOmissao([])).toBeNull()
  })
})

describe('datas e rótulos', () => {
  it('formatarData: data e timestamp; inválido dá vazio', () => {
    expect(formatarData('2026-12-09')).toBe('09/12/2026')
    expect(formatarData('2026-03-05T12:00:00')).toBe('05/03/2026')
    expect(formatarData(null)).toBe('')
    expect(formatarData('xpto')).toBe('')
  })

  it('rotuloProposta', () => {
    expect(rotuloProposta('Ana Silva', '2026-12-09')).toBe('Proposta por Ana Silva a 09/12/2026')
    expect(rotuloProposta(null, '2026-12-09')).toBe('Proposta a 09/12/2026')
    expect(rotuloProposta('Ana', null)).toBe('Proposta por Ana')
  })

  it('rotuloRecusa: com e sem motivo', () => {
    expect(rotuloRecusa('2026-12-09', 'Já há minis.')).toBe('Recusada a 09/12/2026: Já há minis.')
    expect(rotuloRecusa('2026-12-09', null)).toBe('Recusada a 09/12/2026.')
  })
})

describe('resumoParaCoordenador', () => {
  const equipas = [
    { id: 1, estado: 'pendente', epoca_id: 'f', criado_em: '2026-12-08T10:00:00Z' },
    { id: 2, estado: 'pendente', epoca_id: 'a', criado_em: '2026-12-01T10:00:00Z' },
    { id: 3, estado: 'aprovada', epoca_id: 'a', nTreinadores: 1 },
    { id: 4, estado: 'aprovada', epoca_id: 'a', nTreinadores: 2 },
    { id: 5, estado: 'aprovada', epoca_id: 'f', nTreinadores: 0 },
  ]

  it('pendentes da mais antiga; época da mais antiga; aprovadas da época atual com menos de 2', () => {
    const r = resumoParaCoordenador(equipas, 'a')
    expect(r.pendentes.map(e => e.id)).toEqual([2, 1])
    expect(r.epocaPropostas).toBe('a')
    expect(r.aprovadasSemTreinadores.map(e => e.id)).toEqual([3])
  })

  it('sem nada', () => {
    expect(resumoParaCoordenador([], 'a')).toEqual({ pendentes: [], epocaPropostas: null, aprovadasSemTreinadores: [] })
  })
})

describe('avisos', () => {
  it('textoAvisoPropostas', () => {
    expect(textoAvisoPropostas(0)).toBeNull()
    expect(textoAvisoPropostas(1)).toBe('📝 1 proposta de equipa por aprovar.')
    expect(textoAvisoPropostas(2)).toBe('📝 2 propostas de equipa por aprovar.')
  })

  it('textoAvisoPropostasEpoca: nesta época e noutras', () => {
    expect(textoAvisoPropostasEpoca([], 0)).toBeNull()
    expect(textoAvisoPropostasEpoca(['Minis B'], 0)).toBe('📝 1 proposta por aprovar nesta época: Minis B.')
    expect(textoAvisoPropostasEpoca(['Minis B', 'Infantis'], 1))
      .toBe('📝 2 propostas por aprovar nesta época: Infantis, Minis B. Há 1 proposta noutra época.')
    expect(textoAvisoPropostasEpoca([], 3)).toBe('📝 Há 3 propostas noutras épocas.')
  })

  it('textoAvisoAprovadas: só aprovadas com menos de 2', () => {
    expect(textoAvisoAprovadas([{ nome: 'X', estado: 'ativa', nTreinadores: 0 }])).toBeNull()
    expect(textoAvisoAprovadas([
      { nome: 'Minis', estado: 'aprovada', nTreinadores: 1 },
      { nome: 'Cheia', estado: 'aprovada', nTreinadores: 2 },
    ])).toBe('⚠️ 1 equipa aprovada sem os 2 treinadores (só passa a ativa com 2): Minis (1).')
    expect(textoAvisoAprovadas([
      { nome: 'B', estado: 'aprovada', nTreinadores: 0 },
      { nome: 'A', estado: 'aprovada', nTreinadores: 1 },
    ])).toBe('⚠️ 2 equipas aprovadas sem os 2 treinadores (só passam a ativas com 2): A (1), B (0).')
  })

  it('textoDepoisDeAprovar', () => {
    expect(textoDepoisDeAprovar('Minis', 'ativa', 2)).toBe('Proposta Minis aprovada: a equipa está ativa.')
    expect(textoDepoisDeAprovar('Minis', 'aprovada', 1)).toBe('Proposta Minis aprovada: falta 1 treinador para ficar ativa.')
    expect(textoDepoisDeAprovar('Minis', 'aprovada', 0)).toBe('Proposta Minis aprovada: faltam 2 treinadores para ficar ativa.')
  })
})

describe('propostasParaMostrar', () => {
  const propostas = [
    { id: 1, nome: 'Atual pendente', estado: 'pendente', epoca_id: 'a', epocaInicio: '2026-09-01' },
    { id: 2, nome: 'Futura pendente', estado: 'pendente', epoca_id: 'f', epocaInicio: '2027-09-01' },
    { id: 3, nome: 'Recusada', estado: 'arquivada', recusada_em: '2026-12-01', epoca_id: 'a', epocaInicio: '2026-09-01' },
    { id: 4, nome: 'Arquivada sem recusa', estado: 'arquivada', recusada_em: null, epoca_id: 'a', epocaInicio: '2026-09-01' },
  ]

  it('pendentes de outras épocas e recusadas; a pendente da época atual já está nos cartões', () => {
    expect(propostasParaMostrar(propostas, 'a').map(p => p.id)).toEqual([3, 2])
  })
})

describe('mensagemErroProposta', () => {
  it('só trata os erros da proposta e da recusa', () => {
    expect(mensagemErroProposta({ message: 'Só se propõem equipas para a época atual ou para uma época futura.' }))
      .toMatch(/época atual/)
    expect(mensagemErroProposta({ code: '23514', message: 'teams_motivo_recusa_check' })).toMatch(/300/)
    expect(mensagemErroProposta({ code: '23505', message: 'teams_epoca_nome_key' })).toBeNull()
  })
})
