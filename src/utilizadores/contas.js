// Gestão de contas pela Edge Function admin-users (tarefa 2.5).
// As regras de permissões espelham as da função (supabase/functions/admin-users):
// a interface só mostra o que a função aceita, mas quem decide é a função.

/** Papéis que podem abrir o ecrã de Gestão. */
export const PAPEIS_GESTAO = ['super_admin', 'coordenador']

/** Papéis que o chamador pode criar e gerir (igual ao podeGerir da função). */
export function papeisGeriveis(meuPapel) {
  if (meuPapel === 'super_admin') return ['treinador', 'coordenador']
  if (meuPapel === 'coordenador') return ['treinador']
  return []
}

/**
 * Ações disponíveis numa linha da lista de utilizadores.
 * eu: { id, role }; alvo: { id, role, ativo }.
 * Ninguém atua sobre a própria conta nem sobre contas super_admin.
 */
export function acoesPermitidas(eu, alvo) {
  const nenhuma = { repor: false, desativar: false, reativar: false, papel: false }
  if (!eu || !alvo || eu.id === alvo.id) return nenhuma
  if (!papeisGeriveis(eu.role).includes(alvo.role)) return nenhuma
  return {
    repor: true,
    desativar: alvo.ativo !== false,
    reativar: alvo.ativo === false,
    papel: eu.role === 'super_admin',
  }
}

/** Ordem da lista de contas: ativas primeiro, depois por email (sem alterar a lista). */
export function ordenarContas(contas) {
  return [...contas].sort((a, b) =>
    Number(a.ativo === false) - Number(b.ativo === false) ||
    String(a.email ?? '').localeCompare(String(b.email ?? ''), 'pt-PT'))
}

/** Papel para onde o botão "Papel" muda a conta (só há dois papéis geríveis). */
export function outroPapel(papel) {
  return papel === 'coordenador' ? 'treinador' : 'coordenador'
}

/** Email do Auth a partir do username, sempre em minúsculas. */
export function emailDeUsername(username) {
  return `${String(username ?? '').trim().toLowerCase()}@lvc.local`
}

/** Mensagem para o utilizador a partir de um erro do login. */
export function mensagemErroLogin(error) {
  const codigo = error?.code
  const mensagem = error?.message ?? String(error)
  if (codigo === 'user_banned' || /user is banned/i.test(mensagem)) {
    return 'Conta desativada. Fala com o coordenador.'
  }
  return `Erro: ${mensagem}`
}

/**
 * Chama a Edge Function admin-users. Devolve o corpo da resposta ({ ok: true, ... })
 * ou lança um Error com a mensagem da função (em português).
 */
export async function chamarAdminUsers(client, corpo) {
  const { data, error } = await client.functions.invoke('admin-users', { body: corpo })
  if (!error) {
    if (data && data.ok === false) throw new Error(data.erro || 'Pedido recusado.')
    return data
  }
  let mensagem = error.message
  const resposta = error.context
  if (resposta && typeof resposta.json === 'function') {
    try {
      const c = await resposta.json()
      if (c?.erro) mensagem = c.erro
    } catch {
      // corpo sem JSON: fica a mensagem do supabase-js
    }
  }
  throw new Error(mensagem)
}
