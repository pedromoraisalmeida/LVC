import { describe, expect, it } from 'vitest'
import {
  NOTA_CONTACTO_INDISPONIVEL,
  acoesAtleta,
  atletasVisiveis,
  contactoVazio,
  emVigor,
  entradaPorOmissao,
  etiquetasAtleta,
  formatarData,
  linhaAtleta,
  mensagemErroAtleta,
  ordenarAtletas,
  podeApagarAtleta,
  resumoAtletas,
  saidaPorOmissao,
  validarAtleta,
} from '../../src/atletas/gestao.js'

const HOJE = '2026-12-21'
const base = { nome: 'Ana Silva', numero: '', posicoes: [], ano_nascimento: '', entrada_em: HOJE }
const validar = (campos) => validarAtleta({ ...base, ...campos }, { anoAtual: 2026 })

describe('validarAtleta', () => {
  it('limpa espaços e devolve os valores prontos a gravar', () => {
    const r = validar({
      nome: '  Ana   Silva ', numero: ' 7 ', posicoes: ['zona_4', 'distribuidora', 'zona_4'],
      ano_nascimento: '2011', ee_nome: ' Maria ', ee_telefone: '912 345 678', ee_email: ' Maria@Exemplo.PT ',
    })
    expect(r).toEqual({
      ok: true,
      valores: {
        nome: 'Ana Silva', numero: 7, posicoes: ['distribuidora', 'zona_4'], ano_nascimento: 2011, entrada_em: HOJE,
        contacto: { ee_nome: 'Maria', ee_telefone: '912 345 678', ee_email: 'maria@exemplo.pt' },
      },
    })
  })

  it('campos opcionais vazios ficam a null (nunca o texto "null")', () => {
    const r = validar({ ee_nome: '', ee_telefone: '  ', ee_email: undefined })
    expect(r.ok).toBe(true)
    expect(r.valores.numero).toBeNull()
    expect(r.valores.ano_nascimento).toBeNull()
    expect(r.valores.contacto).toEqual({ ee_nome: null, ee_telefone: null, ee_email: null })
  })

  it('aceita a posição universal e ordena-a depois do líbero', () => {
    expect(validar({ posicoes: ['universal', 'libero', 'central'] }).valores.posicoes)
      .toEqual(['central', 'libero', 'universal'])
  })

  it('o número 0 é válido', () => {
    expect(validar({ numero: '0' }).valores.numero).toBe(0)
  })

  it('recusa nome vazio, número inválido, posição desconhecida e ano fora do intervalo', () => {
    expect(validar({ nome: '   ' }).erro).toMatch(/nome/)
    expect(validar({ numero: '-1' }).erro).toMatch(/número/)
    expect(validar({ numero: '7a' }).erro).toMatch(/número/)
    expect(validar({ numero: '1000' }).erro).toMatch(/número/)
    expect(validar({ posicoes: ['ponta'] }).erro).toMatch(/ponta/)
    expect(validar({ ano_nascimento: '2027' }).erro).toMatch(/ano/)
    expect(validar({ ano_nascimento: '11' }).erro).toMatch(/ano/)
  })

  it('exige entrada e não a aceita depois da saída', () => {
    expect(validar({ entrada_em: '' }).erro).toMatch(/entrada/)
    expect(validar({ entrada_em: '2026-12-10', saida_em: '2026-12-01' }).erro).toMatch(/01\/12\/2026/)
    expect(validar({ entrada_em: '2026-12-01', saida_em: '2026-12-01' }).ok).toBe(true)
  })

  it('valida telefone e email do EE', () => {
    expect(validar({ ee_telefone: '12345' }).erro).toMatch(/telefone/)
    expect(validar({ ee_telefone: '+351 912 345 678' }).ok).toBe(true)
    expect(validar({ ee_telefone: '91a345678' }).erro).toMatch(/telefone/)
    expect(validar({ ee_email: 'nao-e-email' }).erro).toMatch(/email/)
  })
})

describe('contactoVazio', () => {
  it('vazio com null, undefined ou só espaços', () => {
    expect(contactoVazio(null)).toBe(true)
    expect(contactoVazio({ ee_nome: ' ', ee_telefone: null })).toBe(true)
    expect(contactoVazio({ ee_email: 'a@b.pt' })).toBe(false)
  })
})

describe('datas', () => {
  const epoca = { data_inicio: '2026-09-01', data_fim: '2027-08-31' }

  it('formatarData', () => {
    expect(formatarData('2026-12-11')).toBe('11/12/2026')
    expect(formatarData(null)).toBe('')
  })

  it('entrada por omissão: hoje dentro da época; início numa época futura; fim numa passada', () => {
    expect(entradaPorOmissao(epoca, HOJE)).toBe(HOJE)
    expect(entradaPorOmissao({ data_inicio: '2027-09-01', data_fim: '2028-08-31' }, HOJE)).toBe('2027-09-01')
    expect(entradaPorOmissao({ data_inicio: '2025-09-01', data_fim: '2026-08-31' }, HOJE)).toBe('2026-08-31')
    expect(entradaPorOmissao(null, HOJE)).toBe(HOJE)
  })

  it('saída por omissão: hoje, mas nunca antes da entrada', () => {
    expect(saidaPorOmissao('2026-09-01', HOJE)).toBe(HOJE)
    expect(saidaPorOmissao('2027-09-01', HOJE)).toBe('2027-09-01')
  })

  it('em vigor: sem saída, ou com saída hoje ou depois', () => {
    expect(emVigor({ saida_em: null }, HOJE)).toBe(true)
    expect(emVigor({ saida_em: HOJE }, HOJE)).toBe(true)
    expect(emVigor({ saida_em: '2026-12-20' }, HOJE)).toBe(false)
  })
})

describe('lista', () => {
  const inscricoes = [
    { athlete_id: 'c', nome: 'Carla', numero: null, posicoes: [], entrada_em: '2026-09-01', saida_em: null },
    { athlete_id: 'b', nome: 'Beatriz', numero: 7, posicoes: ['oposta'], entrada_em: '2026-09-01', saida_em: null },
    { athlete_id: 'a', nome: 'Ágata', numero: null, posicoes: [], entrada_em: '2026-09-01', saida_em: null },
    { athlete_id: 'd', nome: 'Diana', numero: 2, posicoes: [], entrada_em: '2026-09-01', saida_em: '2026-12-11' },
  ]

  it('ordena por número (sem número no fim) e por nome', () => {
    expect(ordenarAtletas(inscricoes).map(i => i.athlete_id)).toEqual(['d', 'b', 'a', 'c'])
  })

  it('esconde as que saíram, a menos que se peça (e mostra-as no fim)', () => {
    expect(atletasVisiveis(inscricoes, false, HOJE).map(i => i.athlete_id)).toEqual(['b', 'a', 'c'])
    expect(atletasVisiveis(inscricoes, true, HOJE).map(i => i.athlete_id)).toEqual(['b', 'a', 'c', 'd'])
  })

  it('resumo', () => {
    expect(resumoAtletas(inscricoes, HOJE)).toBe('3 inscritas · 1 saiu')
    expect(resumoAtletas(inscricoes.slice(0, 1), HOJE)).toBe('1 inscrita')
    expect(resumoAtletas([], HOJE)).toBe('0 inscritas')
  })

  it('ações: treinador só Remover (ou Anular saída); o coordenador tem também Apagar', () => {
    expect(acoesAtleta(inscricoes[1], { coordenador: false })).toEqual(['remover'])
    expect(acoesAtleta(inscricoes[3], { coordenador: false })).toEqual(['anular'])
    expect(acoesAtleta(inscricoes[1], { coordenador: true })).toEqual(['remover', 'apagar'])
  })

  it('a saída marcada para hoje ou para o futuro também se anula (data errada)', () => {
    expect(acoesAtleta({ ...inscricoes[1], saida_em: HOJE }, { coordenador: false })).toEqual(['anular'])
    expect(acoesAtleta({ ...inscricoes[1], saida_em: '2027-01-31' }, { coordenador: true })).toEqual(['anular', 'apagar'])
  })

  it('etiquetas: saída e entrada futura', () => {
    expect(etiquetasAtleta(inscricoes[3], HOJE)).toEqual([{ texto: 'Saiu a 11/12/2026', classe: 'atleta-saida' }])
    expect(etiquetasAtleta({ saida_em: '2026-12-31' }, HOJE)[0].texto).toBe('Sai a 31/12/2026')
    expect(etiquetasAtleta({ entrada_em: '2027-09-01', saida_em: null }, HOJE)[0].texto).toBe('Entra a 01/09/2027')
    expect(etiquetasAtleta(inscricoes[1], HOJE)).toEqual([])
  })

  it('linha: 3 partes na meta, rótulos do escalão, abrir = editar, apagar marcado como perigo', () => {
    const linha = linhaAtleta({ ...inscricoes[1], ano_nascimento: 2011 }, { escalao: 'juvenis', coordenador: true, hoje: HOJE })
    expect(linha.titulo).toBe('Beatriz')
    expect(linha.meta).toEqual(['#7', 'Oposto/a', '2011'])
    expect(linha.abrir).toBe('editAthlete(&quot;b&quot;)')
    expect(linha.acoes.map(a => a.rotulo)).toEqual(['Remover', 'Apagar'])
    expect(linha.acoes[1].perigo).toBe(true)
    const semDados = linhaAtleta(inscricoes[0], { escalao: 'seniores_f', coordenador: false, hoje: HOJE })
    expect(semDados.meta).toEqual(['', '', ''])
    expect(semDados.acoes).toHaveLength(1)
  })
})

describe('podeApagarAtleta', () => {
  it('só sem presenças e sem outras inscrições; senão explica e sugere Remover', () => {
    expect(podeApagarAtleta({ nome: 'Ana', nPresencas: 0, nOutrasInscricoes: 0 })).toEqual({ ok: true })
    const comPresencas = podeApagarAtleta({ nome: 'Ana', nPresencas: 3, nOutrasInscricoes: 0 })
    expect(comPresencas.ok).toBe(false)
    expect(comPresencas.motivo).toMatch(/3 presenças registadas/)
    expect(comPresencas.motivo).toMatch(/«Remover»/)
    expect(podeApagarAtleta({ nome: 'Ana', nPresencas: 1, nOutrasInscricoes: 0 }).motivo).toMatch(/1 presença registada/)
    expect(podeApagarAtleta({ nome: 'Ana', nPresencas: 0, nOutrasInscricoes: 1 }).motivo).toMatch(/noutra equipa/)
  })
})

describe('mensagemErroAtleta', () => {
  it('traduz os erros da base de dados', () => {
    expect(mensagemErroAtleta({ code: '23505', message: 'duplicate key value violates unique constraint "athlete_teams_numero_key"' }, { numero: 7 }))
      .toBe('O número 7 já está atribuído a outra atleta desta equipa.')
    expect(mensagemErroAtleta({ code: '23001', message: 'A atleta X tem presenças registadas e não pode ser apagada.' }))
      .toMatch(/Remover/)
    expect(mensagemErroAtleta({ code: '23514', message: 'violates check constraint "athlete_teams_saida_check"' }))
      .toMatch(/saída/)
    expect(mensagemErroAtleta({ code: '42501', message: 'new row violates row-level security policy' }))
      .toMatch(/permissão/)
    expect(mensagemErroAtleta({ code: 'PGRST202', message: 'Could not find the function public.criar_atleta_inscrita' }))
      .toMatch(/migração/)
    expect(mensagemErroAtleta({ code: 'P0001', message: 'Não se inscrevem atletas numa equipa arquivada.' }))
      .toBe('Não se inscrevem atletas numa equipa arquivada.')
  })

  it('a nota do contacto indisponível existe', () => {
    expect(NOTA_CONTACTO_INDISPONIVEL).toMatch(/encarregado de educação/)
  })
})
