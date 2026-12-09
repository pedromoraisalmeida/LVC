// Propostas de equipa (tarefa 3.3): o treinador propõe, o coordenador aprova
// (escolhendo o 2.º treinador, A2) ou recusa com um motivo. Funções puras,
// testadas em tests/unit/equipas-propostas.test.mjs.
// As regras (a proposta fica pendente, só o coordenador aprova, a recusa é
// pendente -> arquivada com motivo) são do trigger teams_validar.

export const MOTIVO_MAX = 300

/** Valor da opção "Escolher depois" na janela "Aprovar proposta". */
export const ESCOLHER_DEPOIS = 'depois'

/**
 * Valida o motivo da recusa (obrigatório na interface; a base de dados aceita
 * null para o frontend anterior).
 * @returns {{ ok: true, valor: string } | { ok: false, erro: string }}
 */
export function validarMotivo(texto) {
  const valor = String(texto ?? '').trim()
  if (!valor) return { ok: false, erro: 'Indica o motivo da recusa: o treinador vai vê-lo.' }
  if (valor.length > MOTIVO_MAX) return { ok: false, erro: `O motivo tem no máximo ${MOTIVO_MAX} caracteres.` }
  return { ok: true, valor }
}

/**
 * Escolha do 2.º treinador na janela "Aprovar proposta": uma conta, ou
 * "Escolher depois" (fica aprovada só com o proponente).
 * @returns {{ ok: true, userId: string | null } | { ok: false, erro: string }}
 */
export function validarSegundoTreinador(valor) {
  if (valor === ESCOLHER_DEPOIS) return { ok: true, userId: null }
  if (!valor) return { ok: false, erro: 'Escolhe o 2.º treinador, ou "Escolher depois".' }
  return { ok: true, userId: valor }
}

/**
 * Épocas para as quais o treinador pode propor: a atual e as futuras (as que
 * ainda não acabaram), da mais antiga para a mais recente.
 * @param {Array<{ id, nome, data_inicio, data_fim, atual }>} epocas
 * @param {string} hoje 'AAAA-MM-DD'
 */
export function epocasParaProposta(epocas, hoje) {
  return (epocas ?? [])
    .filter(e => e.data_fim && e.data_fim >= hoje)
    .sort((a, b) => a.data_inicio.localeCompare(b.data_inicio))
}

/** Época escolhida por omissão: a atual, se estiver na lista; senão a primeira. */
export function epocaPorOmissao(epocas) {
  return (epocas ?? []).find(e => e.atual) ?? epocas?.[0] ?? null
}

/** 'AAAA-MM-DD...' (data ou timestamp) -> 'dd/mm/aaaa', pela hora local. */
export function formatarData(valor) {
  if (!valor) return ''
  const s = String(valor)
  const data = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s)
  if (Number.isNaN(data.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(data.getDate())}/${p(data.getMonth() + 1)}/${data.getFullYear()}`
}

/** "Proposta por Ana Silva a 09/12/2026" (sem nome: "Proposta a ..."). */
export function rotuloProposta(nomeProponente, criadoEm) {
  const quem = nomeProponente ? ` por ${nomeProponente}` : ''
  const quando = formatarData(criadoEm)
  return `Proposta${quem}${quando ? ` a ${quando}` : ''}`
}

/**
 * Resumo para o dashboard do coordenador, a partir das equipas pendentes e
 * aprovadas das épocas que ainda não acabaram (cada uma com epoca_id,
 * criado_em, epocaInicio e nTreinadores).
 * - pendentes: todas, da mais antiga para a mais recente;
 * - epocaPropostas: a época da proposta mais antiga (para "Ver propostas");
 * - aprovadasSemTreinadores: as aprovadas da época atual com menos de 2.
 */
export function resumoParaCoordenador(equipas, epocaAtualId) {
  const pendentes = (equipas ?? [])
    .filter(e => e.estado === 'pendente')
    .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
  const aprovadasSemTreinadores = (equipas ?? [])
    .filter(e => e.estado === 'aprovada' && e.epoca_id === epocaAtualId && (e.nTreinadores ?? 0) < 2)
  return {
    pendentes,
    epocaPropostas: pendentes[0]?.epoca_id ?? null,
    aprovadasSemTreinadores,
  }
}

/** "📝 1 proposta de equipa por aprovar." (null se n = 0). */
export function textoAvisoPropostas(n) {
  if (!n) return null
  return n === 1 ? '📝 1 proposta de equipa por aprovar.' : `📝 ${n} propostas de equipa por aprovar.`
}

/**
 * Aviso do ecrã Equipas: as propostas da época escolhida (nomes) e quantas há
 * noutras épocas. null se não houver nenhuma.
 */
export function textoAvisoPropostasEpoca(nomesNaEpoca, nOutrasEpocas = 0) {
  const nomes = [...(nomesNaEpoca ?? [])].sort((a, b) => a.localeCompare(b, 'pt-PT'))
  const outras = nOutrasEpocas === 1
    ? 'Há 1 proposta noutra época.'
    : nOutrasEpocas > 1 ? `Há ${nOutrasEpocas} propostas noutras épocas.` : ''
  if (nomes.length === 0) return outras ? `📝 ${outras}` : null
  const base = nomes.length === 1
    ? `📝 1 proposta por aprovar nesta época: ${nomes[0]}.`
    : `📝 ${nomes.length} propostas por aprovar nesta época: ${nomes.join(', ')}.`
  return outras ? `${base} ${outras}` : base
}

/**
 * Aviso do ecrã Equipas para as equipas aprovadas com menos de 2 treinadores
 * (não passam a ativas sozinhas). null se não houver nenhuma.
 * @param {Array<{ nome, estado, nTreinadores }>} equipas da época escolhida
 */
export function textoAvisoAprovadas(equipas) {
  const lista = (equipas ?? [])
    .filter(e => e.estado === 'aprovada' && (e.nTreinadores ?? 0) < 2)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-PT'))
  if (lista.length === 0) return null
  const nomes = lista.map(e => `${e.nome} (${e.nTreinadores ?? 0})`).join(', ')
  return lista.length === 1
    ? `⚠️ 1 equipa aprovada sem os 2 treinadores (só passa a ativa com 2): ${nomes}.`
    : `⚠️ ${lista.length} equipas aprovadas sem os 2 treinadores (só passam a ativas com 2): ${nomes}.`
}

/** Mensagem depois de aprovar uma proposta. */
export function textoDepoisDeAprovar(nome, estado, nTreinadores) {
  if (estado === 'ativa') return `Proposta ${nome} aprovada: a equipa está ativa.`
  const faltam = Math.max(0, 2 - (nTreinadores ?? 0))
  return faltam === 1
    ? `Proposta ${nome} aprovada: falta 1 treinador para ficar ativa.`
    : `Proposta ${nome} aprovada: faltam ${faltam} treinadores para ficar ativa.`
}

/**
 * Propostas do treinador a mostrar na secção "As minhas propostas": as
 * pendentes de épocas futuras (as da época atual já estão nos cartões) e as
 * recusadas. A consulta já só traz épocas que ainda não acabaram.
 * @param {Array<{ estado, recusada_em, epoca_id, epocaInicio, nome }>} propostas
 */
export function propostasParaMostrar(propostas, epocaAtualId) {
  return (propostas ?? [])
    .filter(p => (p.estado === 'pendente' && p.epoca_id !== epocaAtualId) ||
                 (p.estado === 'arquivada' && p.recusada_em))
    .sort((a, b) => String(a.epocaInicio).localeCompare(String(b.epocaInicio)) ||
                    a.nome.localeCompare(b.nome, 'pt-PT'))
}

/** "Recusada a 09/12/2026: <motivo>" (ou só "Recusada a ..." sem motivo). */
export function rotuloRecusa(recusadaEm, motivo) {
  const quando = formatarData(recusadaEm)
  const base = `Recusada${quando ? ` a ${quando}` : ''}`
  return motivo ? `${base}: ${motivo}` : `${base}.`
}

/** Texto da confirmação de recusar (o motivo é pedido na janela). */
export function textoAvisoRecusa(nome) {
  return `A proposta ${nome} fica arquivada e o treinador que a propôs vê o motivo no dashboard. ` +
    'Podes desarquivá-la depois, se mudares de ideias.'
}

/** Mensagem em português para um erro ao propor ou recusar. */
export function mensagemErroProposta(error) {
  const msg = String(error?.message ?? error ?? '')
  if (/Só se propõem equipas/.test(msg)) return 'Só se propõem equipas para a época atual ou para épocas futuras.'
  if (error?.code === '23514' && /motivo/.test(msg)) return `O motivo tem no máximo ${MOTIVO_MAX} caracteres.`
  return null
}
