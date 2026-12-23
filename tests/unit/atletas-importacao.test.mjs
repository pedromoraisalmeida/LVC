import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLUNAS,
  MAX_LINHAS,
  aImportar,
  bloqueioDuplicada,
  classificarLinhas,
  contarItens,
  linhaImportacao,
  descodificar,
  detetarSeparador,
  lerCsv,
  lerFicheiro,
  lerPosicoes,
  mapearCabecalho,
  mesmaPessoa,
  modeloCsv,
  notaLeitura,
  textoExistente,
} from '../../src/atletas/importacao.js'

const fixture = (nome) => new Uint8Array(readFileSync(new URL(`../fixtures/importacao/${nome}`, import.meta.url)))
const bytes = (texto) => new TextEncoder().encode(texto)
const contexto = (extra = {}) => ({
  anoAtual: 2026,
  entradaEm: '2026-12-23',
  numerosOcupados: new Set(),
  pessoas: [],
  ...extra,
})
const classificarTexto = (texto, extra) => {
  const lido = lerFicheiro(bytes(texto))
  expect(lido.ok).toBe(true)
  return classificarLinhas(lido.linhas, contexto(extra))
}

describe('descodificar', () => {
  it('UTF-8 com BOM: tira o BOM', () => {
    const { texto, codificacao } = descodificar(fixture('excel-pt.csv'))
    expect(codificacao).toBe('utf-8')
    expect(texto.startsWith('Nome;')).toBe(true)
    expect(texto).toContain('Inês Conceição')
  })

  it('UTF-8 sem BOM', () => {
    expect(descodificar(bytes('Nome\nAna')).texto).toBe('Nome\nAna')
  })

  it('um ficheiro que não é UTF-8 válido é lido como Windows-1252', () => {
    const { texto, codificacao } = descodificar(fixture('windows-1252.csv'))
    expect(codificacao).toBe('windows-1252')
    expect(texto).toContain('Inês Conceição;2012;7;Líbero')
  })
})

describe('detetarSeparador', () => {
  it('ponto e vírgula (Excel em português)', () => {
    expect(detetarSeparador('Nome;Ano;Número\nAna;2012;7')).toBe(';')
  })

  it('vírgula', () => {
    expect(detetarSeparador('nome,ano,numero\n')).toBe(',')
  })

  it('só conta a primeira linha e ignora o que está entre aspas', () => {
    expect(detetarSeparador('"a,b,c";d\n1,2,3,4,5')).toBe(';')
  })

  it('uma só coluna: ponto e vírgula', () => {
    expect(detetarSeparador('Nome\nAna')).toBe(';')
  })
})

describe('lerCsv', () => {
  it('aspas, aspas duplicadas, separador e quebras de linha dentro de aspas', () => {
    const linhas = lerCsv('a;b\n"x;y";"diz ""olá"""\n"várias\nlinhas";z\n', ';')
    expect(linhas).toEqual([
      { linha: 1, campos: ['a', 'b'] },
      { linha: 2, campos: ['x;y', 'diz "olá"'] },
      { linha: 3, campos: ['várias\nlinhas', 'z'] },
    ])
  })

  it('\\r\\n e \\r, linhas vazias ignoradas mas contadas, última linha sem fim de linha', () => {
    const linhas = lerCsv('a;b\r\n\r\n;\r\nc;d\re;f', ';')
    expect(linhas).toEqual([
      { linha: 1, campos: ['a', 'b'] },
      { linha: 4, campos: ['c', 'd'] },
      { linha: 5, campos: ['e', 'f'] },
    ])
  })

  it('a linha seguinte a um campo com quebra de linha tem o número certo', () => {
    const linhas = lerCsv('a\n"b\r\nc"\nd', ';')
    expect(linhas.map(l => l.linha)).toEqual([1, 2, 4])
  })
})

describe('mapearCabecalho', () => {
  it('reconhece as colunas sem maiúsculas nem acentos, por qualquer ordem', () => {
    expect(mapearCabecalho(['NUMERO', 'nome', 'Posicoes', ' Ano de Nascimento ', 'email do ee'])).toEqual({
      ok: true,
      indices: { numero: 0, nome: 1, posicoes: 2, ano_nascimento: 3, ee_email: 4 },
    })
  })

  it('aceita os títulos do modelo', () => {
    const r = mapearCabecalho(COLUNAS.map(c => c.titulo))
    expect(r.ok).toBe(true)
    expect(Object.keys(r.indices)).toEqual(COLUNAS.map(c => c.campo))
  })

  it('colunas vazias no fim são ignoradas', () => {
    expect(mapearCabecalho(['Nome', '', ''])).toEqual({ ok: true, indices: { nome: 0 } })
  })

  it('erros: sem nome, coluna desconhecida, coluna repetida', () => {
    expect(mapearCabecalho(['Ano', 'Número'])).toMatchObject({ ok: false, erro: expect.stringContaining('Falta a coluna «Nome»') })
    expect(mapearCabecalho(['Nome', 'Clube'])).toMatchObject({ ok: false, erro: expect.stringContaining('Coluna desconhecida: «Clube»') })
    expect(mapearCabecalho(['Nome', 'Ano', 'ano de nascimento'])).toMatchObject({ ok: false, erro: expect.stringContaining('mais do que uma vez') })
  })
})

describe('lerFicheiro', () => {
  it('ficheiro do Excel em português (BOM, ;, \\r\\n, linha vazia)', () => {
    const r = lerFicheiro(fixture('excel-pt.csv'))
    expect(r).toMatchObject({ ok: true, codificacao: 'utf-8', separador: ';' })
    expect(r.linhas).toHaveLength(2)
    expect(r.linhas[0]).toEqual({
      linha: 2,
      campos: {
        nome: 'Inês Conceição', ano_nascimento: '2012', numero: '7', posicoes: 'Central / Zona 4',
        ee_nome: 'Maria Conceição', ee_telefone: '912 345 678', ee_email: 'Maria@Exemplo.pt',
      },
    })
  })

  it('ficheiro com vírgulas e aspas', () => {
    const r = lerFicheiro(fixture('virgulas.csv'))
    expect(r).toMatchObject({ ok: true, separador: ',' })
    expect(r.linhas.map(l => l.campos.nome)).toEqual(['Silva, Ana', 'Beatriz "Bia" Lopes', 'Carla\nDias'])
    expect(r.linhas[0].campos.posicoes).toBe('Oposta, Líbero')
    expect(r.linhas.map(l => l.linha)).toEqual([2, 3, 4])
  })

  it('ficheiro em Windows-1252', () => {
    const r = lerFicheiro(fixture('windows-1252.csv'))
    expect(r).toMatchObject({ ok: true, codificacao: 'windows-1252' })
    expect(r.linhas[0].campos).toEqual({ nome: 'Inês Conceição', ano_nascimento: '2012', numero: '7', posicoes: 'Líbero' })
  })

  it('erros do ficheiro todo', () => {
    expect(lerFicheiro(bytes(''))).toMatchObject({ ok: false, erro: 'O ficheiro está vazio.' })
    expect(lerFicheiro(bytes('\uFEFF\r\n'))).toMatchObject({ ok: false, erro: 'O ficheiro está vazio.' })
    expect(lerFicheiro(bytes('Nome;Ano\r\n'))).toMatchObject({ ok: false, erro: expect.stringContaining('não há atletas') })
    expect(lerFicheiro(bytes('Atleta;Clube\nAna;LVC'))).toMatchObject({ ok: false, erro: expect.stringContaining('«Clube»') })
    expect(lerFicheiro(new Uint8Array(1_000_001))).toMatchObject({ ok: false, erro: expect.stringContaining('1 MB') })
    const muitas = `Nome\n${Array.from({ length: MAX_LINHAS + 1 }, (_, i) => `Atleta ${i}`).join('\n')}`
    expect(lerFicheiro(bytes(muitas))).toMatchObject({ ok: false, erro: expect.stringContaining(`máximo por importação é ${MAX_LINHAS}`) })
  })

  it('o modelo lê-se sem erros de colunas (mas não tem atletas)', () => {
    const modelo = modeloCsv()
    expect(modelo.startsWith('\uFEFFNome;Ano de nascimento;Número;Posições;')).toBe(true)
    expect(lerFicheiro(bytes(modelo))).toMatchObject({ ok: false, erro: expect.stringContaining('não há atletas') })
  })
})

describe('lerPosicoes', () => {
  it('códigos e rótulos, sem acentos nem maiúsculas, separados por / , ; +', () => {
    expect(lerPosicoes('Central / zona 4')).toEqual({ codigos: ['central', 'zona_4'], desconhecidas: [] })
    expect(lerPosicoes('LIBERO, Oposto + universal; Z4')).toEqual({ codigos: ['libero', 'oposta', 'universal', 'zona_4'], desconhecidas: [] })
    expect(lerPosicoes('distribuidora/oposta')).toEqual({ codigos: ['distribuidora', 'oposta'], desconhecidas: [] })
    expect(lerPosicoes('zona_4')).toEqual({ codigos: ['zona_4'], desconhecidas: [] })
  })

  it('rótulos neutros com "/a" e "/o"', () => {
    expect(lerPosicoes('Distribuidor/a')).toEqual({ codigos: ['distribuidora'], desconhecidas: [] })
    expect(lerPosicoes('Oposto/a / Central')).toEqual({ codigos: ['oposta', 'central'], desconhecidas: [] })
  })

  it('vazio e desconhecidas', () => {
    expect(lerPosicoes('')).toEqual({ codigos: [], desconhecidas: [] })
    expect(lerPosicoes(' / ')).toEqual({ codigos: [], desconhecidas: [] })
    expect(lerPosicoes('Central / Ponta')).toEqual({ codigos: ['central'], desconhecidas: ['Ponta'] })
  })
})

describe('mesmaPessoa', () => {
  it('mesmo nome sem acentos, maiúsculas nem espaços a mais, e mesmo ano', () => {
    expect(mesmaPessoa({ nome: 'Inês  Conceição', ano_nascimento: 2012 }, { nome: 'ines conceicao', ano_nascimento: '2012' })).toBe(true)
    expect(mesmaPessoa({ nome: 'Inês Conceição', ano_nascimento: 2012 }, { nome: 'Inês Conceição', ano_nascimento: 2013 })).toBe(false)
    expect(mesmaPessoa({ nome: 'Inês', ano_nascimento: 2012 }, { nome: 'Inês Conceição', ano_nascimento: 2012 })).toBe(false)
  })

  it('sem ano de um dos lados: conta como possível duplicada', () => {
    expect(mesmaPessoa({ nome: 'Ana', ano_nascimento: null }, { nome: 'Ana', ano_nascimento: 2012 })).toBe(true)
    expect(mesmaPessoa({ nome: 'Ana', ano_nascimento: 2012 }, { nome: 'Ana', ano_nascimento: null })).toBe(true)
  })
})

describe('classificarLinhas', () => {
  it('linhas válidas: novas, com os valores prontos a gravar', () => {
    const lido = lerFicheiro(fixture('excel-pt.csv'))
    const itens = classificarLinhas(lido.linhas, contexto())
    expect(itens.map(i => i.estado)).toEqual(['nova', 'nova'])
    expect(itens[0].valores).toEqual({
      nome: 'Inês Conceição',
      numero: 7,
      posicoes: ['central', 'zona_4'],
      ano_nascimento: 2012,
      entrada_em: '2026-12-23',
      contacto: { ee_nome: 'Maria Conceição', ee_telefone: '912 345 678', ee_email: 'maria@exemplo.pt' },
    })
    expect(itens[1].valores).toMatchObject({ nome: 'João André', numero: null, posicoes: ['distribuidora'] })
    expect(itens[1].valores.contacto).toEqual({ ee_nome: null, ee_telefone: null, ee_email: null })
  })

  it('erros: validação, posição, número ocupado e número repetido; duplicada no ficheiro', () => {
    const lido = lerFicheiro(fixture('erros.csv'))
    const itens = classificarLinhas(lido.linhas, contexto({ numerosOcupados: new Set([9]) }))
    expect(itens.map(i => [i.linha, i.nome, i.estado])).toEqual([
      [2, 'Ana Sousa', 'nova'],
      [3, '(sem nome)', 'erro'],
      [4, 'Beatriz Lopes', 'erro'],
      [5, 'Carla Dias', 'erro'],
      [6, 'Diana Reis', 'erro'],
      [7, 'Eva Matos', 'erro'],
      [8, 'ana sousa', 'duplicada'],
    ])
    expect(itens[1].erro).toBe('Indica o nome da atleta.')
    expect(itens[2].erro).toContain('ano de nascimento')
    expect(itens[3].erro).toBe('Posição desconhecida: Ponta.')
    expect(itens[4].erro).toBe('O número 7 está repetido no ficheiro (linha 2).')
    expect(itens[5].erro).toContain('telefone do EE')
    expect(itens[6].duplicadaDe).toBe('Repetida no ficheiro (linha 2).')
    expect(contarItens(itens)).toEqual({ novas: 1, duplicadas: 1, erros: 5 })
  })

  it('número já atribuído na equipa', () => {
    const itens = classificarTexto('Nome;Número\nAna;9\nBia;10', { numerosOcupados: new Set([9]) })
    expect(itens.map(i => i.estado)).toEqual(['erro', 'nova'])
    expect(itens[0].erro).toBe('O número 9 já está atribuído a outra atleta desta equipa.')
  })

  it('duplicada de uma atleta existente, com as equipas onde está', () => {
    const pessoas = [
      { nome: 'Beatriz Lopes', ano_nascimento: 2012, nestaEquipa: true, equipas: ['Infantis B (2025/26)'] },
      { nome: 'Carla Dias', ano_nascimento: 2012, equipas: [] },
    ]
    const itens = classificarTexto('Nome;Ano\nbeatriz lopes;2012\nCarla Dias;2012\nCarla Dias;2013', { pessoas })
    expect(itens.map(i => i.estado)).toEqual(['duplicada', 'duplicada', 'nova'])
    expect(itens[0].duplicadaDe).toBe('Já está nesta equipa e em Infantis B (2025/26).')
    expect(itens[1].duplicadaDe).toBe('Já existe (sem equipa).')
  })

  it('voltar a importar o mesmo ficheiro: as já criadas aparecem como duplicadas, não como erro de número', () => {
    const pessoas = [{ nome: 'Ana', ano_nascimento: 2012, nestaEquipa: true, equipas: [] }]
    const itens = classificarTexto('Nome;Ano;Número\nAna;2012;7', { pessoas, numerosOcupados: new Set([7]) })
    expect(itens[0]).toMatchObject({ estado: 'duplicada', numeroOcupado: true })
  })
})

describe('aImportar e bloqueioDuplicada', () => {
  const pessoas = [
    { nome: 'Ana', ano_nascimento: 2012, equipas: ['Infantis A (2026/27)'] },
    { nome: 'Bia', ano_nascimento: 2012, nestaEquipa: true, equipas: [] },
  ]
  const itens = classificarTexto(
    'Nome;Ano;Número\nAna;2012;4\nBia;2012;7\nCarla;2012;4\nDiana;2012;\nAna;2012;',
    { pessoas, numerosOcupados: new Set([7]) },
  )

  it('por omissão só as novas; as duplicadas escolhidas entram pela ordem do ficheiro', () => {
    expect(itens.map(i => i.estado)).toEqual(['duplicada', 'duplicada', 'nova', 'nova', 'duplicada'])
    expect(aImportar(itens, new Set()).map(i => i.linha)).toEqual([4, 5])
    expect(aImportar(itens, new Set([6, 2])).map(i => i.linha)).toEqual([2, 4, 5, 6])
  })

  it('não se importa uma duplicada com o número ocupado ou já usado por outra linha', () => {
    expect(bloqueioDuplicada(itens[1], itens, new Set())).toBe('O número 7 já está atribuído a outra atleta desta equipa.')
    expect(bloqueioDuplicada(itens[0], itens, new Set())).toBe('O número 4 já vai ser usado pela linha 4.')
    expect(bloqueioDuplicada(itens[4], itens, new Set())).toBeNull()
    expect(bloqueioDuplicada(itens[2], itens, new Set())).toBeNull()
  })
})

describe('textoExistente', () => {
  it('nesta equipa, noutras, nas duas, sem equipa', () => {
    expect(textoExistente({ nestaEquipa: true, equipas: [] })).toBe('Já está nesta equipa.')
    expect(textoExistente({ nestaEquipa: false, equipas: ['Minis A (2026/27)', 'Iniciados (2025/26)'] }))
      .toBe('Já existe em Minis A (2026/27), Iniciados (2025/26).')
    expect(textoExistente({ nestaEquipa: true, equipas: ['Juniores (2026/27)'] })).toBe('Já está nesta equipa e em Juniores (2026/27).')
    expect(textoExistente({ equipas: [] })).toBe('Já existe (sem equipa).')
  })
})

describe('notaLeitura', () => {
  it('separador e aviso do Windows-1252', () => {
    expect(notaLeitura({ codificacao: 'utf-8', separador: ';' })).toBe('Separado por ponto e vírgula.')
    expect(notaLeitura({ codificacao: 'windows-1252', separador: ',' })).toContain('Windows-1252, separado por vírgula')
  })
})

describe('linhaImportacao', () => {
  const pessoas = [{ nome: 'Bia', ano_nascimento: 2012, equipas: ['Infantis B (2025/26)'] }]
  const itens = classificarTexto(
    'Nome;Ano;Número;Posições;Telefone do EE\nAna;2012;7;distribuidora / central;912345678\nBia;2012;;;\nCarla;1800;x;Ponta;',
    { pessoas },
  )

  it('nova: etiqueta, partes da meta e rótulos do escalão', () => {
    expect(linhaImportacao(itens[0], { escalao: 'seniores_m' })).toMatchObject({
      titulo: 'Ana',
      etiquetas: [{ texto: 'Nova' }],
      meta: ['Linha 2', 'Nº 7', '2012', 'Distribuidor, Central', 'EE ✓'],
    })
    expect(linhaImportacao(itens[0], { escalao: 'infantis' }).meta[3]).toBe('Distribuidor/a, Central')
  })

  it('duplicada: nota com a equipa e ação para importar ou não', () => {
    const l = linhaImportacao(itens[1], { escalao: 'infantis' })
    expect(l.meta).toEqual(['Linha 3', '', '2012', '', ''])
    expect(l.etiquetas).toEqual([{ texto: 'Possível duplicada', classe: 'estado-pendente' }])
    expect(l.nota).toBe('Já existe em Infantis B (2025/26).')
    expect(l.acoes).toEqual([{ rotulo: 'Importar', ariaLabel: 'Importar mesmo assim Bia', onclick: 'toggleImportDuplicate(3)' }])
    const escolhida = linhaImportacao(itens[1], { escalao: 'infantis', escolhida: true })
    expect(escolhida.etiquetas[0].texto).toBe('Vai ser importada')
    expect(escolhida.acoes[0].rotulo).toBe('Não importar')
    const bloqueada = linhaImportacao(itens[1], { escalao: 'infantis', bloqueio: 'O número 4 já vai ser usado pela linha 2.' })
    expect(bloqueada.acoes).toEqual([])
    expect(bloqueada.nota).toBe('Já existe em Infantis B (2025/26). O número 4 já vai ser usado pela linha 2.')
  })

  it('erro: mostra o que veio no ficheiro e o motivo', () => {
    const l = linhaImportacao(itens[2], { escalao: 'infantis' })
    expect(l.meta).toEqual(['Linha 4', 'Nº x', '1800', 'Ponta', ''])
    expect(l.nota).toBe('Posição desconhecida: Ponta.')
    expect(l.acoes).toBeUndefined()
  })
})
