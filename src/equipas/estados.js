// Equipas por época (tarefa 2.2): rótulos de estado, papel do utilizador em cada
// equipa e ordenação dos cartões do dashboard. Funções puras, testadas em
// tests/unit/equipas.test.mjs.

const ROTULOS_ESTADO = {
  pendente: 'Pendente',
  aprovada: 'Aprovada',
  ativa: 'Ativa',
  arquivada: 'Arquivada',
}

/** Rótulo de um estado de teams (o próprio valor se for desconhecido). */
export function rotuloEstado(estado) {
  return ROTULOS_ESTADO[estado] ?? String(estado ?? '')
}

/**
 * Papel do utilizador numa equipa: "Treinador" se estiver em team_coaches,
 * "Coordenação" se a vir por ser coordenador ou super_admin, senão "Proposta"
 * (o treinador vê também as equipas que propôs).
 */
export function papelNaEquipa(teamId, equipasQueTreino, roleGlobal) {
  if (equipasQueTreino.has(teamId)) return 'Treinador'
  if (roleGlobal === 'coordenador' || roleGlobal === 'super_admin') return 'Coordenação'
  return 'Proposta'
}

/** Ordena por ordem do escalão e depois por nome (pt-PT), sem alterar a lista. */
export function ordenarEquipas(equipas) {
  return [...equipas].sort((a, b) =>
    (a.escalaoOrdem ?? 99) - (b.escalaoOrdem ?? 99) ||
    a.nome.localeCompare(b.nome, 'pt-PT'))
}

/** Etiqueta (chip) do estado de uma equipa, para as listas compactas (src/ui/lista.js). */
export function etiquetaEstado(estado) {
  return { texto: rotuloEstado(estado), classe: `estado-${estado}` }
}
