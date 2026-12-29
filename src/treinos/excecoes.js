// Exceções e cancelamentos de um treino de uma série (tarefa 4.3).
//
// As regras estão na base de dados (events_validar, os CHECK de events e
// attendances_impedir_evento_cancelado): um cancelado tem motivo, um treino
// alterado deixa de seguir a série, e as presenças de um cancelado ficam
// guardadas mas só se consultam. Aqui estão a validação, os avisos e as
// consultas.

import { dataCurta, formatarHora, formatarHorario } from './calendario.js'
import { datasPausa } from './pausas.js'
import { mensagemErroTreinos } from './series.js'

export const MOTIVO_CANCELAMENTO_MAX = 200

/** "1 presença", "9 presenças". */
export const nPresencas = (n) => `${n} ${n === 1 ? 'presença' : 'presenças'}`

const marcadas = (n) => `${nPresencas(n)} ${n === 1 ? 'marcada' : 'marcadas'}`

/** Ações do detalhe do evento: só em treinos de uma série (os jogos são a 4.4). */
export function acoesTreino(evento, podeEditar) {
  if (!podeEditar || evento.tipo !== 'treino' || !evento.series_id) return []
  return evento.estado === 'cancelado' ? ['anular'] : ['alterar', 'cancelar']
}

// ---------------------------------------------------------------------------
// Cancelar e anular
// ---------------------------------------------------------------------------

export function validarMotivoCancelamento(texto) {
  const motivo = String(texto ?? '').trim()
  if (!motivo) return { ok: false, erro: 'Indica o motivo do cancelamento.' }
  if (motivo.length > MOTIVO_CANCELAMENTO_MAX) {
    return { ok: false, erro: `O motivo tem no máximo ${MOTIVO_CANCELAMENTO_MAX} caracteres.` }
  }
  return { ok: true, motivo }
}

/** Aviso da janela de cancelar ('' sem presenças). */
export function textoAvisoCancelar(n) {
  if (n === 0) return ''
  return n === 1
    ? 'Este treino tem 1 presença marcada. Não é apagada, mas deixa de contar para a assiduidade. Se anulares o cancelamento, volta a contar.'
    : `Este treino tem ${marcadas(n)}. Não são apagadas, mas deixam de contar para a assiduidade. Se anulares o cancelamento, voltam a contar.`
}

export function rotuloCancelar(n) {
  return n === 0 ? 'Cancelar treino' : `Cancelar treino com ${nPresencas(n)}`
}

export function textoConfirmarAnular(evento, n) {
  return [
    `Anular o cancelamento do treino de ${dataCurta(evento.data)}, ${formatarHorario(evento.hora_inicio, evento.hora_fim)}?`,
    'O treino volta a ficar agendado e o motivo é apagado.',
    n === 0 ? '' : `${n === 1 ? 'A presença guardada volta' : `As ${n} presenças guardadas voltam`} a contar para a assiduidade.`,
  ].filter(Boolean).join('\n\n')
}

// ---------------------------------------------------------------------------
// Alterar só este treino
// ---------------------------------------------------------------------------

/**
 * Valida o formulário (data, horas e local de um só treino).
 * @returns {{ ok: true, valores: object, mudou: boolean } | { ok: false, erro: string }}
 */
export function validarAlteracao(campos, evento, epoca) {
  const falha = (erro) => ({ ok: false, erro })
  if (!campos.data) return falha('Indica a data.')
  if (epoca && (campos.data < epoca.data_inicio || campos.data > epoca.data_fim)) {
    return falha(`A data tem de ficar dentro da época (${datasPausa(epoca)}).`)
  }
  const hora_inicio = formatarHora(campos.hora_inicio)
  const hora_fim = formatarHora(campos.hora_fim) || null
  if (!hora_inicio) return falha('Indica a hora de início.')
  if (hora_fim && hora_fim <= hora_inicio) return falha('A hora de fim tem de ser depois da hora de início.')
  const local = String(campos.local ?? '').trim()
  if (!local) return falha('Indica o local.')
  return {
    ok: true,
    valores: { data: campos.data, hora_inicio, hora_fim, local },
    mudou: campos.data !== evento.data ||
      hora_inicio !== formatarHora(evento.hora_inicio) ||
      (hora_fim ?? '') !== formatarHora(evento.hora_fim) ||
      local !== (evento.local ?? ''),
  }
}

/**
 * Avisos sobre a nova data, que não impedem de gravar: outro treino da equipa
 * nesse dia (sem contar os cancelados) e pausas da época.
 * @param {string} data nova data
 * @param {object} evento o treino a alterar (sem mudar a data não há avisos)
 * @param {{ eventos: Array, pausas: Array }} contexto
 * @returns {string[]}
 */
export function avisosNovaData(data, evento, { eventos = [], pausas = [] }) {
  if (!data || data === evento.data) return []
  const avisos = []
  const outros = eventos.filter(e =>
    e.id !== evento.id && e.tipo === 'treino' && e.estado !== 'cancelado' && e.data === data)
  if (outros.length > 0) {
    const lista = outros
      .map(e => [formatarHorario(e.hora_inicio, e.hora_fim), e.local].filter(Boolean).join(', '))
      .join('; ')
    avisos.push(`A equipa já tem ${outros.length === 1 ? 'outro treino' : `${outros.length} treinos`} em ${dataCurta(data)}: ${lista}.`)
  }
  for (const p of pausas) {
    if (data < p.data_inicio || data > p.data_fim) continue
    avisos.push(p.data_inicio === p.data_fim
      ? `${dataCurta(data)} é uma pausa da época: ${p.nome}.`
      : `${dataCurta(data)} calha numa pausa da época: ${p.nome} (${datasPausa(p)}).`)
  }
  return avisos
}

/** Nota da janela de alterar. */
export function textoNotaAlterar(n) {
  return 'Muda só este treino, que deixa de acompanhar as alterações da série.' +
    (n === 0 ? '' : ` ${n === 1 ? `Fica com a ${marcadas(1).slice(2)}` : `Fica com as ${marcadas(n)}`}.`)
}

/** Texto do detalhe de um treino alterado ('' se segue a série). */
export function textoAlterado(evento) {
  if (!evento.alterado || evento.estado === 'cancelado') return ''
  const mudouDeDia = evento.data_original && evento.data_original !== evento.data
  return `Treino alterado: não acompanha as mudanças da série.${mudouDeDia ? ` Na série era ${dataCurta(evento.data_original)}.` : ''}`
}

/** Mensagem em português para um erro do Supabase nestas ações. */
export function mensagemErroExcecao(error) {
  const msg = String(error?.message ?? '')
  if (error?.code === 'PGRST116') return 'Este treino mudou entretanto ou não tens permissão. Volta ao calendário e abre-o outra vez.'
  if (/events_motivo_cancelamento_check/.test(msg)) return 'Indica o motivo do cancelamento.'
  if (/events_horas_check/.test(msg)) return 'A hora de fim tem de ser depois da hora de início.'
  return mensagemErroTreinos(error)
}

// ---------------------------------------------------------------------------
// Consultas (o RLS decide quem pode)
// ---------------------------------------------------------------------------

export async function contarPresencas(cliente, eventId) {
  const { count, error } = await cliente
    .from('attendances')
    .select('athlete_id', { count: 'exact', head: true })
    .eq('event_id', eventId)
  if (error) throw error
  return count
}

// O filtro pelo estado apanha o treino que outra pessoa cancelou ou anulou
// entretanto: 0 linhas dá PGRST116.
async function mudarTreino(cliente, eventId, estadoAtual, valores) {
  const { data, error } = await cliente
    .from('events')
    .update(valores)
    .eq('id', eventId)
    .eq('estado', estadoAtual)
    .select('id, estado, alterado')
    .single()
  if (error) throw error
  return data
}

export const cancelarTreino = (cliente, eventId, motivo) =>
  mudarTreino(cliente, eventId, 'agendado', { estado: 'cancelado', motivo_cancelamento: motivo })

export const anularCancelamento = (cliente, eventId) =>
  mudarTreino(cliente, eventId, 'cancelado', { estado: 'agendado', motivo_cancelamento: null })

export const alterarTreino = (cliente, eventId, valores) =>
  mudarTreino(cliente, eventId, 'agendado', valores)
