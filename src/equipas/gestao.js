// Ecrã "Equipas" do coordenador (tarefa 3.1): validação do formulário, ações
// por estado, lista com ou sem arquivadas, textos de confirmação e erros.
// Funções puras, testadas em tests/unit/equipas-gestao.test.mjs.
import { ordenarEquipas } from './estados.js'
import { mensagemErroProposta } from './propostas.js'

export const NOME_MAX = 80
export const DESCRICAO_MAX = 500

/**
 * Valida os campos do formulário de equipa.
 * @param {{ nome?: string, escalao?: string, descricao?: string }} campos
 * @param {Iterable<string>} codigosEscaloes códigos de escaloes
 * @returns {{ ok: true, valores: { nome, escalao, descricao } } | { ok: false, erro: string }}
 */
export function validarEquipa(campos, codigosEscaloes) {
  const nome = String(campos.nome ?? '').trim().replace(/\s+/g, ' ')
  const escalao = String(campos.escalao ?? '').trim()
  const descricao = String(campos.descricao ?? '').trim()

  if (!nome) return { ok: false, erro: 'Indica o nome da equipa.' }
  if (nome.length > NOME_MAX) return { ok: false, erro: `O nome tem no máximo ${NOME_MAX} caracteres.` }
  if (!escalao) return { ok: false, erro: 'Escolhe o escalão.' }
  if (!new Set(codigosEscaloes).has(escalao)) return { ok: false, erro: 'Escalão desconhecido.' }
  if (descricao.length > DESCRICAO_MAX) {
    return { ok: false, erro: `A descrição tem no máximo ${DESCRICAO_MAX} caracteres.` }
  }
  return { ok: true, valores: { nome, escalao, descricao: descricao || null } }
}

/**
 * Ações do coordenador numa equipa, pelo estado. Uma proposta pendente
 * aprova-se ou recusa-se (3.3; recusar substitui arquivar); uma arquivada só se
 * desarquiva; as outras editam-se, mudam de treinadores (3.2) e arquivam-se.
 */
export function acoesEquipa(estado) {
  if (estado === 'pendente') return ['aprovar', 'recusar', 'editar', 'treinadores']
  return estado === 'arquivada' ? ['desarquivar'] : ['editar', 'treinadores', 'arquivar']
}

/**
 * Equipas a mostrar: as propostas pendentes primeiro (3.3), depois as outras
 * não arquivadas, cada grupo por escalão e nome; as arquivadas no fim e só
 * quando pedidas.
 */
export function equipasVisiveis(equipas, mostrarArquivadas) {
  const ordenadas = ordenarEquipas(equipas)
  const pendentes = ordenadas.filter(e => e.estado === 'pendente')
  const outras = ordenadas.filter(e => e.estado !== 'pendente' && e.estado !== 'arquivada')
  const visiveis = [...pendentes, ...outras]
  if (!mostrarArquivadas) return visiveis
  return [...visiveis, ...ordenadas.filter(e => e.estado === 'arquivada')]
}

/** Uma época aceita equipas novas enquanto não tiver acabado (datas 'AAAA-MM-DD'). */
export function epocaAceitaEquipas(epoca, hoje) {
  return Boolean(epoca?.data_fim) && epoca.data_fim >= hoje
}

/** Data local de hoje como 'AAAA-MM-DD' (não UTC). */
export function hojeLocal(agora = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`
}

/** Texto da confirmação de arquivar. */
export function textoConfirmarArquivar(nome) {
  return `Arquivar a equipa ${nome}?\n\n` +
    'Os treinadores deixam de ver os contactos dos encarregados de educação ' +
    'das atletas desta equipa. A equipa sai do dashboard; pode ser desarquivada depois.'
}

/** Texto da confirmação de desarquivar. */
export function textoConfirmarDesarquivar(nome) {
  return `Desarquivar a equipa ${nome}? Fica aprovada e passa a ativa se tiver 2 treinadores.`
}

/** Mensagem em português para um erro do Supabase ao gravar uma equipa. */
export function mensagemErroEquipa(error) {
  const msg = String(error?.message ?? error ?? '')
  const daProposta = mensagemErroProposta(error)
  if (daProposta) return daProposta
  if (error?.code === '23505' || /teams_epoca_nome_key/.test(msg)) {
    return 'Já existe uma equipa com esse nome nesta época.'
  }
  if (error?.code === '23503' && /escal/.test(msg)) return 'Escalão desconhecido.'
  if (error?.code === '42501' || /row-level security/i.test(msg)) {
    return 'Sem permissão para alterar esta equipa.'
  }
  return msg || 'Erro desconhecido.'
}
