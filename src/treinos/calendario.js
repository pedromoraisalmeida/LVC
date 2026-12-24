// Calendário de uma equipa em lista compacta (tarefa 4.2) e formatos de data e
// hora partilhados pelos ecrãs das séries e das pausas.
//
// As datas são strings 'AAAA-MM-DD' e as horas 'HH:MM[:SS]' (como vêm da base
// de dados): formatam-se sem passar por Date, para o fuso não as mudar.

import { jsArg } from '../ui/escape.js'
import { diaDaSemana, somarDias } from './recorrencia.js'

/** Dias para trás que o calendário mostra por omissão (presenças atrasadas). */
export const DIAS_RECENTES = 7

const DIAS_CURTOS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "Hoje" em Lisboa ('AAAA-MM-DD'), como hoje_lisboa() na base de dados. */
export function hojeLisboa(agora = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(agora)
}

/** '18:30:00' -> '18:30'; vazio se não houver hora. */
export function formatarHora(hora) {
  return hora ? String(hora).slice(0, 5) : ''
}

/** '18:30–20:00', ou só '18:30' sem hora de fim. */
export function formatarHorario(inicio, fim) {
  return [formatarHora(inicio), formatarHora(fim)].filter(Boolean).join('–')
}

/** '6 jan', ou '6 jan 2027' com { ano: true }. */
export function dataSemDia(iso, { ano = false } = {}) {
  const [a, m, d] = iso.split('-').map(Number)
  return `${d} ${MESES_CURTOS[m - 1]}${ano ? ` ${a}` : ''}`
}

/** 'qua, 6 jan', ou 'qua, 6 jan 2027' com { ano: true }. */
export function dataCurta(iso, opcoes) {
  return `${DIAS_CURTOS[diaDaSemana(iso) - 1]}, ${dataSemDia(iso, opcoes)}`
}

/**
 * Separa os eventos: os recentes (de há DIAS_RECENTES dias em diante), por
 * ordem de data, e os anteriores, do mais recente para o mais antigo.
 */
export function separarEventos(eventos, hoje) {
  const desde = somarDias(hoje, -DIAS_RECENTES)
  const chave = (e) => `${e.data} ${e.hora_inicio ?? ''}`
  const porOrdem = [...eventos].sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0))
  return {
    recentes: porOrdem.filter(e => e.data >= desde),
    anteriores: porOrdem.filter(e => e.data < desde).reverse(),
  }
}

/** Parâmetros de linhaLista (src/ui/lista.js) para um evento. */
export function linhaEvento(evento) {
  const jogo = evento.tipo === 'jogo'
  const cancelado = evento.estado === 'cancelado'
  // Cancelado (4.3): fica na lista, com a data, a hora e o local riscados
  // (style.css) e o motivo por riscar.
  const riscado = (texto) => (cancelado ? { texto, classe: 'riscado' } : texto)
  const adversario = evento.adversario ? `vs ${evento.adversario}` : ''
  return {
    titulo: dataCurta(evento.data),
    etiquetas: [
      { texto: jogo ? 'Jogo' : 'Treino', classe: jogo ? 'evento-jogo' : 'evento-treino' },
      ...(cancelado ? [{ texto: 'Cancelado', classe: 'evento-cancelado' }]
        : evento.alterado ? [{ texto: 'Alterado', classe: 'evento-alterado' }] : []),
    ],
    meta: [
      riscado(formatarHorario(evento.hora_inicio, evento.hora_fim)),
      cancelado ? [adversario, evento.motivo_cancelamento].filter(Boolean).join(' · ') : adversario,
      riscado(evento.local ?? ''),
    ],
    classe: cancelado ? 'cancelado' : '',
    abrir: `showEventDetails(${jsArg(evento.id)})`,
    pesquisa: evento.notas ?? '',
    atributos: { 'data-event-id': evento.id },
  }
}

/** Nota por baixo da lista quando há anteriores escondidos ('' se não houver). */
export function textoAnteriores(n) {
  if (n === 0) return ''
  return n === 1 ? '1 evento anterior escondido.' : `${n} eventos anteriores escondidos.`
}

/** Eventos de uma equipa (o RLS decide se os pode ver). */
export async function carregarEventos(cliente, teamId) {
  const { data, error } = await cliente
    .from('events')
    .select('id, tipo, data, hora_inicio, hora_fim, local, adversario, notas, estado, motivo_cancelamento, alterado')
    .eq('team_id', teamId)
    .order('data', { ascending: true })
  if (error) throw error
  return data
}
