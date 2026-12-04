// Consultas de equipas por época (tarefa 2.2). O RLS decide o que cada um vê:
// o treinador as equipas que treina e as que propôs; coordenador e super_admin
// todas.
import { ordenarEquipas } from './estados.js'

/**
 * Equipas não arquivadas da época atual, com o escalão e os ids das equipas
 * que o utilizador treina.
 * @returns {{ epoca: {id, nome} | null, equipas: Array<{id, nome, descricao,
 *   estado, escalao, escalaoNome, escalaoOrdem}>, equipasQueTreino: Set<string> }}
 */
export async function carregarEquipasEpocaAtual(cliente, userId) {
  const epoca = await epocaAtual(cliente)
  if (!epoca) return { epoca: null, equipas: [], equipasQueTreino: new Set() }

  const [{ data: equipas, error: erroEquipas }, { data: ligacoes, error: erroLigacoes }] =
    await Promise.all([
      cliente
        .from('teams')
        .select('id, nome, descricao, estado, escalao, escaloes(nome, ordem)')
        .eq('epoca_id', epoca.id)
        .neq('estado', 'arquivada'),
      cliente
        .from('team_coaches')
        .select('team_id')
        .eq('user_id', userId),
    ])
  if (erroEquipas) throw erroEquipas
  if (erroLigacoes) throw erroLigacoes

  return {
    epoca,
    equipas: ordenarEquipas(equipas.map(t => ({
      id: t.id,
      nome: t.nome,
      descricao: t.descricao,
      estado: t.estado,
      escalao: t.escalao,
      escalaoNome: t.escaloes?.nome ?? t.escalao,
      escalaoOrdem: t.escaloes?.ordem,
    }))),
    equipasQueTreino: new Set(ligacoes.map(l => l.team_id)),
  }
}

/** Época atual ({ id, nome }) ou null. */
export async function epocaAtual(cliente) {
  const { data, error } = await cliente
    .from('epocas')
    .select('id, nome')
    .eq('atual', true)
    .maybeSingle()
  if (error) throw error
  return data
}

/**
 * Ligações de team_coaches das equipas da época atual, para o ecrã de gestão.
 * @returns {Promise<Array<{ user_id, team_id, nome }>>}
 */
export async function treinadoresEpocaAtual(cliente) {
  const epoca = await epocaAtual(cliente)
  if (!epoca) return []
  const { data, error } = await cliente
    .from('team_coaches')
    .select('user_id, team_id, teams!inner(nome, epoca_id)')
    .eq('teams.epoca_id', epoca.id)
  if (error) throw error
  return data
    .map(l => ({ user_id: l.user_id, team_id: l.team_id, nome: l.teams.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-PT'))
}

/**
 * Acerta as equipas que um utilizador treina: retira as que deixaram de estar
 * selecionadas e junta as novas (só escreve as diferenças). O trigger rejeita
 * um 3.º treinador; nesse caso o erro sobe com a mensagem da base de dados.
 */
export async function guardarEquipasDoTreinador(cliente, userId, atuais, selecionadas) {
  const sair = [...atuais].filter(id => !selecionadas.has(id))
  const entrar = [...selecionadas].filter(id => !atuais.has(id))

  if (sair.length > 0) {
    const { error } = await cliente
      .from('team_coaches')
      .delete()
      .eq('user_id', userId)
      .in('team_id', sair)
    if (error) throw error
  }
  if (entrar.length > 0) {
    const { error } = await cliente
      .from('team_coaches')
      .insert(entrar.map(teamId => ({ team_id: teamId, user_id: userId })))
    if (error) throw error
  }
  return { sair, entrar }
}
