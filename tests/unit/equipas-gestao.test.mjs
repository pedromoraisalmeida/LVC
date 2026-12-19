import { describe, expect, it } from 'vitest'
import {
  DESCRICAO_MAX, NOME_MAX, acoesEquipa, epocaAceitaEquipas, equipasVisiveis, hojeLocal,
  mensagemErroEquipa, textoConfirmarArquivar, textoConfirmarDesarquivar,
  validarEquipa,
} from '../../src/equipas/gestao.js'

const ESCALOES = ['minis', 'juvenis', 'seniores_f']

describe('validarEquipa', () => {
  it('aceita e limpa os espaços do nome; descrição vazia passa a null', () => {
    expect(validarEquipa({ nome: '  Juvenis   A ', escalao: 'juvenis', descricao: '  ' }, ESCALOES))
      .toEqual({ ok: true, valores: { nome: 'Juvenis A', escalao: 'juvenis', descricao: null } })
  })

  it('mantém a descrição sem os espaços das pontas', () => {
    expect(validarEquipa({ nome: 'X', escalao: 'minis', descricao: ' treina à 2.ª ' }, ESCALOES).valores.descricao)
      .toBe('treina à 2.ª')
  })

  it('rejeita nome vazio ou só com espaços', () => {
    expect(validarEquipa({ nome: '   ', escalao: 'minis' }, ESCALOES))
      .toEqual({ ok: false, erro: 'Indica o nome da equipa.' })
    expect(validarEquipa({ escalao: 'minis' }, ESCALOES).ok).toBe(false)
  })

  it('rejeita nome ou descrição demasiado longos', () => {
    expect(validarEquipa({ nome: 'a'.repeat(NOME_MAX + 1), escalao: 'minis' }, ESCALOES).ok).toBe(false)
    expect(validarEquipa({ nome: 'a'.repeat(NOME_MAX), escalao: 'minis' }, ESCALOES).ok).toBe(true)
    expect(validarEquipa({ nome: 'X', escalao: 'minis', descricao: 'd'.repeat(DESCRICAO_MAX + 1) }, ESCALOES).ok)
      .toBe(false)
  })

  it('exige um escalão da lista fixa', () => {
    expect(validarEquipa({ nome: 'X', escalao: '' }, ESCALOES))
      .toEqual({ ok: false, erro: 'Escolhe o escalão.' })
    expect(validarEquipa({ nome: 'X', escalao: 'Juvenis' }, ESCALOES))
      .toEqual({ ok: false, erro: 'Escalão desconhecido.' })
  })
})

describe('acoesEquipa', () => {
  it('editar, treinadores e arquivar nas aprovadas e ativas', () => {
    for (const estado of ['aprovada', 'ativa']) {
      expect(acoesEquipa(estado)).toEqual(['editar', 'treinadores', 'arquivar'])
    }
  })

  it('numa proposta pendente: aprovar, recusar (em vez de arquivar), editar e treinadores (3.3)', () => {
    expect(acoesEquipa('pendente')).toEqual(['aprovar', 'recusar', 'editar', 'treinadores'])
  })

  it('só desarquivar numa arquivada', () => {
    expect(acoesEquipa('arquivada')).toEqual(['desarquivar'])
  })
})

describe('equipasVisiveis', () => {
  const equipas = [
    { id: 1, nome: 'Z Juvenis', estado: 'ativa', escalaoOrdem: 6 },
    { id: 2, nome: 'Antiga', estado: 'arquivada', escalaoOrdem: 1 },
    { id: 3, nome: 'Minis', estado: 'aprovada', escalaoOrdem: 2 },
    { id: 4, nome: 'A Juvenis', estado: 'pendente', escalaoOrdem: 6 },
    { id: 5, nome: 'Outra antiga', estado: 'arquivada', escalaoOrdem: 9 },
  ]

  it('sem arquivadas: pendentes primeiro, depois por escalão e nome', () => {
    expect(equipasVisiveis(equipas, false).map(e => e.id)).toEqual([4, 3, 1])
  })

  it('com arquivadas, estas ficam no fim (também ordenadas)', () => {
    expect(equipasVisiveis(equipas, true).map(e => e.id)).toEqual([4, 3, 1, 2, 5])
  })

  it('várias pendentes: ordenadas entre si por escalão e nome', () => {
    const lista = [...equipas, { id: 6, nome: 'B Minis', estado: 'pendente', escalaoOrdem: 2 }]
    expect(equipasVisiveis(lista, false).map(e => e.id)).toEqual([6, 4, 3, 1])
  })

  it('não altera a lista original', () => {
    const copia = [...equipas]
    equipasVisiveis(equipas, true)
    expect(equipas).toEqual(copia)
  })
})

describe('epocaAceitaEquipas', () => {
  const epoca = { data_inicio: '2026-09-01', data_fim: '2027-08-31' }

  it('aceita até ao último dia da época, inclusive', () => {
    expect(epocaAceitaEquipas(epoca, '2026-12-09')).toBe(true)
    expect(epocaAceitaEquipas(epoca, '2027-08-31')).toBe(true)
    expect(epocaAceitaEquipas(epoca, '2027-09-01')).toBe(false)
  })

  it('aceita épocas futuras e recusa sem época', () => {
    expect(epocaAceitaEquipas(epoca, '2026-01-01')).toBe(true)
    expect(epocaAceitaEquipas(undefined, '2026-01-01')).toBe(false)
  })
})

describe('hojeLocal', () => {
  it('usa a data local, com zeros à esquerda', () => {
    expect(hojeLocal(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05')
  })
})

describe('confirmações', () => {
  it('arquivar avisa que os treinadores deixam de ver os contactos dos EE', () => {
    const t = textoConfirmarArquivar('Juvenis A')
    expect(t).toContain('Juvenis A')
    expect(t).toContain('Os treinadores deixam de ver os contactos dos encarregados de educação')
  })

  it('desarquivar explica que fica aprovada', () => {
    expect(textoConfirmarDesarquivar('Juvenis A')).toMatch(/Juvenis A.*aprovada/)
  })
})

describe('mensagemErroEquipa', () => {
  it('nome repetido na época', () => {
    expect(mensagemErroEquipa({
      code: '23505',
      message: 'duplicate key value violates unique constraint "teams_epoca_nome_key"',
    })).toBe('Já existe uma equipa com esse nome nesta época.')
  })

  it('escalão fora da lista', () => {
    expect(mensagemErroEquipa({
      code: '23503',
      message: 'insert or update on table "teams" violates foreign key constraint "teams_escalao_fkey"',
    })).toBe('Escalão desconhecido.')
  })

  it('RLS', () => {
    expect(mensagemErroEquipa({ code: '42501', message: 'new row violates row-level security policy for table "teams"' }))
      .toBe('Sem permissão para alterar esta equipa.')
  })

  it('proposta para uma época que já acabou e motivo demasiado longo (3.3)', () => {
    expect(mensagemErroEquipa({ code: 'P0001', message: 'Só se propõem equipas para a época atual ou para uma época futura.' }))
      .toBe('Só se propõem equipas para a época atual ou para épocas futuras.')
    expect(mensagemErroEquipa({
      code: '23514',
      message: 'new row for relation "teams" violates check constraint "teams_motivo_recusa_check"',
    })).toBe('O motivo tem no máximo 300 caracteres.')
  })

  it('outros erros: a mensagem da base de dados (ex.: dos triggers)', () => {
    expect(mensagemErroEquipa({ code: 'P0001', message: 'Mudança de estado não permitida' }))
      .toBe('Mudança de estado não permitida')
    expect(mensagemErroEquipa(new Error('rede'))).toBe('rede')
    expect(mensagemErroEquipa(null)).toBe('Erro desconhecido.')
  })
})
