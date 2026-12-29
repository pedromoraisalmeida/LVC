// Presenças de um evento (tarefa 5.1): estados, motivos e gravação. A marcação
// rápida com os 5 estados é a 5.2; aqui os botões são os 3 de sempre.
//
// As regras são da base de dados: motivo só (e sempre) na falta justificada,
// atleta inscrita na equipa na data do evento, e nada muda num evento
// cancelado. Quem marcou e o registo de alterações (attendance_log) são dos
// triggers: a app não os envia.

export const ESTADOS_PRESENCA = [
  { codigo: 'presente', rotulo: 'Presente' },
  { codigo: 'falta', rotulo: 'Falta' },
  { codigo: 'falta_justificada', rotulo: 'Falta justificada' },
  { codigo: 'atraso', rotulo: 'Atraso' },
  { codigo: 'saida_antecipada', rotulo: 'Saída antecipada' },
]

export const MOTIVOS_FALTA = [
  { codigo: 'doenca', rotulo: 'Doença' },
  { codigo: 'escola', rotulo: 'Escola' },
  { codigo: 'lesao', rotulo: 'Lesão' },
  { codigo: 'outro', rotulo: 'Outro' },
]

/** Rótulo dos estados que ainda não têm botão ('' nos outros). */
export function etiquetaSemBotao(estado) {
  if (estado !== 'atraso' && estado !== 'saida_antecipada') return ''
  return ESTADOS_PRESENCA.find(e => e.codigo === estado).rotulo
}

/** Mensagem em português para um erro do Supabase ao gravar uma presença. */
export function mensagemErroPresenca(error) {
  const msg = String(error?.message ?? '')
  if (/attendances_motivo/.test(msg)) return 'Escolhe o motivo da falta justificada.'
  if (error?.code === '42501') return 'Não tens permissão para marcar presenças nesta equipa.'
  return msg || 'Não foi possível gravar a presença.'
}

// ---------------------------------------------------------------------------
// Consultas (o RLS decide quem pode)
// ---------------------------------------------------------------------------

export async function carregarPresencas(cliente, eventId) {
  const { data, error } = await cliente
    .from('attendances')
    .select('athlete_id, estado, motivo, athletes(nome)')
    .eq('event_id', eventId)
  if (error) throw error
  return data
}

/** Marca ou altera a presença de uma atleta (uma por evento e atleta). */
export async function gravarPresenca(cliente, { eventId, athleteId, estado, motivo = null }) {
  const { error } = await cliente
    .from('attendances')
    .upsert({ event_id: eventId, athlete_id: athleteId, estado, motivo }, { onConflict: 'event_id,athlete_id' })
  if (error) throw error
}

/**
 * Tira a marcação, se ainda for a que está no ecrã: se outra pessoa a mudou
 * entretanto, não apaga nada.
 */
export async function apagarPresenca(cliente, { eventId, athleteId, estado }) {
  const { error } = await cliente
    .from('attendances')
    .delete()
    .eq('event_id', eventId)
    .eq('athlete_id', athleteId)
    .eq('estado', estado)
  if (error) throw error
}
