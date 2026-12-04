// Atletas e inscrições (tarefa 2.3): posições da lista fixa, regra "inscrita na
// data do evento" e lista do ecrã de presenças. Funções puras, testadas em
// tests/unit/atletas.test.mjs.

/** Posições da lista fixa, pela ordem em que aparecem (códigos de athlete_teams.posicoes). */
export const POSICOES = [
  { codigo: 'distribuidora', nome: 'Distribuidora' },
  { codigo: 'oposta', nome: 'Oposta' },
  { codigo: 'central', nome: 'Central' },
  { codigo: 'zona_4', nome: 'Zona 4' },
  { codigo: 'libero', nome: 'Líbero' },
]

const NOMES_POSICAO = Object.fromEntries(POSICOES.map(p => [p.codigo, p.nome]))

/** "Central, Zona 4" a partir de ['central', 'zona_4'] (códigos desconhecidos ficam como estão). */
export function formatarPosicoes(posicoes) {
  return (posicoes ?? []).map(p => NOMES_POSICAO[p] ?? String(p)).join(', ')
}

/**
 * A atleta está inscrita no dia `data` (YYYY-MM-DD) se entrada_em <= data e
 * (saida_em vazia ou data <= saida_em): a saida_em é o último dia em que conta.
 */
export function inscritaNaData(inscricao, data) {
  if (!inscricao || !data) return false
  if (inscricao.entrada_em && inscricao.entrada_em > data) return false
  if (inscricao.saida_em && inscricao.saida_em < data) return false
  return true
}

/** "#7 · Central, Zona 4", "#7", "Central" ou "" (texto simples, por escapar). */
export function descricaoInscricao({ numero, posicoes } = {}) {
  const partes = []
  if (numero !== null && numero !== undefined) partes.push(`#${numero}`)
  const pos = formatarPosicoes(posicoes)
  if (pos) partes.push(pos)
  return partes.join(' · ')
}

/**
 * Atletas a mostrar nas presenças de um evento: as inscritas na equipa na data
 * do evento, mais as que já têm presença marcada nesse evento (para nenhuma
 * marcação ficar escondida). Ordenadas por número (sem número no fim) e nome.
 * @param {Array<{athlete_id, numero, posicoes, entrada_em, saida_em, athletes: {nome}}>} inscricoes
 *   inscrições da equipa do evento
 * @param {Array<{athlete_id, athletes?: {nome}}>} presencas presenças do evento
 * @param {string} data data do evento (YYYY-MM-DD)
 * @returns {Array<{id, nome, numero, posicoes}>}
 */
export function atletasDoEvento(inscricoes, presencas, data) {
  const porId = new Map()
  for (const i of inscricoes ?? []) {
    if (!inscritaNaData(i, data)) continue
    porId.set(i.athlete_id, {
      id: i.athlete_id,
      nome: i.athletes?.nome ?? 'Atleta sem nome',
      numero: i.numero ?? null,
      posicoes: i.posicoes ?? [],
    })
  }
  const inscricaoDe = new Map((inscricoes ?? []).map(i => [i.athlete_id, i]))
  for (const p of presencas ?? []) {
    if (!p.athlete_id || porId.has(p.athlete_id)) continue
    const i = inscricaoDe.get(p.athlete_id)
    porId.set(p.athlete_id, {
      id: p.athlete_id,
      nome: p.athletes?.nome ?? i?.athletes?.nome ?? 'Atleta sem inscrição',
      numero: i?.numero ?? null,
      posicoes: i?.posicoes ?? [],
    })
  }
  return [...porId.values()].sort((a, b) => {
    if (a.numero !== b.numero) {
      if (a.numero === null) return 1
      if (b.numero === null) return -1
      return a.numero - b.numero
    }
    return a.nome.localeCompare(b.nome, 'pt')
  })
}
