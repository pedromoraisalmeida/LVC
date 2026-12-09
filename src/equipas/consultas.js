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
        .select('id, nome, descricao, estado, escalao, proposta_por, escaloes(nome, ordem)')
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
      propostaPor: t.proposta_por,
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
 * (desde a 3.2) e o proponente (desde a 3.3). A ordenação fica para
 * equipasVisiveis.
 * @returns {Promise<Array<{id, nome, descricao, estado, escalao, escalaoNome,
 *   escalaoOrdem, treinadores: Array<{id, nome}>, nTreinadores, propostaPor,
 *   proponenteNome, criadoEm}>>}
 */
export async function equipasDaEpoca(cliente, epocaId) {
  // teams tem várias FK para users: indica-se a de proposta_por.
  const { data: equipas, error } = await cliente
    .from('teams')
    .select('id, nome, descricao, estado, escalao, proposta_por, criado_em, escaloes(nome, ordem), ' +
            'proponente:users!teams_proposta_por_fkey(nome, email)')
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
      propostaPor: t.proposta_por,
      proponenteNome: t.proponente ? nomeConta(t.proponente) : null,
      criadoEm: t.criado_em,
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

// ---------------------------------------------------------------------------
// Propostas de equipa (tarefa 3.3). O trigger teams_validar faz cumprir as
// regras: a proposta do treinador fica pendente e ele fica associado; só o
// coordenador aprova; a recusa é pendente -> arquivada com motivo.
// ---------------------------------------------------------------------------

/**
 * Proposta de equipa do treinador (o trigger força 'pendente' e o proponente).
 * @returns {Promise<{ id, estado }>}
 */
export async function proporEquipa(cliente, epocaId, { nome, escalao, descricao }) {
  const { data, error } = await cliente
    .from('teams')
    .insert({ epoca_id: epocaId, nome, escalao, descricao })
    .select('id, estado')
    .single()
  if (error) throw error
  return data
}

/**
 * Propostas do utilizador (pendentes e arquivadas) de épocas que ainda não
 * acabaram, para a secção "As minhas propostas" (propostasParaMostrar filtra).
 */
export async function minhasPropostas(cliente, userId, hoje) {
  const { data, error } = await cliente
    .from('teams')
    .select('id, nome, descricao, estado, escalao, epoca_id, recusada_em, motivo_recusa, ' +
            'escaloes(nome, ordem), epocas!inner(nome, data_inicio, data_fim)')
    .eq('proposta_por', userId)
    .in('estado', ['pendente', 'arquivada'])
    .gte('epocas.data_fim', hoje)
  if (error) throw error
  return data.map(t => ({
    id: t.id,
    nome: t.nome,
    descricao: t.descricao,
    estado: t.estado,
    escalao: t.escalao,
    escalaoNome: t.escaloes?.nome ?? t.escalao,
    epoca_id: t.epoca_id,
    epocaNome: t.epocas.nome,
    epocaInicio: t.epocas.data_inicio,
    recusada_em: t.recusada_em,
    motivo_recusa: t.motivo_recusa,
  }))
}

/**
 * Equipas pendentes e aprovadas de épocas que ainda não acabaram, com o número
 * de treinadores (para o aviso do dashboard do coordenador; o RLS dá-lhe
 * todas, a um treinador só as suas).
 */
export async function equipasPorAtender(cliente, hoje) {
  const { data, error } = await cliente
    .from('teams')
    .select('id, nome, estado, epoca_id, criado_em, epocas!inner(data_inicio, data_fim), team_coaches(user_id)')
    .in('estado', ['pendente', 'aprovada'])
    .gte('epocas.data_fim', hoje)
  if (error) throw error
  return data.map(t => ({
    id: t.id,
    nome: t.nome,
    estado: t.estado,
    epoca_id: t.epoca_id,
    criado_em: t.criado_em,
    epocaInicio: t.epocas.data_inicio,
    nTreinadores: t.team_coaches?.length ?? 0,
  }))
}

/**
 * Aprova uma proposta: junta primeiro o 2.º treinador (se houver) à equipa
 * ainda pendente e depois aprova; com 2 treinadores o trigger põe-na ativa.
 * Se juntar o treinador falhar, nada muda. Devolve o estado final.
 */
export async function aprovarProposta(cliente, teamId, segundoTreinadorId) {
  if (segundoTreinadorId) {
    const { error } = await cliente
      .from('team_coaches')
      .insert({ team_id: teamId, user_id: segundoTreinadorId })
    if (error) throw error
  }
  return mudarEstadoEquipa(cliente, teamId, 'aprovada')
}

/** Recusa uma proposta: arquivada, com o motivo (o trigger grava quem e quando). */
export async function recusarProposta(cliente, teamId, motivo) {
  const { data, error } = await cliente
    .from('teams')
    .update({ estado: 'arquivada', motivo_recusa: motivo })
    .eq('id', teamId)
    .eq('estado', 'pendente')
    .select('estado')
  if (error) throw error
  if (data.length === 0) throw new Error('A proposta já não está pendente: recarrega a lista.')
}
