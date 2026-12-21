import { describe, expect, it } from 'vitest'
import {
  candidatosTreinador, contarEquipasPorConta, mensagemErroTreinador, nomeConta, podeGerirTreinadores,
  rotuloFalta, rotuloListaTreinadores, rotuloTreinadoresCurto, textoAvisoDashboard, textoAvisoEquipas, textoConfirmarRetirar,
  textoDepoisDeAdicionar, treinadoresEmFalta, usernameDeEmail,
} from '../../src/equipas/treinadores.js'

describe('nomeConta e usernameDeEmail', () => {
  it('usa o nome; sem nome, o username', () => {
    expect(nomeConta({ nome: ' Ana Silva ', email: 'ana@lvc.local' })).toBe('Ana Silva')
    expect(nomeConta({ nome: '', email: 'ana.silva@lvc.local' })).toBe('ana.silva')
    expect(nomeConta({ nome: null, email: 'X@LVC.LOCAL' })).toBe('X')
    expect(usernameDeEmail(undefined)).toBe('')
  })
})

describe('rotuloListaTreinadores', () => {
  it('lista os nomes com N/2', () => {
    expect(rotuloListaTreinadores([{ nome: 'Ana' }, { nome: 'João' }])).toBe('Treinadores: Ana, João (2/2)')
    expect(rotuloListaTreinadores([{ nome: 'Ana' }])).toBe('Treinadores: Ana (1/2)')
  })

  it('sem treinadores', () => {
    expect(rotuloListaTreinadores([])).toBe('Sem treinadores (0/2)')
    expect(rotuloListaTreinadores(undefined)).toBe('Sem treinadores (0/2)')
  })
})

describe('treinadoresEmFalta e rotuloFalta', () => {
  it('conta nas equipas ativas (A1) e, desde a 3.3, nas aprovadas', () => {
    for (const estado of ['ativa', 'aprovada']) {
      expect(treinadoresEmFalta(estado, 0)).toBe(2)
      expect(treinadoresEmFalta(estado, 1)).toBe(1)
      expect(treinadoresEmFalta(estado, 2)).toBe(0)
    }
    for (const estado of ['pendente', 'arquivada']) {
      expect(treinadoresEmFalta(estado, 0)).toBe(0)
    }
  })

  it('singular e plural', () => {
    expect(rotuloFalta(1)).toBe('⚠️ Falta 1 treinador')
    expect(rotuloFalta(2)).toBe('⚠️ Faltam 2 treinadores')
    expect(rotuloFalta(0)).toBeNull()
  })
})

describe('podeGerirTreinadores', () => {
  it('em todas exceto as arquivadas (pendentes incluídas)', () => {
    expect(podeGerirTreinadores('pendente')).toBe(true)
    expect(podeGerirTreinadores('aprovada')).toBe(true)
    expect(podeGerirTreinadores('ativa')).toBe(true)
    expect(podeGerirTreinadores('arquivada')).toBe(false)
  })
})

describe('avisos', () => {
  it('ecrã Equipas: por ordem de nome, com o número de treinadores', () => {
    expect(textoAvisoEquipas([{ nome: 'Seniores', n_treinadores: 1 }]))
      .toBe('⚠️ 1 equipa ativa sem os 2 treinadores: Seniores (1).')
    expect(textoAvisoEquipas([
      { nome: 'Seniores', n_treinadores: 1 },
      { nome: 'Cadetes', n_treinadores: 0 },
    ])).toBe('⚠️ 2 equipas ativas sem os 2 treinadores: Cadetes (0), Seniores (1).')
    expect(textoAvisoEquipas([])).toBeNull()
    expect(textoAvisoEquipas(null)).toBeNull()
  })

  it('dashboard', () => {
    expect(textoAvisoDashboard(1)).toBe('⚠️ 1 equipa ativa precisa de treinador.')
    expect(textoAvisoDashboard(3)).toBe('⚠️ 3 equipas ativas precisam de treinador.')
    expect(textoAvisoDashboard(0)).toBeNull()
  })

  it('dashboard com equipas aprovadas sem os 2 treinadores (3.3)', () => {
    expect(textoAvisoDashboard(0, 0)).toBeNull()
    expect(textoAvisoDashboard(0, 1)).toBe('⚠️ 1 equipa aprovada precisa de treinador para ficar ativa.')
    expect(textoAvisoDashboard(0, 2)).toBe('⚠️ 2 equipas aprovadas precisam de treinador para ficar ativas.')
    expect(textoAvisoDashboard(1, 1)).toBe('⚠️ 2 equipas precisam de treinador: 1 ativa e 1 aprovada.')
    expect(textoAvisoDashboard(2, 3)).toBe('⚠️ 5 equipas precisam de treinador: 2 ativas e 3 aprovadas.')
  })
})

describe('candidatosTreinador', () => {
  const contas = [
    { id: 'z', email: 'zeca@lvc.local', nome: 'Zeca', role: 'treinador', ativo: true },
    { id: 'a', email: 'ana@lvc.local', nome: 'Ana', role: 'coordenador', ativo: true },
    { id: 'i', email: 'ines@lvc.local', nome: 'Inês', role: 'treinador', ativo: false },
    { id: 's', email: 'admin@lvc.local', nome: 'Admin', role: 'super_admin', ativo: true },
    { id: 'j', email: 'joao@lvc.local', nome: 'João', role: 'treinador', ativo: true },
  ]

  it('só contas ativas de treinador ou coordenador que não estão na equipa, por nome', () => {
    const r = candidatosTreinador(contas, ['j'], new Map([['a', 1], ['z', 2]]))
    expect(r).toEqual([
      { id: 'a', rotulo: 'Ana (ana) · 1 equipa' },
      { id: 'z', rotulo: 'Zeca (zeca) · 2 equipas' },
    ])
  })

  it('sem contagem: 0 equipas', () => {
    expect(candidatosTreinador(contas, [])[1]).toEqual({ id: 'j', rotulo: 'João (joao) · 0 equipas' })
  })
})

describe('contarEquipasPorConta', () => {
  it('conta só as equipas não arquivadas', () => {
    const c = contarEquipasPorConta([
      { estado: 'ativa', treinadores: [{ id: 'a' }, { id: 'b' }] },
      { estado: 'pendente', treinadores: [{ id: 'a' }] },
      { estado: 'arquivada', treinadores: [{ id: 'a' }, { id: 'b' }] },
    ])
    expect(c.get('a')).toBe(2)
    expect(c.get('b')).toBe(1)
  })
})

describe('textoConfirmarRetirar', () => {
  it('equipa ativa com 2: avisa que fica só com 1 e aparece no aviso', () => {
    const t = textoConfirmarRetirar('Ana', { nome: 'Juvenis', estado: 'ativa', treinadores: [{}, {}] })
    expect(t).toMatch(/^Retirar Ana dos treinadores de Juvenis\?/)
    expect(t).toMatch(/continua ativa, mas fica só com 1 treinador/)
  })

  it('equipa ativa com 1: fica sem treinadores', () => {
    expect(textoConfirmarRetirar('Ana', { nome: 'J', estado: 'ativa', treinadores: [{}] }))
      .toMatch(/fica sem treinadores/)
  })

  it('equipa aprovada ou pendente: só a pergunta', () => {
    for (const estado of ['aprovada', 'pendente']) {
      expect(textoConfirmarRetirar('Ana', { nome: 'J', estado, treinadores: [{}, {}] }))
        .toBe('Retirar Ana dos treinadores de J?')
    }
  })
})

describe('textoDepoisDeAdicionar', () => {
  it('diz quando a equipa passou a ativa', () => {
    expect(textoDepoisDeAdicionar('Ana', 'J', 'aprovada', 'ativa')).toBe('Ana passou a treinar J. A equipa passou a ativa.')
    expect(textoDepoisDeAdicionar('Ana', 'J', 'aprovada', 'aprovada')).toBe('Ana passou a treinar J.')
    expect(textoDepoisDeAdicionar('Ana', 'J', 'ativa', 'ativa')).toBe('Ana passou a treinar J.')
  })
})

describe('mensagemErroTreinador', () => {
  it('traduz os erros dos triggers', () => {
    expect(mensagemErroTreinador({ message: 'A equipa já tem 2 treinadores.' }))
      .toBe('A equipa já tem 2 treinadores: retira um para trocar.')
    expect(mensagemErroTreinador({ message: 'Não se associam treinadores a uma equipa arquivada.' }))
      .toBe('Não se associam treinadores a uma equipa arquivada.')
    expect(mensagemErroTreinador({ message: 'Só contas ativas de treinador ou coordenador podem treinar uma equipa.' }))
      .toMatch(/^Só contas ativas/)
  })

  it('repetido e sem permissão', () => {
    expect(mensagemErroTreinador({ code: '23505', message: 'duplicate key value violates unique constraint "team_coaches_pkey"' }))
      .toBe('Essa conta já treina esta equipa.')
    expect(mensagemErroTreinador({ code: '42501', message: 'new row violates row-level security policy' }))
      .toBe('Sem permissão para alterar os treinadores desta equipa.')
  })

  it('outros erros passam tal como vêm', () => {
    expect(mensagemErroTreinador(new Error('falhou'))).toBe('falhou')
    expect(mensagemErroTreinador(null)).toBe('Erro desconhecido.')
  })
})

describe('rotuloTreinadoresCurto', () => {
  it('só os nomes, ou "Sem treinadores"', () => {
    expect(rotuloTreinadoresCurto([{ nome: 'Ana' }, { nome: 'João' }])).toBe('Ana, João')
    expect(rotuloTreinadoresCurto([])).toBe('Sem treinadores')
    expect(rotuloTreinadoresCurto(undefined)).toBe('Sem treinadores')
  })
})
