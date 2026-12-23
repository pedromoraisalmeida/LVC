// Importação de atletas por CSV (coordenador e super_admin).
//
// O ficheiro é lido só no browser: nunca é enviado. As linhas passam pela
// mesma validação do formulário (validarAtleta) e são gravadas uma a uma por
// criarAtletaInscrita (atleta + inscrição + contacto do EE numa só transação).
// Antes de gravar, cada linha é classificada como nova, possível duplicada
// (mesmo nome e ano que uma atleta existente, nesta ou noutra equipa, ou que
// uma linha anterior do ficheiro) ou com erro. As duplicadas ficam de fora,
// salvo indicação em contrário.
//
// Formato aceite: separador ";" (o que o Excel em português grava) ou ",",
// UTF-8 com ou sem BOM; um ficheiro que não seja UTF-8 válido é lido como
// Windows-1252 (o "CSV (separado por vírgulas)" do Excel).
//
// As funções puras estão testadas em tests/unit/atletas-importacao.test.mjs.
import { normalizar } from '../ui/lista.js'
import { validarAtleta } from './gestao.js'
import { POSICOES, formatarPosicoes } from './inscricoes.js'

export const MAX_BYTES = 1_000_000
export const MAX_LINHAS = 300

/** Colunas do ficheiro: o título do modelo e os nomes aceites (normalizados). */
export const COLUNAS = [
  { campo: 'nome', titulo: 'Nome', nomes: ['nome', 'nome da atleta', 'nome do atleta', 'atleta'] },
  { campo: 'ano_nascimento', titulo: 'Ano de nascimento', nomes: ['ano de nascimento', 'ano nascimento', 'ano', 'ano_nascimento'] },
  { campo: 'numero', titulo: 'Número', nomes: ['numero', 'n', 'no', 'nº', 'n.º', 'num', 'numero da camisola'] },
  { campo: 'posicoes', titulo: 'Posições', nomes: ['posicoes', 'posicao', 'posições'] },
  { campo: 'ee_nome', titulo: 'Nome do EE', nomes: ['nome do ee', 'ee nome', 'ee_nome', 'encarregado de educacao', 'nome do encarregado de educacao'] },
  { campo: 'ee_telefone', titulo: 'Telefone do EE', nomes: ['telefone do ee', 'ee telefone', 'ee_telefone', 'telemovel do ee', 'telefone'] },
  { campo: 'ee_email', titulo: 'Email do EE', nomes: ['email do ee', 'ee email', 'ee_email', 'e-mail do ee', 'email'] },
]

// ---------------------------------------------------------------------------
// Leitura do ficheiro
// ---------------------------------------------------------------------------

/**
 * Bytes do ficheiro -> texto. UTF-8 (com ou sem BOM); se não for UTF-8
 * válido, Windows-1252.
 * @returns {{ texto: string, codificacao: 'utf-8' | 'windows-1252' }}
 */
export function descodificar(bytes) {
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { texto: texto.replace(/^\uFEFF/, ''), codificacao: 'utf-8' }
  } catch {
    return { texto: new TextDecoder('windows-1252').decode(bytes), codificacao: 'windows-1252' }
  }
}

/** Separador da linha de cabeçalho: ";" ou "," (o que aparecer mais fora das aspas). */
export function detetarSeparador(texto) {
  let pontoVirgula = 0
  let virgula = 0
  let aspas = false
  for (const c of texto) {
    if (c === '"') aspas = !aspas
    else if (!aspas && (c === '\n' || c === '\r')) break
    else if (!aspas && c === ';') pontoVirgula++
    else if (!aspas && c === ',') virgula++
  }
  return virgula > pontoVirgula ? ',' : ';'
}

/**
 * CSV -> linhas de campos (RFC 4180: aspas, "" dentro de aspas, quebras de
 * linha dentro de aspas; \r\n, \n ou \r). Cada linha leva o número da linha
 * do ficheiro onde começa. As linhas sem nada são ignoradas.
 * @returns {Array<{ linha: number, campos: string[] }>}
 */
export function lerCsv(texto, separador) {
  const linhas = []
  let campos = []
  let campo = ''
  let aspas = false
  let numero = 1
  let inicio = 1
  const fecharLinha = () => {
    campos.push(campo)
    if (campos.some(c => c.trim() !== '')) linhas.push({ linha: inicio, campos })
    campos = []
    campo = ''
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++ } else aspas = false
      } else {
        if (c === '\n' || (c === '\r' && texto[i + 1] !== '\n')) numero++
        campo += c
      }
    } else if (c === '"' && campo === '') {
      // Só abre aspas no início do campo; a meio (Beatriz "Bia" Lopes) é texto.
      aspas = true
    } else if (c === separador) {
      campos.push(campo)
      campo = ''
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      fecharLinha()
      numero++
      inicio = numero
    } else {
      campo += c
    }
  }
  if (campo !== '' || campos.length > 0) fecharLinha()
  return linhas
}

const POR_NOME_COLUNA = new Map(COLUNAS.flatMap(c => c.nomes.map(n => [normalizar(n), c.campo])))

/**
 * Cabeçalho -> índice de cada campo. Erro se faltar o nome, se houver uma
 * coluna desconhecida ou uma coluna repetida.
 * @returns {{ ok: true, indices: Record<string, number> } | { ok: false, erro: string }}
 */
export function mapearCabecalho(cabecalho) {
  const indices = {}
  for (let i = 0; i < cabecalho.length; i++) {
    const titulo = String(cabecalho[i] ?? '').trim()
    if (!titulo) continue
    const campo = POR_NOME_COLUNA.get(normalizar(titulo))
    if (!campo) {
      return { ok: false, erro: `Coluna desconhecida: «${titulo}». As colunas aceites são: ${COLUNAS.map(c => c.titulo).join(', ')}.` }
    }
    if (campo in indices) return { ok: false, erro: `A coluna «${titulo}» aparece mais do que uma vez.` }
    indices[campo] = i
  }
  if (!('nome' in indices)) {
    return { ok: false, erro: 'Falta a coluna «Nome» na primeira linha do ficheiro. Usa o modelo.' }
  }
  return { ok: true, indices }
}

/**
 * Lê o ficheiro todo: codificação, separador, cabeçalho e linhas.
 * @returns {{ ok: false, erro: string } | { ok: true, codificacao, separador,
 *   linhas: Array<{ linha: number, campos: Record<string, string> }> }}
 */
export function lerFicheiro(bytes) {
  if (bytes.length > MAX_BYTES) return { ok: false, erro: 'O ficheiro é demasiado grande (máximo 1 MB).' }
  const { texto, codificacao } = descodificar(bytes)
  if (!texto.trim()) return { ok: false, erro: 'O ficheiro está vazio.' }
  const separador = detetarSeparador(texto)
  const [cabecalho, ...resto] = lerCsv(texto, separador)
  const mapa = mapearCabecalho(cabecalho.campos)
  if (!mapa.ok) return mapa
  if (resto.length === 0) return { ok: false, erro: 'O ficheiro só tem a linha dos títulos: não há atletas.' }
  if (resto.length > MAX_LINHAS) {
    return { ok: false, erro: `O ficheiro tem ${resto.length} atletas; o máximo por importação é ${MAX_LINHAS}.` }
  }
  const linhas = resto.map(({ linha, campos }) => ({
    linha,
    campos: Object.fromEntries(Object.entries(mapa.indices).map(([campo, i]) => [campo, campos[i] ?? ''])),
  }))
  return { ok: true, codificacao, separador, linhas }
}

// ---------------------------------------------------------------------------
// Posições
// ---------------------------------------------------------------------------

const POR_NOME_POSICAO = new Map(POSICOES.flatMap(p => [
  [normalizar(p.codigo), p.codigo],
  [normalizar(p.codigo.replace('_', ' ')), p.codigo],
  ...Object.values(p.rotulos).map(r => [normalizar(r.replace(/\/[ao]$/, '')), p.codigo]),
]))
POR_NOME_POSICAO.set('z4', 'zona_4')
POR_NOME_POSICAO.set('zona4', 'zona_4')
POR_NOME_POSICAO.set('distribuidor/a', 'distribuidora')

/**
 * "Central / Zona 4" -> { codigos: ['central', 'zona_4'], desconhecidas: [] }.
 * Separadas por "/" (também "," ";" "+"); aceita o código ou qualquer rótulo
 * (incluindo "Distribuidor/a"), sem distinguir maiúsculas nem acentos.
 */
export function lerPosicoes(texto) {
  const limpo = String(texto ?? '').replace(/(\p{L})\/([ao])(?=\s*(?:$|[/,;+]))/giu, '$1')
  const partes = limpo.split(/[/,;+]/).map(p => p.trim()).filter(Boolean)
  const codigos = []
  const desconhecidas = []
  for (const p of partes) {
    const codigo = POR_NOME_POSICAO.get(normalizar(p))
    if (codigo) codigos.push(codigo)
    else desconhecidas.push(p)
  }
  return { codigos, desconhecidas }
}

// ---------------------------------------------------------------------------
// Classificação das linhas
// ---------------------------------------------------------------------------

/** Mesma pessoa? Mesmo nome (sem acentos, maiúsculas nem espaços a mais) e mesmo ano (ou um deles sem ano). */
export function mesmaPessoa(a, b) {
  if (normalizar(a.nome) !== normalizar(b.nome)) return false
  return a.ano_nascimento == null || b.ano_nascimento == null || Number(a.ano_nascimento) === Number(b.ano_nascimento)
}

/** "Já está nesta equipa e em Infantis B (2025/26)." */
export function textoExistente({ nestaEquipa = false, equipas = [] }) {
  if (nestaEquipa && equipas.length) return `Já está nesta equipa e em ${equipas.join(', ')}.`
  if (nestaEquipa) return 'Já está nesta equipa.'
  if (equipas.length) return `Já existe em ${equipas.join(', ')}.`
  return 'Já existe (sem equipa).'
}

/**
 * Classifica as linhas lidas do ficheiro.
 * @param {Array<{ linha, campos }>} linhas de lerFicheiro
 * @param {{ anoAtual: number, entradaEm: string, numerosOcupados: Set<number>,
 *   pessoas: Array<{ nome, ano_nascimento, nestaEquipa, equipas: string[] }> }} contexto
 *   numerosOcupados: números das inscrições sem saída na equipa;
 *   pessoas: atletas existentes (se estão nesta equipa e as outras onde estão).
 * @returns {Array<{ linha, estado: 'nova' | 'duplicada' | 'erro', nome, valores?,
 *   erro?, duplicadaDe?: string, numeroOcupado?: boolean }>}
 */
export function classificarLinhas(linhas, { anoAtual, entradaEm, numerosOcupados, pessoas }) {
  const itens = []
  const numerosDoFicheiro = new Map() // número -> linha
  for (const { linha, campos } of linhas) {
    const nome = String(campos.nome ?? '').trim().replace(/\s+/g, ' ')
    const base = { linha, nome: nome || '(sem nome)', campos }
    const posicoes = lerPosicoes(campos.posicoes)
    if (posicoes.desconhecidas.length > 0) {
      itens.push({ ...base, estado: 'erro', erro: `Posição desconhecida: ${posicoes.desconhecidas.join(', ')}.` })
      continue
    }
    const validacao = validarAtleta({ ...campos, posicoes: posicoes.codigos, entrada_em: entradaEm }, { anoAtual })
    if (!validacao.ok) {
      itens.push({ ...base, estado: 'erro', erro: validacao.erro })
      continue
    }
    const valores = validacao.valores
    const item = { ...base, valores }

    const existente = pessoas.find(p => mesmaPessoa(p, valores))
    const anterior = itens.find(i => i.valores && mesmaPessoa(i.valores, valores))
    const numeroOcupado = valores.numero !== null && numerosOcupados.has(valores.numero)
    if (existente || anterior) {
      itens.push({
        ...item,
        estado: 'duplicada',
        duplicadaDe: existente ? textoExistente(existente) : `Repetida no ficheiro (linha ${anterior.linha}).`,
        numeroOcupado,
      })
      continue
    }
    if (numeroOcupado) {
      itens.push({ ...item, estado: 'erro', erro: `O número ${valores.numero} já está atribuído a outra atleta desta equipa.` })
      continue
    }
    if (valores.numero !== null && numerosDoFicheiro.has(valores.numero)) {
      itens.push({
        ...item,
        estado: 'erro',
        erro: `O número ${valores.numero} está repetido no ficheiro (linha ${numerosDoFicheiro.get(valores.numero)}).`,
      })
      continue
    }
    if (valores.numero !== null) numerosDoFicheiro.set(valores.numero, linha)
    itens.push({ ...item, estado: 'nova' })
  }
  return itens
}

/**
 * A duplicada pode ser importada "mesmo assim"? Não, se o número estiver
 * ocupado na equipa ou se repetir o de uma linha que vai ser importada.
 */
export function bloqueioDuplicada(item, itens, escolhidas) {
  if (item.estado !== 'duplicada') return null
  const n = item.valores.numero
  if (n === null) return null
  if (item.numeroOcupado) return `O número ${n} já está atribuído a outra atleta desta equipa.`
  const outra = aImportar(itens, escolhidas).find(i => i !== item && i.valores.numero === n)
  return outra ? `O número ${n} já vai ser usado pela linha ${outra.linha}.` : null
}

/** Linhas a gravar: as novas e as duplicadas escolhidas (Set de números de linha), pela ordem do ficheiro. */
export function aImportar(itens, escolhidas) {
  return itens.filter(i => i.estado === 'nova' || (i.estado === 'duplicada' && escolhidas.has(i.linha)))
}

/** Contagens para a pré-visualização. */
export function contarItens(itens) {
  return {
    novas: itens.filter(i => i.estado === 'nova').length,
    duplicadas: itens.filter(i => i.estado === 'duplicada').length,
    erros: itens.filter(i => i.estado === 'erro').length,
  }
}

/** "1 atleta" / "18 atletas". */
export function nAtletas(n) {
  return `${n} ${n === 1 ? 'atleta' : 'atletas'}`
}

// ---------------------------------------------------------------------------
// Pré-visualização (linhas da lista compacta, src/ui/lista.js)
// ---------------------------------------------------------------------------

/** Colunas no desktop: nome, linha, número, ano, posições, EE, etiqueta. */
export const COLUNAS_PREVIA = 'minmax(0, 1.6fr) 4.5rem 3.5rem 3.5rem minmax(0, 1.6fr) 3rem 10rem'

const ETIQUETAS = {
  nova: { texto: 'Nova', classe: 'estado-ativa' },
  duplicada: { texto: 'Possível duplicada', classe: 'estado-pendente' },
  escolhida: { texto: 'Vai ser importada', classe: 'estado-aprovada' },
  erro: { texto: 'Erro', classe: 'estado-recusada' },
}

/**
 * Configuração de linhaLista para uma linha do ficheiro.
 * @param {object} item de classificarLinhas
 * @param {{ escalao: string, escolhida: boolean, bloqueio: string | null }} opcoes
 */
export function linhaImportacao(item, { escalao, escolhida = false, bloqueio = null }) {
  const v = item.valores
  const numero = v ? v.numero : String(item.campos?.numero ?? '').trim() || null
  const ano = v ? v.ano_nascimento : String(item.campos?.ano_nascimento ?? '').trim() || null
  const posicoes = v ? formatarPosicoes(v.posicoes, escalao) : String(item.campos?.posicoes ?? '').trim()
  const temContacto = v ? Object.values(v.contacto).some(Boolean) : false
  const config = {
    titulo: item.nome,
    etiquetas: [ETIQUETAS[item.estado === 'duplicada' && escolhida ? 'escolhida' : item.estado]],
    meta: [
      `Linha ${item.linha}`,
      numero !== null ? `Nº ${numero}` : '',
      ano !== null ? String(ano) : '',
      posicoes,
      temContacto ? 'EE ✓' : '',
    ],
    atributos: { 'data-linha': String(item.linha) },
    classe: `importar-${item.estado}`,
  }
  if (item.estado === 'erro') return { ...config, nota: item.erro, notaClasse: 'importar-nota-erro' }
  if (item.estado === 'duplicada') {
    return {
      ...config,
      nota: bloqueio ? `${item.duplicadaDe} ${bloqueio}` : item.duplicadaDe,
      notaClasse: 'importar-nota-duplicada',
      acoes: bloqueio ? [] : [{
        rotulo: escolhida ? 'Não importar' : 'Importar',
        ariaLabel: escolhida ? `Não importar ${item.nome}` : `Importar mesmo assim ${item.nome}`,
        onclick: `toggleImportDuplicate(${Number(item.linha)})`,
      }],
    }
  }
  return config
}

/** Modelo para descarregar: só os títulos, com ";" e BOM (para o Excel em português). */
export function modeloCsv() {
  return `\uFEFF${COLUNAS.map(c => c.titulo).join(';')}\r\n`
}

/** Nota sobre a leitura do ficheiro (codificação e separador). */
export function notaLeitura({ codificacao, separador }) {
  const sep = separador === ';' ? 'ponto e vírgula' : 'vírgula'
  return codificacao === 'windows-1252'
    ? `Lido como Windows-1252, separado por ${sep}. Confirma os acentos nos nomes; se estiverem trocados, grava de novo como «CSV UTF-8».`
    : `Separado por ${sep}.`
}

export const AVISO_APAGAR_FICHEIRO =
  'Este ficheiro tem dados de menores. Apaga-o agora do computador ou do telemóvel ' +
  '(vê também a pasta Transferências e a reciclagem).'

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

/**
 * Equipas onde se pode importar: não arquivadas, de épocas que ainda não
 * acabaram (a atual e as futuras), por época e escalão.
 */
export async function equipasParaImportar(cliente, hoje) {
  const { data, error } = await cliente
    .from('teams')
    .select('id, nome, estado, escalao, escaloes(nome, ordem), epocas!inner(id, nome, data_inicio, data_fim)')
    .neq('estado', 'arquivada')
    .gte('epocas.data_fim', hoje)
  if (error) throw error
  return (data ?? [])
    .map(t => ({
      id: t.id,
      nome: t.nome,
      escalao: t.escalao,
      escalaoNome: t.escaloes?.nome ?? t.escalao,
      escalaoOrdem: t.escaloes?.ordem ?? 0,
      epoca: t.epocas,
    }))
    .sort((a, b) => (a.epoca.data_inicio ?? '').localeCompare(b.epoca.data_inicio ?? '')
      || a.escalaoOrdem - b.escalaoOrdem
      || a.nome.localeCompare(b.nome, 'pt-PT'))
}

/**
 * Atletas existentes (não anonimizadas), com as equipas onde estão, para
 * procurar duplicadas. O coordenador vê todas (can_see_athlete).
 * @returns {Promise<Array<{ nome, ano_nascimento, nestaEquipa: boolean, equipas: string[] }>>}
 */
export async function carregarPessoas(cliente, teamId) {
  const pessoas = []
  const pagina = 1000
  for (let desde = 0; ; desde += pagina) {
    const { data, error } = await cliente
      .from('athletes')
      .select('id, nome, ano_nascimento, athlete_teams(team_id, teams(nome, epocas(nome)))')
      .is('anonimizada_em', null)
      .order('id')
      .range(desde, desde + pagina - 1)
    if (error) throw error
    for (const a of data ?? []) {
      const inscricoes = a.athlete_teams ?? []
      pessoas.push({
        nome: a.nome,
        ano_nascimento: a.ano_nascimento,
        nestaEquipa: inscricoes.some(i => i.team_id === teamId),
        equipas: inscricoes.filter(i => i.team_id !== teamId)
          .map(i => `${i.teams?.nome ?? 'outra equipa'}${i.teams?.epocas?.nome ? ` (${i.teams.epocas.nome})` : ''}`),
      })
    }
    if (!data || data.length < pagina) break
  }
  return pessoas
}
