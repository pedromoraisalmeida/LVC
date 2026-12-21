// Testes de src/utilizadores/contas.js (tarefa 2.5).
import { describe, expect, it } from 'vitest'
import {
  acoesPermitidas, chamarAdminUsers, emailDeUsername, mensagemErroLogin, ordenarContas, outroPapel,
  papeisGeriveis,
} from '../../src/utilizadores/contas.js'

const admin = { id: 'a', role: 'super_admin' }
const coord = { id: 'c', role: 'coordenador' }
const treinadorAtivo = { id: 't', role: 'treinador', ativo: true }
const treinadorInativo = { id: 't2', role: 'treinador', ativo: false }
const outroCoord = { id: 'c2', role: 'coordenador', ativo: true }
const outroAdmin = { id: 'a2', role: 'super_admin', ativo: true }

describe('papeisGeriveis', () => {
  it('espelha a função', () => {
    expect(papeisGeriveis('super_admin')).toEqual(['treinador', 'coordenador'])
    expect(papeisGeriveis('coordenador')).toEqual(['treinador'])
    expect(papeisGeriveis('treinador')).toEqual([])
    expect(papeisGeriveis(undefined)).toEqual([])
  })
})

describe('acoesPermitidas', () => {
  it('coordenador gere treinadores, sem Papel', () => {
    expect(acoesPermitidas(coord, treinadorAtivo)).toEqual({ repor: true, desativar: true, reativar: false, papel: false })
    expect(acoesPermitidas(coord, treinadorInativo)).toEqual({ repor: true, desativar: false, reativar: true, papel: false })
  })

  it('coordenador não gere coordenadores nem super_admin', () => {
    expect(Object.values(acoesPermitidas(coord, outroCoord)).some(Boolean)).toBe(false)
    expect(Object.values(acoesPermitidas(coord, outroAdmin)).some(Boolean)).toBe(false)
  })

  it('super_admin gere treinadores e coordenadores, com Papel', () => {
    expect(acoesPermitidas(admin, treinadorAtivo).papel).toBe(true)
    expect(acoesPermitidas(admin, outroCoord)).toEqual({ repor: true, desativar: true, reativar: false, papel: true })
  })

  it('ninguém gere super_admin nem a própria conta', () => {
    expect(Object.values(acoesPermitidas(admin, outroAdmin)).some(Boolean)).toBe(false)
    expect(Object.values(acoesPermitidas(coord, { ...coord, ativo: true })).some(Boolean)).toBe(false)
  })

  it('treinador não tem ações', () => {
    expect(Object.values(acoesPermitidas({ id: 'x', role: 'treinador' }, treinadorAtivo)).some(Boolean)).toBe(false)
  })
})

describe('outroPapel', () => {
  it('troca entre treinador e coordenador', () => {
    expect(outroPapel('treinador')).toBe('coordenador')
    expect(outroPapel('coordenador')).toBe('treinador')
  })
})

describe('emailDeUsername', () => {
  it('converte para minúsculas e tira espaços', () => {
    expect(emailDeUsername('  E2E_Treinador ')).toBe('e2e_treinador@lvc.local')
  })
})

describe('mensagemErroLogin', () => {
  it('conta banida', () => {
    expect(mensagemErroLogin({ code: 'user_banned', message: 'User is banned' }))
      .toBe('Conta desativada. Fala com o coordenador.')
    expect(mensagemErroLogin({ message: 'User is banned' })).toBe('Conta desativada. Fala com o coordenador.')
  })

  it('outros erros mantêm a mensagem', () => {
    expect(mensagemErroLogin({ code: 'invalid_credentials', message: 'Invalid login credentials' }))
      .toBe('Erro: Invalid login credentials')
  })
})

describe('chamarAdminUsers', () => {
  const cliente = (resultado) => {
    const chamadas = []
    return {
      chamadas,
      functions: {
        invoke: async (nome, opcoes) => {
          chamadas.push([nome, opcoes])
          return resultado
        },
      },
    }
  }

  it('devolve o corpo em caso de sucesso', async () => {
    const c = cliente({ data: { ok: true, user_id: 'u' }, error: null })
    await expect(chamarAdminUsers(c, { acao: 'reativar', user_id: 'u' })).resolves.toEqual({ ok: true, user_id: 'u' })
    expect(c.chamadas).toEqual([['admin-users', { body: { acao: 'reativar', user_id: 'u' } }]])
  })

  it('usa a mensagem da função quando a resposta é um erro HTTP', async () => {
    const erro = { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ ok: false, erro: 'Esse username já existe.' }) } }
    await expect(chamarAdminUsers(cliente({ data: null, error: erro }), {})).rejects.toThrow('Esse username já existe.')
  })

  it('mantém a mensagem do supabase-js se o corpo não for JSON', async () => {
    const erro = { message: 'Failed to send a request', context: { json: async () => { throw new Error('x') } } }
    await expect(chamarAdminUsers(cliente({ data: null, error: erro }), {})).rejects.toThrow('Failed to send a request')
  })
})

describe('ordenarContas', () => {
  it('ativas primeiro, depois por email, sem alterar a lista', () => {
    const contas = [
      { email: 'b@lvc.local', ativo: true },
      { email: 'a@lvc.local', ativo: false },
      { email: 'c@lvc.local', ativo: true },
    ]
    expect(ordenarContas(contas).map(c => c.email)).toEqual(['b@lvc.local', 'c@lvc.local', 'a@lvc.local'])
    expect(contas[0].email).toBe('b@lvc.local')
  })
})
