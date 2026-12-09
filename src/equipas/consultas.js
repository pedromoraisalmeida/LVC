// Consultas de equipas por época (tarefa 2.2). O RLS decide o que cada um vê:
// o treinador as equipas que treina e as que propôs; coordenador e super_admin
// todas.
import { ordenarEquipas } from './estados.js'
import { nomeConta } from './treinadores.js'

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

// ---------------------------------------------------------------------------
// Ecrã "Equipas" do coordenador (tarefa 3.1)
// ---------------------------------------------------------------------------

/** Todas as épocas, da mais recente para a mais antiga. */
export async function listarEpocas(cliente) {
  const { data, error } = await cliente
    .from('epocas')
    .select('id, nome, data_inicio, data_fim, atual')
    .order('data_inicio', { ascending: false })
  if (error) throw error
  return data
}

/** Lista fixa de escalões, pela ordem. */
export async function listarEscaloes(cliente) {
  const { data, error } = await cliente
    .from('escaloes')
    .select('codigo, nome, ordem')
    .order('ordem', { ascending: true })
  if (error) throw error
  return data
}

/**
 * Todas as equipas de uma época (arquivadas incluídas), com os treinadores
 * (desde a 3.2). A ordenação fica para equipasVisiveis.
 * @returns {Promise<Array<{id, nome, descricao, estado, escalao, escalaoNome,
 *   escalaoOrdem, treinadores: Array<{id, nome}>, nTreinadores}>>}
 */
export async function equipasDaEpoca(cliente, epocaId) {
  const { data: equipas, error } = await cliente
    .from('teams')
    .select('id, nome, descricao, estado, escalao, escaloes(nome, ordem)')
    .eq('epoca_id', epocaId)
  if (error) throw error

  const porEquipa = new Map()
  if (equipas.length > 0) {
    // team_coaches tem duas FK para users (user_id e criado_por): indica-se qual.
    const { data: ligacoes, error: erroLigacoes } = await cliente
      .from('team_coaches')
      .select('team_id, user_id, users!team_coaches_user_id_fkey(nome, email)')
      .in('team_id', equipas.map(t => t.id))
    if (erroLigacoes) throw erroLigacoes
    for (const l of ligacoes) {
      const lista = porEquipa.get(l.team_id) ?? []
      lista.push({ id: l.user_id, nome: nomeConta(l.users ?? {}) })
      porEquipa.set(l.team_id, lista)
    }
  }

  return equipas.map(t => {
    const treinadores = (porEquipa.get(t.id) ?? [])
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-PT'))
    return {
      id: t.id,
      nome: t.nome,
      descricao: t.descricao,
      estado: t.estado,
      escalao: t.escalao,
      escalaoNome: t.escaloes?.nome ?? t.escalao,
      escalaoOrdem: t.escaloes?.ordem,
      treinadores,
      nTreinadores: treinadores.length,
    }
  })
}

/**
 * Cria uma equipa aprovada (coordenador): passa a ativa quando tiver 2
 * treinadores (trigger).
 */
export async function criarEquipa(cliente, epocaId, { nome, escalao, descricao }) {
  const { data, error } = await cliente
    .from('teams')
    .insert({ epoca_id: epocaId, nome, escalao, descricao, estado: 'aprovada' })
    .select('id, estado')
    .single()
  if (error) throw error
  return data
}

/** Edita nome, escalão e descrição (a época e o estado não mudam aqui). */
export async function editarEquipa(cliente, teamId, { nome, escalao, descricao }) {
  const { data, error } = await cliente
    .from('teams')
    .update({ nome, escalao, descricao })
    .eq('id', teamId)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new Error('Sem permissão para alterar esta equipa.')
}

/**
 * Muda o estado ('arquivada' para arquivar, 'aprovada' para desarquivar) e
 * devolve o estado final (o trigger pode pôr 'ativa').
 */
export async function mudarEstadoEquipa(cliente, teamId, estado) {
  const { data, error } = await cliente
    .from('teams')
    .update({ estado })
    .eq('id', teamId)
    .select('estado')
  if (error) throw error
  if (data.length === 0) throw new Error('Sem permissão para alterar esta equipa.')
  return data[0].estado
}

// ---------------------------------------------------------------------------
// Treinadores de cada equipa (tarefa 3.2). Os triggers de team_coaches fazem
// cumprir as regras (máximo 2, contas elegíveis, ativação automática).
// ---------------------------------------------------------------------------

/** Contas que podem treinar: ativas, com papel treinador ou coordenador. */
export async function listarContasTreinador(cliente) {
  const { data, error } = await cliente
    .from('users')
    .select('id, email, nome, role, ativo')
    .eq('ativo', true)
    .in('role', ['treinador', 'coordenador'])
  if (error) throw error
  return data
}

/**
 * Equipas ativas de uma época com menos de 2 treinadores (vista teams_alertas;
 * vazia para quem não é coordenador nem super_admin).
 * @returns {Promise<Array<{ team_id, nome, n_treinadores }>>}
 */
export async function alertasDaEpoca(cliente, epocaId) {
  const { data, error } = await cliente
    .from('teams_alertas')
    .select('team_id, nome, n_treinadores')
    .eq('epoca_id', epocaId)
    .order('nome', { ascending: true })
  if (error) throw error
  return data
}

/** Junta um treinador a uma equipa e devolve o estado da equipa a seguir. */
export async function adicionarTreinador(cliente, teamId, userId) {
  const { error } = await cliente
    .from('team_coaches')
    .insert({ team_id: teamId, user_id: userId })
  if (error) throw error
  const { data, error: erroEstado } = await cliente
    .from('teams')
    .select('estado')
    .eq('id', teamId)
    .single()
  if (erroEstado) throw erroEstado
  return data.estado
}

/** Retira um treinador de uma equipa (a equipa mantém o estado, A1). */
export async function retirarTreinador(cliente, teamId, userId) {
  const { data, error } = await cliente
    .from('team_coaches')
    .delete()
    .eq('team_id', teamId)
    .eq('user_id', userId)
    .select('user_id')
  if (error) throw error
  if (data.length === 0) throw new Error('Sem permissão para alterar os treinadores desta equipa.')
}
