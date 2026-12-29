// Contas do relatório de assiduidade (funções puras).
//
// Cada presença é uma linha de attendances com { athlete_id, estado,
// athletes: { nome } } (estados desde a 5.1). O atraso e a saída antecipada
// contam como presença (A3). A média é presenças / total de marcações (as
// justificadas contam no total).

const CATEGORIAS = {
  presente: 'presenca',
  atraso: 'presenca',
  saida_antecipada: 'presenca',
  falta: 'falta',
  falta_justificada: 'justificada',
}

/** Categoria de um estado: 'presenca', 'falta', 'justificada' ou null. */
export function categoriaEstado(estado) {
  return CATEGORIAS[estado] ?? null
}

/** Percentagem arredondada (0 quando o total é 0). */
export function percentagem(parte, total) {
  return total > 0 ? Math.round((parte / total) * 100) : 0
}

function somar(alvo, estado) {
  const categoria = categoriaEstado(estado)
  if (categoria === 'presenca') alvo.presencas++
  else if (categoria === 'falta') alvo.faltas++
  else if (categoria === 'justificada') alvo.justificadas++
  alvo.total++
}

/** Totais do período: { media, presencas, faltas, justificadas, total }. */
export function totais(presencas = []) {
  const t = { presencas: 0, faltas: 0, justificadas: 0, total: 0 }
  presencas.forEach(p => somar(t, p.estado))
  return { media: percentagem(t.presencas, t.total), ...t }
}

/**
 * Uma entrada por atleta (agrupada por athlete_id), ordenada por percentagem
 * decrescente e depois pelo nome: { athleteId, nome, percentagem, presencas,
 * faltas, justificadas, total }.
 */
export function porAtleta(presencas = []) {
  const mapa = new Map()
  presencas.forEach(p => {
    let a = mapa.get(p.athlete_id)
    if (!a) {
      a = { athleteId: p.athlete_id, nome: p.athletes?.nome || 'Desconhecida', presencas: 0, faltas: 0, justificadas: 0, total: 0 }
      mapa.set(p.athlete_id, a)
    }
    somar(a, p.estado)
  })
  return [...mapa.values()]
    .map(a => ({ ...a, percentagem: percentagem(a.presencas, a.total) }))
    .sort((x, y) => y.percentagem - x.percentagem || x.nome.localeCompare(y.nome, 'pt'))
}

/** Nível da percentagem, para a cor: 'alta' (>= 80), 'media' (>= 60) ou 'baixa'. */
export function nivelAssiduidade(pct) {
  if (pct >= 80) return 'alta'
  if (pct >= 60) return 'media'
  return 'baixa'
}
