// Gestão de atletas e inscrições de uma equipa (tarefa 3.4).
//
// O treinador gere as atletas das suas equipas (pendentes incluídas, A6); o
// coordenador as de todas. "Remover" é registar a saída (saida_em: último dia
// em que a atleta conta); "Apagar" é só do coordenador e só para atletas sem
// presenças registadas (criadas por engano). A base de dados faz cumprir as
// duas regras (RLS e o trigger athletes_impedir_apagar_com_presencas); a
// interface só explica antes de tentar.
//
// criarAtletaInscrita é a porta de entrada para criar atletas (formulário e
// importação por CSV, src/atletas/importacao.js): chama a função criar_atleta_inscrita, que
// cria a atleta, a inscrição e o contacto do EE numa só transação.
//
// As funções puras estão testadas em tests/unit/atletas-gestao.test.mjs.
import { jsArg } from '../ui/escape.js'
import { CODIGOS_POSICAO, formatarPosicoes } from './inscricoes.js'

export const NOME_MAX = 120
export const NUMERO_MAX = 999
export const EE_NOME_MAX = 120
export const EE_TELEFONE_MAX = 20
export const EE_EMAIL_MAX = 254

// ---------------------------------------------------------------------------
// Datas ('AAAA-MM-DD', comparáveis como texto)
// ---------------------------------------------------------------------------

/** '2026-12-11' -> '11/12/2026' (texto vazio sem data). */
export function formatarData(data) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data ?? ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Entrada por omissão de uma inscrição nova: hoje; se a época da equipa ainda
 * não começou, o início da época; se já acabou, o fim (para caber na época).
 */
export function entradaPorOmissao(epoca, hoje) {
  if (epoca?.data_inicio && hoje < epoca.data_inicio) return epoca.data_inicio
  if (epoca?.data_fim && hoje > epoca.data_fim) return epoca.data_fim
  return hoje
}

/** Saída por omissão ao remover: hoje, mas nunca antes da entrada. */
export function saidaPorOmissao(entradaEm, hoje) {
  return entradaEm && entradaEm > hoje ? entradaEm : hoje
}

/** A inscrição está em vigor hoje (ainda conta ou vai contar)? */
export function emVigor(inscricao, hoje) {
  return !inscricao?.saida_em || inscricao.saida_em >= hoje
}

// ---------------------------------------------------------------------------
// Validação do formulário e das linhas do CSV
// ---------------------------------------------------------------------------

const limpar = (v) => String(v ?? '').trim().replace(/\s+/g, ' ')

/** O contacto do EE não tem nenhum campo preenchido? */
export function contactoVazio(contacto) {
  return !limpar(contacto?.ee_nome) && !limpar(contacto?.ee_telefone) && !limpar(contacto?.ee_email)
}

/**
 * Valida os campos de uma atleta e da inscrição.
 * @param {{ nome, numero, posicoes, ano_nascimento, entrada_em, saida_em?,
 *   ee_nome?, ee_telefone?, ee_email? }} campos valores em texto (do formulário)
 * @param {{ anoAtual: number }} opcoes
 * @returns {{ ok: true, valores: { nome, numero, posicoes, ano_nascimento,
 *   entrada_em, contacto: { ee_nome, ee_telefone, ee_email } } } | { ok: false, erro: string }}
 */
export function validarAtleta(campos, { anoAtual }) {
  const nome = limpar(campos.nome)
  if (!nome) return { ok: false, erro: 'Indica o nome da atleta.' }
  if (nome.length > NOME_MAX) return { ok: false, erro: `O nome tem no máximo ${NOME_MAX} caracteres.` }

  const textoNumero = limpar(campos.numero)
  let numero = null
  if (textoNumero) {
    if (!/^\d+$/.test(textoNumero) || Number(textoNumero) > NUMERO_MAX) {
      return { ok: false, erro: `O número é um inteiro de 0 a ${NUMERO_MAX}.` }
    }
    numero = Number(textoNumero)
  }

  const posicoes = [...new Set(campos.posicoes ?? [])]
  const desconhecida = posicoes.find(p => !CODIGOS_POSICAO.includes(p))
  if (desconhecida) return { ok: false, erro: `Posição desconhecida: ${desconhecida}.` }
  posicoes.sort((a, b) => CODIGOS_POSICAO.indexOf(a) - CODIGOS_POSICAO.indexOf(b))

  const textoAno = limpar(campos.ano_nascimento)
  let anoNascimento = null
  if (textoAno) {
    const minimo = anoAtual - 80
    if (!/^\d{4}$/.test(textoAno) || Number(textoAno) < minimo || Number(textoAno) > anoAtual) {
      return { ok: false, erro: `O ano de nascimento tem de estar entre ${minimo} e ${anoAtual}.` }
    }
    anoNascimento = Number(textoAno)
  }

  const entradaEm = limpar(campos.entrada_em)
  if (!DATA_RE.test(entradaEm)) return { ok: false, erro: 'Indica a data de entrada.' }
  if (campos.saida_em && entradaEm > campos.saida_em) {
    return { ok: false, erro: `A entrada não pode ser depois da saída (${formatarData(campos.saida_em)}).` }
  }

  const eeNome = limpar(campos.ee_nome)
  const eeTelefone = limpar(campos.ee_telefone)
  const eeEmail = limpar(campos.ee_email).toLowerCase()
  if (eeNome.length > EE_NOME_MAX) return { ok: false, erro: `O nome do EE tem no máximo ${EE_NOME_MAX} caracteres.` }
  if (eeTelefone && (!/^\+?[\d ]+$/.test(eeTelefone) || eeTelefone.replace(/\D/g, '').length < 9
      || eeTelefone.length > EE_TELEFONE_MAX)) {
    return { ok: false, erro: 'O telefone do EE tem pelo menos 9 algarismos (pode começar por +).' }
  }
  if (eeEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eeEmail) || eeEmail.length > EE_EMAIL_MAX)) {
    return { ok: false, erro: 'O email do EE não parece válido.' }
  }

  return {
    ok: true,
    valores: {
      nome,
      numero,
      posicoes,
      ano_nascimento: anoNascimento,
      entrada_em: entradaEm,
      contacto: { ee_nome: eeNome || null, ee_telefone: eeTelefone || null, ee_email: eeEmail || null },
    },
  }
}

// ---------------------------------------------------------------------------
// Regras de apresentação
// ---------------------------------------------------------------------------

/** Por número (sem número no fim) e depois por nome. */
export function ordenarAtletas(inscricoes) {
  return [...(inscricoes ?? [])].sort((a, b) => {
    const na = a.numero ?? null
    const nb = b.numero ?? null
    if (na !== nb) {
      if (na === null) return 1
      if (nb === null) return -1
      return na - nb
    }
    return String(a.nome ?? '').localeCompare(String(b.nome ?? ''), 'pt')
  })
}

/** Inscrições a mostrar: as em vigor e, se pedido, também as que saíram (no fim). */
export function atletasVisiveis(inscricoes, mostrarSaidas, hoje) {
  const ordenadas = ordenarAtletas(inscricoes)
  const ativas = ordenadas.filter(i => emVigor(i, hoje))
  if (!mostrarSaidas) return ativas
  return [...ativas, ...ordenadas.filter(i => !emVigor(i, hoje))]
}

/**
 * Ações de uma linha: sem saída registada, "remover"; com saída (passada,
 * hoje ou futura), "anular" (a saída), para se poder corrigir uma data
 * errada. O coordenador tem também "apagar".
 */
export function acoesAtleta(inscricao, { coordenador }) {
  const acoes = inscricao.saida_em ? ['anular'] : ['remover']
  if (coordenador) acoes.push('apagar')
  return acoes
}

/** Etiquetas de estado: saída registada, ou entrada futura. */
export function etiquetasAtleta(inscricao, hoje) {
  if (inscricao.saida_em) {
    return [{
      texto: inscricao.saida_em < hoje ? `Saiu a ${formatarData(inscricao.saida_em)}` : `Sai a ${formatarData(inscricao.saida_em)}`,
      classe: 'atleta-saida',
    }]
  }
  if (inscricao.entrada_em && inscricao.entrada_em > hoje) {
    return [{ texto: `Entra a ${formatarData(inscricao.entrada_em)}`, classe: 'estado-pendente' }]
  }
  return []
}

/**
 * Parâmetros de linhaLista (src/ui/lista.js) para uma inscrição. A meta tem
 * sempre 3 partes (número, posições, ano), para as colunas alinharem.
 */
export function linhaAtleta(inscricao, { escalao, coordenador, hoje }) {
  const id = inscricao.athlete_id
  const rotulos = {
    remover: { rotulo: 'Remover', onclick: `showRemoveAthleteForm(${jsArg(id)})`, ariaLabel: `Remover ${inscricao.nome}` },
    anular: { rotulo: 'Anular saída', onclick: `undoAthleteExit(${jsArg(id)})`, ariaLabel: `Anular a saída de ${inscricao.nome}` },
    apagar: { rotulo: 'Apagar', onclick: `deleteAthlete(${jsArg(id)})`, perigo: true, ariaLabel: `Apagar ${inscricao.nome}` },
  }
  return {
    titulo: inscricao.nome,
    etiquetas: etiquetasAtleta(inscricao, hoje),
    meta: [
      inscricao.numero !== null && inscricao.numero !== undefined ? `#${inscricao.numero}` : '',
      formatarPosicoes(inscricao.posicoes, escalao),
      inscricao.ano_nascimento ? String(inscricao.ano_nascimento) : '',
    ],
    abrir: `editAthlete(${jsArg(id)})`,
    acoes: acoesAtleta(inscricao, { coordenador, hoje }).map(a => rotulos[a]),
    classe: emVigor(inscricao, hoje) ? '' : 'arquivada',
    atributos: { 'data-athlete-id': id },
  }
}

/** "10 inscritas", "1 inscrita", e quantas saíram (se houver). */
export function resumoAtletas(inscricoes, hoje) {
  const ativas = (inscricoes ?? []).filter(i => emVigor(i, hoje)).length
  const saidas = (inscricoes ?? []).length - ativas
  const texto = `${ativas} ${ativas === 1 ? 'inscrita' : 'inscritas'}`
  if (saidas === 0) return texto
  return `${texto} · ${saidas} ${saidas === 1 ? 'saiu' : 'saíram'}`
}

/**
 * Pode o coordenador apagar a atleta? Só se não tiver presenças registadas
 * (em nenhuma equipa) nem outras inscrições (apagar a pessoa tirava-a também
 * das outras equipas).
 * @returns {{ ok: true } | { ok: false, motivo: string }}
 */
export function podeApagarAtleta({ nome, nPresencas, nOutrasInscricoes }) {
  if (nPresencas > 0) {
    return {
      ok: false,
      motivo: `${nome} tem ${nPresencas === 1 ? '1 presença registada' : `${nPresencas} presenças registadas`} ` +
        'e não pode ser apagada: apagar só serve para atletas criadas por engano.\n\n' +
        'Usa «Remover» para registar a saída da equipa; as presenças ficam no histórico.',
    }
  }
  if (nOutrasInscricoes > 0) {
    return {
      ok: false,
      motivo: `${nome} está inscrita noutra equipa e não pode ser apagada daqui.\n\n` +
        'Usa «Remover» para registar a saída desta equipa.',
    }
  }
  return { ok: true }
}

export function textoConfirmarApagar(nome) {
  return `Apagar definitivamente ${nome}?\n\nUsa isto só para atletas criadas por engano: ` +
    'a atleta, a inscrição e o contacto do EE desaparecem e não há forma de os recuperar.'
}

/** Nota mostrada no formulário quando o contacto do EE não está disponível. */
export const NOTA_CONTACTO_INDISPONIVEL =
  'Os contactos do encarregado de educação só estão disponíveis enquanto a atleta ' +
  'estiver inscrita numa equipa tua que não esteja arquivada.'

/** Nota quando o nome e o ano não podem ser alterados (mesma regra do contacto). */
export const NOTA_PESSOA_SO_LEITURA =
  'O nome e o ano de nascimento só podem ser alterados enquanto a atleta estiver ' +
  'inscrita numa equipa tua que não esteja arquivada. Podes corrigir a inscrição.'

/** Mensagem em português para um erro do Supabase ao gravar uma atleta. */
export function mensagemErroAtleta(error, { numero } = {}) {
  const msg = String(error?.message ?? error ?? '')
  const codigo = error?.code
  if (codigo === '23505' || /athlete_teams_numero_key/.test(msg)) {
    return numero !== null && numero !== undefined
      ? `O número ${numero} já está atribuído a outra atleta desta equipa.`
      : 'Esse número já está atribuído a outra atleta desta equipa.'
  }
  if (codigo === '23001' || /presenças registadas/.test(msg)) {
    return 'Esta atleta tem presenças registadas e não pode ser apagada. Usa «Remover» para registar a saída.'
  }
  if (/athlete_teams_saida_check/.test(msg)) return 'A data de saída não pode ser anterior à entrada.'
  if (codigo === '23514' && /posicoes/.test(msg)) return 'Posição desconhecida.'
  if (codigo === '23514' && /ano_nascimento/.test(msg)) return 'Ano de nascimento inválido.'
  if (codigo === 'PGRST202' || /criar_atleta_inscrita/.test(msg)) {
    return 'A base de dados ainda não tem a função criar_atleta_inscrita (migração da tarefa 3.4).'
  }
  if (codigo === '42501' || /row-level security/i.test(msg)) {
    return 'Sem permissão para alterar as atletas desta equipa.'
  }
  return msg || 'Erro desconhecido.'
}

// ---------------------------------------------------------------------------
// Consultas (o RLS decide o que cada um vê e pode fazer)
// ---------------------------------------------------------------------------

/** Equipa com o escalão e a época (para o cabeçalho, rótulos e datas). */
export async function carregarEquipaAtletas(cliente, teamId) {
  const { data, error } = await cliente
    .from('teams')
    .select('id, nome, estado, escalao, escaloes(nome), epocas(id, nome, data_inicio, data_fim)')
    .eq('id', teamId)
    .single()
  if (error) throw error
  return {
    id: data.id,
    nome: data.nome,
    estado: data.estado,
    escalao: data.escalao,
    escalaoNome: data.escaloes?.nome ?? data.escalao,
    epoca: data.epocas ?? null,
  }
}

/** Inscrições da equipa (em vigor e passadas), com o nome e o ano da atleta. */
export async function carregarAtletasEquipa(cliente, teamId) {
  const { data, error } = await cliente
    .from('athlete_teams')
    .select('athlete_id, numero, posicoes, entrada_em, saida_em, athletes(nome, ano_nascimento)')
    .eq('team_id', teamId)
  if (error) throw error
  return (data ?? []).map(i => ({
    athlete_id: i.athlete_id,
    nome: i.athletes?.nome ?? 'Atleta sem nome',
    ano_nascimento: i.athletes?.ano_nascimento ?? null,
    numero: i.numero ?? null,
    posicoes: i.posicoes ?? [],
    entrada_em: i.entrada_em,
    saida_em: i.saida_em ?? null,
  }))
}

/**
 * Cria a atleta, a inscrição na equipa e (se vier algum campo) o contacto do
 * EE, numa só transação. Reutilizada pela importação por CSV.
 * @param {{ team_id, nome, numero?, posicoes?, ano_nascimento?, entrada_em?,
 *   contacto?: { ee_nome?, ee_telefone?, ee_email? } }} atleta valores já validados
 * @returns {Promise<string>} id da atleta criada
 */
export async function criarAtletaInscrita(cliente, atleta) {
  const contacto = atleta.contacto ?? {}
  const { data, error } = await cliente.rpc('criar_atleta_inscrita', {
    p_nome: atleta.nome,
    p_team_id: atleta.team_id,
    p_ano_nascimento: atleta.ano_nascimento ?? null,
    p_numero: atleta.numero ?? null,
    p_posicoes: atleta.posicoes ?? [],
    p_entrada_em: atleta.entrada_em ?? null,
    p_ee_nome: contacto.ee_nome ?? null,
    p_ee_telefone: contacto.ee_telefone ?? null,
    p_ee_email: contacto.ee_email ?? null,
  })
  if (error) throw error
  return data
}

/**
 * Contacto do EE de uma atleta, se quem pergunta o puder ver (regra da 2.3,
 * can_edit_athlete). Sem permissão devolve { podeVer: false, contacto: null };
 * com permissão mas sem linha, um contacto vazio.
 */
export async function carregarContacto(cliente, athleteId) {
  const { data: podeVer, error: erroPermissao } = await cliente.rpc('can_edit_athlete', { p_athlete_id: athleteId })
  if (erroPermissao) throw erroPermissao
  if (!podeVer) return { podeVer: false, existe: false, contacto: null }
  const { data, error } = await cliente
    .from('athlete_contacts')
    .select('ee_nome, ee_telefone, ee_email')
    .eq('athlete_id', athleteId)
    .maybeSingle()
  if (error) throw error
  return {
    podeVer: true,
    existe: Boolean(data),
    contacto: {
      ee_nome: data?.ee_nome ?? '',
      ee_telefone: data?.ee_telefone ?? '',
      ee_email: data?.ee_email ?? '',
    },
  }
}

/**
 * Grava a edição: a inscrição nesta equipa, a pessoa (nome e ano) e o
 * contacto do EE. A pessoa e o contacto só se gravam se quem edita os puder
 * alterar (can_edit_athlete, em permissoes.podeVer); sem isso, um treinador
 * pode corrigir a inscrição de uma atleta que já saiu, mas não o nome.
 *
 * Não é uma transação: a inscrição vai primeiro, por ser o passo que mais
 * falha (número repetido); se falhar, nada fica gravado. Cada passo confirma
 * que alterou uma linha (o RLS filtra em silêncio, sem erro).
 * @param {{ podeVer: boolean, existe: boolean }} estadoContacto de carregarContacto
 */
export async function atualizarAtleta(cliente, { athleteId, teamId, valores, estadoContacto }) {
  const semPermissao = () => new Error('Sem permissão para alterar as atletas desta equipa.')

  const inscricao = await cliente
    .from('athlete_teams')
    .update({ numero: valores.numero, posicoes: valores.posicoes, entrada_em: valores.entrada_em })
    .eq('athlete_id', athleteId)
    .eq('team_id', teamId)
    .select('athlete_id')
  if (inscricao.error) throw inscricao.error
  if (!inscricao.data?.length) throw semPermissao()

  if (!estadoContacto?.podeVer) return

  const pessoa = await cliente
    .from('athletes')
    .update({ nome: valores.nome, ano_nascimento: valores.ano_nascimento })
    .eq('id', athleteId)
    .select('id')
  if (pessoa.error) throw pessoa.error
  if (!pessoa.data?.length) throw semPermissao()

  if (estadoContacto.existe) {
    const { error } = await cliente.from('athlete_contacts').update(valores.contacto).eq('athlete_id', athleteId)
    if (error) throw error
  } else if (!contactoVazio(valores.contacto)) {
    const { error } = await cliente.from('athlete_contacts').insert({ athlete_id: athleteId, ...valores.contacto })
    if (error) throw error
  }
}

/** "Remover": regista o último dia em que a atleta conta nesta equipa. */
export async function registarSaida(cliente, athleteId, teamId, saidaEm) {
  const { data, error } = await cliente
    .from('athlete_teams')
    .update({ saida_em: saidaEm })
    .eq('athlete_id', athleteId)
    .eq('team_id', teamId)
    .select('athlete_id')
  if (error) throw error
  if (!data?.length) throw new Error('Sem permissão para alterar as atletas desta equipa.')
}

/** Anula a saída (a atleta volta a contar). Falha se o número já foi dado a outra. */
export async function anularSaida(cliente, athleteId, teamId) {
  return registarSaida(cliente, athleteId, teamId, null)
}

/** Presenças registadas (em todas as equipas) e outras inscrições da atleta. */
export async function dependenciasAtleta(cliente, athleteId, teamId) {
  const [presencas, inscricoes] = await Promise.all([
    cliente.from('attendances').select('event_id', { count: 'exact', head: true }).eq('athlete_id', athleteId),
    cliente.from('athlete_teams').select('team_id', { count: 'exact', head: true })
      .eq('athlete_id', athleteId).neq('team_id', teamId),
  ])
  if (presencas.error) throw presencas.error
  if (inscricoes.error) throw inscricoes.error
  return { nPresencas: presencas.count ?? 0, nOutrasInscricoes: inscricoes.count ?? 0 }
}

/** Apaga a atleta (só o coordenador; a BD recusa se tiver presenças). */
export async function apagarAtleta(cliente, athleteId) {
  const { data, error } = await cliente.from('athletes').delete().eq('id', athleteId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Sem permissão para apagar esta atleta.')
}
