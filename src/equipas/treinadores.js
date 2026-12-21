// Treinadores de cada equipa (tarefa 3.2): rótulos, candidatos, avisos de
// equipas ativas com menos de 2 treinadores, confirmações e erros.
// Funções puras, testadas em tests/unit/equipas-treinadores.test.mjs.
// As regras (máximo 2, só contas ativas de treinador ou coordenador, nunca numa
// equipa arquivada, ativação automática) são dos triggers de team_coaches.

export const MAX_TREINADORES = 2

const PAPEIS_TREINADOR = ['treinador', 'coordenador']

/** Username a partir do email do Auth (<username>@lvc.local). */
export function usernameDeEmail(email) {
  return String(email ?? '').replace(/@lvc\.local$/i, '')
}

/** Nome a mostrar de uma conta: o nome, ou o username se não tiver nome. */
export function nomeConta(conta) {
  const nome = String(conta?.nome ?? '').trim()
  return nome || usernameDeEmail(conta?.email)
}

/** "Treinadores: Ana Silva, João Costa (2/2)" ou "Sem treinadores (0/2)". */
export function rotuloListaTreinadores(treinadores) {
  const lista = treinadores ?? []
  const n = `(${lista.length}/${MAX_TREINADORES})`
  if (lista.length === 0) return `Sem treinadores ${n}`
  return `Treinadores: ${lista.map(t => t.nome).join(', ')} ${n}`
}

/**
 * Versão curta para as listas compactas: só os nomes ("Ana, João") ou
 * "Sem treinadores"; o que falta aparece à parte (rotuloFalta).
 */
export function rotuloTreinadoresCurto(treinadores) {
  const lista = treinadores ?? []
  return lista.length === 0 ? 'Sem treinadores' : lista.map(t => t.nome).join(', ')
}

/**
 * Quantos treinadores faltam a uma equipa ativa ou aprovada (desde a 3.3; a
 * aprovada só passa a ativa com 2). 0 nas pendentes e arquivadas.
 */
export function treinadoresEmFalta(estado, nTreinadores) {
  if (estado !== 'ativa' && estado !== 'aprovada') return 0
  return Math.max(0, MAX_TREINADORES - (nTreinadores ?? 0))
}

/** "⚠️ Falta 1 treinador" / "⚠️ Faltam 2 treinadores" (null se não faltar nenhum). */
export function rotuloFalta(emFalta) {
  if (!emFalta) return null
  return emFalta === 1 ? '⚠️ Falta 1 treinador' : `⚠️ Faltam ${emFalta} treinadores`
}

/** As ações sobre os treinadores existem em todas as equipas exceto as arquivadas. */
export function podeGerirTreinadores(estado) {
  return estado !== 'arquivada'
}

/**
 * Aviso do ecrã Equipas a partir de teams_alertas (equipas ativas com menos de
 * 2 treinadores). null se não houver nenhuma.
 * @param {Array<{ nome: string, n_treinadores: number }>} alertas
 */
export function textoAvisoEquipas(alertas) {
  if (!alertas?.length) return null
  const lista = [...alertas]
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-PT'))
    .map(a => `${a.nome} (${a.n_treinadores})`)
    .join(', ')
  return alertas.length === 1
    ? `⚠️ 1 equipa ativa sem os 2 treinadores: ${lista}.`
    : `⚠️ ${alertas.length} equipas ativas sem os 2 treinadores: ${lista}.`
}

/**
 * Aviso do dashboard do coordenador: equipas ativas (teams_alertas) e, desde a
 * 3.3, aprovadas da época atual com menos de 2 treinadores. null se não houver.
 */
export function textoAvisoDashboard(nAtivas, nAprovadas = 0) {
  const a = nAtivas ?? 0
  const b = nAprovadas ?? 0
  if (!a && !b) return null
  if (!b) {
    return a === 1
      ? '⚠️ 1 equipa ativa precisa de treinador.'
      : `⚠️ ${a} equipas ativas precisam de treinador.`
  }
  if (!a) {
    return b === 1
      ? '⚠️ 1 equipa aprovada precisa de treinador para ficar ativa.'
      : `⚠️ ${b} equipas aprovadas precisam de treinador para ficar ativas.`
  }
  const ativas = a === 1 ? '1 ativa' : `${a} ativas`
  const aprovadas = b === 1 ? '1 aprovada' : `${b} aprovadas`
  return `⚠️ ${a + b} equipas precisam de treinador: ${ativas} e ${aprovadas}.`
}

/**
 * Contas que podem ser adicionadas como treinador de uma equipa: ativas,
 * treinador ou coordenador, e que ainda não estão na equipa. Ordenadas por nome.
 * @param {Array<{ id, email, nome, role, ativo }>} contas
 * @param {Iterable<string>} atuais ids dos treinadores atuais da equipa
 * @param {Map<string, number>} equipasPorConta quantas equipas cada conta treina na época
 * @returns {Array<{ id: string, rotulo: string }>}
 */
export function candidatosTreinador(contas, atuais, equipasPorConta = new Map()) {
  const excluir = new Set(atuais)
  return (contas ?? [])
    .filter(c => c.ativo && PAPEIS_TREINADOR.includes(c.role) && !excluir.has(c.id))
    .map(c => ({ id: c.id, nome: nomeConta(c), username: usernameDeEmail(c.email), n: equipasPorConta.get(c.id) ?? 0 }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-PT') || a.username.localeCompare(b.username, 'pt-PT'))
    .map(c => ({
      id: c.id,
      rotulo: `${c.nome} (${c.username}) · ${c.n === 1 ? '1 equipa' : `${c.n} equipas`}`,
    }))
}

/**
 * Quantas equipas não arquivadas cada conta treina, a partir das equipas da
 * época (cada uma com treinadores: [{ id }]).
 */
export function contarEquipasPorConta(equipas) {
  const contagem = new Map()
  for (const e of equipas ?? []) {
    if (e.estado === 'arquivada') continue
    for (const t of e.treinadores ?? []) contagem.set(t.id, (contagem.get(t.id) ?? 0) + 1)
  }
  return contagem
}

/** Texto da confirmação de retirar um treinador. */
export function textoConfirmarRetirar(nomeTreinador, equipa) {
  const base = `Retirar ${nomeTreinador} dos treinadores de ${equipa.nome}?`
  const ficam = (equipa.treinadores?.length ?? 0) - 1
  if (equipa.estado !== 'ativa' || ficam >= MAX_TREINADORES) return base
  const resto = ficam === 1 ? 'só com 1 treinador' : 'sem treinadores'
  return `${base}\n\nA equipa continua ativa, mas fica ${resto} e aparece no aviso até nomeares outro.`
}

/** Mensagem depois de adicionar um treinador (o trigger pode ter ativado a equipa). */
export function textoDepoisDeAdicionar(nomeTreinador, nomeEquipa, estadoAntes, estadoDepois) {
  const base = `${nomeTreinador} passou a treinar ${nomeEquipa}.`
  return estadoAntes !== 'ativa' && estadoDepois === 'ativa' ? `${base} A equipa passou a ativa.` : base
}

/** Mensagem em português para um erro do Supabase ao mudar os treinadores. */
export function mensagemErroTreinador(error) {
  const msg = String(error?.message ?? error ?? '')
  if (/já tem 2 treinadores/.test(msg)) return 'A equipa já tem 2 treinadores: retira um para trocar.'
  if (/arquivada/.test(msg)) return 'Não se associam treinadores a uma equipa arquivada.'
  if (/Só contas ativas/.test(msg)) return 'Só contas ativas de treinador ou coordenador podem treinar uma equipa.'
  if (error?.code === '23505' || /team_coaches_pkey/.test(msg)) return 'Essa conta já treina esta equipa.'
  if (error?.code === '42501' || /row-level security/i.test(msg)) {
    return 'Sem permissão para alterar os treinadores desta equipa.'
  }
  return msg || 'Erro desconhecido.'
}
