// Séries de treinos de uma equipa pela interface (tarefa 4.2).
//
// Quem cria os treinos é a base de dados (gerar_eventos_serie, por trigger, ao
// gravar a série). previsaoSerie espelha essas regras para mostrar o resultado
// antes de gravar: se o SQL mudar, muda aqui também.

import { jsArg } from '../ui/escape.js'
import { dataCurta, dataSemDia, formatarHora, formatarHorario } from './calendario.js'
import { datasDaSerie } from './recorrencia.js'

export const DIAS_SEMANA = [
  { n: 1, curto: 'Seg', nome: 'Segunda' },
  { n: 2, curto: 'Ter', nome: 'Terça' },
  { n: 3, curto: 'Qua', nome: 'Quarta' },
  { n: 4, curto: 'Qui', nome: 'Quinta' },
  { n: 5, curto: 'Sex', nome: 'Sexta' },
  { n: 6, curto: 'Sáb', nome: 'Sábado' },
  { n: 7, curto: 'Dom', nome: 'Domingo' },
]

export const LOCAL_MAX = 120

/** "1 treino", "3 treinos". */
export const nTreinos = (n) => `${n} ${n === 1 ? 'treino' : 'treinos'}`

/** [1, 3, 5] -> 'Seg, qua e sex'. */
export function rotuloDias(dias) {
  const nomes = DIAS_SEMANA.filter(d => (dias ?? []).map(Number).includes(d.n))
    .map((d, i) => (i === 0 ? d.curto : d.curto.toLowerCase()))
  if (nomes.length < 2) return nomes.join('')
  return `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`
}

export function tituloSerie(serie) {
  return `${rotuloDias(serie.dias_semana)} · ${formatarHorario(serie.hora_inicio, serie.hora_fim)}`
}

/** Só há séries em equipas aprovadas e ativas (A6; as aprovadas, só o coordenador). */
export function equipaAceitaSeries(estado) {
  return estado === 'aprovada' || estado === 'ativa'
}

/** Parâmetros de linhaLista para uma série. nFuturos: treinos a partir de hoje. */
export function linhaSerie(serie, { nFuturos, hoje, podeEditar }) {
  const titulo = tituloSerie(serie)
  const terminada = serie.data_fim < hoje
  return {
    titulo,
    etiquetas: terminada ? [{ texto: 'Terminada', classe: 'conta-inativa' }] : [],
    meta: [
      serie.local,
      `${dataSemDia(serie.data_inicio)} a ${dataSemDia(serie.data_fim)}`,
      terminada ? '' : `${nTreinos(nFuturos)} por fazer`,
    ],
    acoes: podeEditar
      ? [
          { rotulo: 'Editar', onclick: `editSeries(${jsArg(serie.id)})` },
          { rotulo: 'Apagar', onclick: `deleteSeries(${jsArg(serie.id)})`, perigo: true },
        ]
      : [],
    classe: terminada ? 'arquivada' : '',
    atributos: { 'data-series-id': serie.id },
  }
}

/**
 * Valida o formulário (as regras são as de training_series).
 * @returns {{ ok: true, valores: object } | { ok: false, erro: string }}
 */
export function validarSerie(campos, epoca) {
  const falha = (erro) => ({ ok: false, erro })
  const dias = [...new Set((campos.dias_semana ?? []).map(Number))].sort((a, b) => a - b)
  if (dias.length === 0) return falha('Escolhe pelo menos um dia da semana.')
  if (!campos.hora_inicio) return falha('Indica a hora de início.')
  if (campos.hora_fim && formatarHora(campos.hora_fim) <= formatarHora(campos.hora_inicio)) {
    return falha('A hora de fim tem de ser depois da hora de início.')
  }
  const local = String(campos.local ?? '').trim()
  if (!campos.data_inicio || !campos.data_fim) return falha('Indica o período da série.')
  if (campos.data_fim < campos.data_inicio) return falha('O fim do período não pode ser antes do início.')
  if (epoca && (campos.data_inicio < epoca.data_inicio || campos.data_fim > epoca.data_fim)) {
    return falha(`O período tem de ficar dentro da época (${dataSemDia(epoca.data_inicio, { ano: true })} a ${dataSemDia(epoca.data_fim, { ano: true })}).`)
  }
  if (!local) return falha('Indica o local.')
  return {
    ok: true,
    valores: {
      dias_semana: dias,
      hora_inicio: formatarHora(campos.hora_inicio),
      hora_fim: campos.hora_fim ? formatarHora(campos.hora_fim) : null,
      local,
      data_inicio: campos.data_inicio,
      data_fim: campos.data_fim,
      saltar_pausas: Boolean(campos.saltar_pausas),
    },
  }
}

/**
 * O que acontece aos treinos se a série ficar com estes valores (as mesmas
 * regras de gerar_eventos_serie).
 *
 * @param {object} serie valores de training_series (os de validarSerie)
 * @param {object} contexto
 * @param {Array} contexto.pausas epoca_pausas da época
 * @param {string} contexto.hoje 'AAAA-MM-DD' em Lisboa
 * @param {Array} [contexto.eventos] treinos que a série já tem (ver
 *   carregarEventosSeries), cada um com temPresencas
 * @returns {{ dias: string[], total: number, novos: string[], atualizados: string[],
 *   retirados: Array, mantidos: Array, comPresencas: Array, alterados: Array,
 *   cancelados: Array, saltados: Array<{data, nome}> }}
 *   total: treinos por fazer com que a série fica (sem os cancelados).
 *   comPresencas e alterados levam foraDaSerie = true quando a série deixa de
 *   ter treino no dia de onde vieram.
 */
export function previsaoSerie(serie, { pausas = [], hoje, eventos = [] }) {
  const base = {
    diasSemana: serie.dias_semana, inicio: serie.data_inicio, fim: serie.data_fim, pausas, hoje,
  }
  const dias = datasDaSerie({ ...base, saltarPausas: serie.saltar_pausas })
  const naSerie = new Set(dias)
  const igual = (e) => naSerie.has(e.data_original) && e.data === e.data_original &&
    formatarHora(e.hora_inicio) === formatarHora(serie.hora_inicio) &&
    formatarHora(e.hora_fim) === formatarHora(serie.hora_fim) &&
    e.local === serie.local

  const mantidos = []
  const comPresencas = []
  const alterados = []
  const cancelados = []
  const saem = []
  const ocupados = new Set() // dias da série que já têm treino e não se geram outra vez
  for (const e of eventos) {
    const marcado = { ...e, foraDaSerie: !naSerie.has(e.data_original) }
    if (e.data < hoje) { /* passado: não muda */ }
    else if (e.temPresencas) comPresencas.push(marcado)
    else if (e.estado === 'cancelado') cancelados.push(marcado)
    else if (e.alterado) alterados.push(marcado)
    else if (igual(e)) mantidos.push(e)
    else { saem.push(e); continue }
    ocupados.add(e.data_original)
  }

  const criados = dias.filter(d => !ocupados.has(d))
  const diasQueSaem = new Set(saem.map(e => e.data_original))
  const porGerar = new Set(criados)
  return {
    dias,
    // Um treino com presenças pode também estar cancelado: não se conta
    total: criados.length + mantidos.length + alterados.length +
      comPresencas.filter(e => e.estado !== 'cancelado').length,
    novos: criados.filter(d => !diasQueSaem.has(d)),
    atualizados: criados.filter(d => diasQueSaem.has(d)),
    retirados: saem.filter(e => !porGerar.has(e.data_original)),
    mantidos,
    comPresencas,
    alterados,
    cancelados,
    saltados: serie.saltar_pausas
      ? datasDaSerie({ ...base, saltarPausas: false }).filter(d => !naSerie.has(d)).map(data => ({
          data, nome: pausas.find(p => data >= p.data_inicio && data <= p.data_fim)?.nome ?? '',
        }))
      : [],
  }
}

const rotuloTreino = (e) => `${dataCurta(e.data)} ${formatarHora(e.hora_inicio)}`

/**
 * Textos da pré-visualização (sem HTML).
 * @returns {{ resumo: string, detalhes: string[], aviso: null | { titulo: string,
 *   treinos: string[], nota: string } }}
 */
export function textosPrevisao(p, { edicao }) {
  const intervalo = p.dias.length === 0 ? ''
    : p.dias.length === 1 ? `, a ${dataSemDia(p.dias[0])}`
      : `, de ${dataSemDia(p.dias[0])} a ${dataSemDia(p.dias.at(-1))}`
  const detalhes = []
  let resumo
  if (!edicao) {
    resumo = p.total === 0
      ? 'Esta série não gera nenhum treino: não há dias destes a partir de hoje no período escolhido.'
      : `${p.total === 1 ? 'Vai ser criado' : 'Vão ser criados'} ${nTreinos(p.total)}${intervalo}.`
  } else {
    resumo = p.total === 0
      ? 'A série fica sem treinos por fazer.'
      : `A série fica com ${nTreinos(p.total)} por fazer${intervalo}.`
    const partes = [
      p.novos.length ? `${p.novos.length} ${p.novos.length === 1 ? 'novo' : 'novos'}` : '',
      p.atualizados.length ? `${p.atualizados.length} ${p.atualizados.length === 1 ? 'atualizado' : 'atualizados'}` : '',
      p.retirados.length ? `${p.retirados.length} ${p.retirados.length === 1 ? 'retirado' : 'retirados'}` : '',
    ].filter(Boolean)
    detalhes.push(partes.length ? `${partes.join(', ')}. Os treinos passados não mudam.` : 'Nenhum treino muda.')
  }
  if (p.saltados.length > 0) {
    const nomes = [...new Set(p.saltados.map(s => s.nome))]
    detalhes.push(`${p.saltados.length === 1 ? 'Saltado 1 dia' : `Saltados ${p.saltados.length} dias`}: ${nomes.join(', ')}.`)
  }
  const outros = [
    p.alterados.length ? `${p.alterados.length} ${p.alterados.length === 1 ? 'alterado' : 'alterados'} à mão` : '',
    p.cancelados.length ? `${p.cancelados.length} ${p.cancelados.length === 1 ? 'cancelado' : 'cancelados'}` : '',
  ].filter(Boolean)
  if (outros.length > 0) detalhes.push(`Também ficam como estão: ${outros.join(' e ')}.`)

  let aviso = null
  if (p.comPresencas.length > 0) {
    const n = p.comPresencas.length
    const nFora = p.comPresencas.filter(e => e.foraDaSerie).length
    aviso = {
      titulo: n === 1 ? '1 treino com presenças fica como está:' : `${n} treinos com presenças ficam como estão:`,
      treinos: p.comPresencas.map(rotuloTreino),
      nota: nFora === 0 ? ''
        : n === 1 ? 'É num dia que a série deixa de ter e junta-se aos outros treinos.'
          : nFora === 1 ? '1 deles é num dia que a série deixa de ter e junta-se aos outros treinos.'
            : `${nFora} deles são em dias que a série deixa de ter e juntam-se aos outros treinos.`,
    }
  }
  return { resumo, detalhes, aviso }
}

/** Confirmação de apagar a série (regras de training_series_limpar). */
export function textoConfirmarApagarSerie(serie, eventos, hoje) {
  const saem = eventos.filter(e => e.data >= hoje && !e.temPresencas).length
  const ficam = eventos.length - saem
  return [
    `Apagar a série ${tituloSerie(serie)}?`,
    saem === 0 ? 'Não há treinos por fazer para retirar.'
      : `${saem === 1 ? 'Sai 1 treino' : `Saem ${saem} treinos`} do calendário, a partir de hoje.`,
    ficam === 0 ? ''
      : `${ficam === 1 ? 'Fica 1 treino' : `Ficam ${ficam} treinos`} no calendário (passados ou com presenças).`,
    'Para acabar a série mais cedo, edita-a e muda o fim do período.',
  ].filter(Boolean).join('\n\n')
}

/** Mensagem em português para um erro do Supabase (séries e pausas). */
export function mensagemErroTreinos(error) {
  const msg = String(error?.message ?? error ?? '')
  const codigo = error?.code
  if (codigo === '42501' || codigo === 'PGRST116' || /row-level security/i.test(msg)) {
    return 'Sem permissão para fazer esta alteração (ou já não existe).'
  }
  if (codigo === '23505' && /epoca_pausas/.test(msg)) return 'Já existe uma pausa com esse nome nessa data.'
  if (/training_series_horas_check/.test(msg)) return 'A hora de fim tem de ser depois da hora de início.'
  if (['42P01', 'PGRST205', 'PGRST202', '42703'].includes(codigo)) {
    return 'A base de dados ainda não tem as séries de treinos (migração da tarefa 4.1).'
  }
  return msg || 'Erro desconhecido.'
}

// ---------------------------------------------------------------------------
// Consultas (o RLS decide o que cada um vê e pode fazer)
// ---------------------------------------------------------------------------

const COLUNAS_SERIE =
  'id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim, saltar_pausas'

export async function carregarSeries(cliente, teamId) {
  const { data, error } = await cliente
    .from('training_series')
    .select(COLUNAS_SERIE)
    .eq('team_id', teamId)
    .order('data_fim', { ascending: false })
    .order('data_inicio', { ascending: true })
  if (error) throw error
  return data
}

/** O utilizador pode editar o calendário da equipa? (a mesma função do RLS) */
export async function podeEditarCalendario(cliente, teamId) {
  const { data, error } = await cliente.rpc('can_edit_calendar', { p_team_id: teamId })
  if (error) throw error
  return data === true
}

const PAGINA = 1000 // máximo de linhas por pedido do PostgREST

/**
 * Treinos de um conjunto de séries, com temPresencas. Com desde, só os que
 * são (ou eram, na série) dessa data em diante.
 */
export async function carregarEventosSeries(cliente, seriesIds, { desde } = {}) {
  if (seriesIds.length === 0) return []
  const todos = []
  for (let i = 0; ; i += PAGINA) {
    let consulta = cliente
      .from('events')
      .select('id, series_id, data, data_original, hora_inicio, hora_fim, local, estado, alterado, attendances(athlete_id)')
      .in('series_id', seriesIds)
      .limit(1, { referencedTable: 'attendances' })
    if (desde) consulta = consulta.or(`data.gte.${desde},data_original.gte.${desde}`)
    const { data, error } = await consulta.order('data').order('id').range(i, i + PAGINA - 1)
    if (error) throw error
    todos.push(...data.map(({ attendances, ...e }) => ({ ...e, temPresencas: attendances.length > 0 })))
    if (data.length < PAGINA) return todos
  }
}

/** Cria (sem id) ou edita a série; os triggers geram os treinos. Devolve o id. */
export async function gravarSerie(cliente, { id, teamId, valores }) {
  const tabela = cliente.from('training_series')
  const { data, error } = await (id
    ? tabela.update(valores).eq('id', id)
    : tabela.insert({ team_id: teamId, ...valores })
  ).select('id').single()
  if (error) throw error
  return data.id
}

export async function apagarSerie(cliente, id) {
  const { error } = await cliente.from('training_series').delete().eq('id', id).select('id').single()
  if (error) throw error
}

/** Treinos por fazer da série, contados na base de dados (depois de gravar). */
export async function contarPorFazer(cliente, serieId, hoje) {
  const { count, error } = await cliente
    .from('events')
    .select('id', { count: 'exact', head: true })
    .eq('series_id', serieId)
    .eq('estado', 'agendado')
    .gte('data', hoje)
  if (error) throw error
  return count
}
