// Pausas da época (feriados e férias) pela interface (tarefa 4.2). Só o
// coordenador e o super_admin as gerem (RLS de epoca_pausas); criar, mudar ou
// apagar uma refaz, por trigger, os treinos das séries que saltam pausas.

import { jsArg } from '../ui/escape.js'
import { dataCurta, dataSemDia, formatarHora } from './calendario.js'
import { nTreinos, previsaoSerie } from './series.js'

export const TIPOS_PAUSA = { feriado: 'Feriado', ferias: 'Férias' }

/** 'sex, 25 dez 2026', ou '21 dez 2026 a 3 jan 2027'. */
export function datasPausa({ data_inicio, data_fim }) {
  if (data_fim === data_inicio) return dataCurta(data_inicio, { ano: true })
  return `${dataSemDia(data_inicio, { ano: true })} a ${dataSemDia(data_fim, { ano: true })}`
}

/** Numa época terminada as pausas são só para consulta. */
export function epocaEditavel(epoca, hoje) {
  return Boolean(epoca) && epoca.data_fim >= hoje
}

export function linhaPausa(pausa, { podeEditar, hoje }) {
  return {
    titulo: pausa.nome,
    etiquetas: [{ texto: TIPOS_PAUSA[pausa.tipo] ?? pausa.tipo, classe: `pausa-${pausa.tipo}` }],
    meta: [datasPausa(pausa)],
    acoes: podeEditar
      ? [
          { rotulo: 'Editar', onclick: `editBreak(${jsArg(pausa.id)})` },
          { rotulo: 'Apagar', onclick: `deleteBreak(${jsArg(pausa.id)})`, perigo: true },
        ]
      : [],
    classe: pausa.data_fim < hoje ? 'arquivada' : '',
    atributos: { 'data-pausa-id': pausa.id },
  }
}

/** Valida o formulário; sem data de fim, a pausa é de um dia. */
export function validarPausa(campos, epoca) {
  const falha = (erro) => ({ ok: false, erro })
  const nome = String(campos.nome ?? '').trim()
  if (!campos.data_inicio) return falha('Indica a data.')
  const data_fim = campos.data_fim || campos.data_inicio
  if (data_fim < campos.data_inicio) return falha('O último dia não pode ser antes do primeiro.')
  if (epoca && (campos.data_inicio < epoca.data_inicio || data_fim > epoca.data_fim)) {
    return falha(`A pausa tem de ficar dentro da época (${dataSemDia(epoca.data_inicio, { ano: true })} a ${dataSemDia(epoca.data_fim, { ano: true })}).`)
  }
  if (!TIPOS_PAUSA[campos.tipo]) return falha('Escolhe o tipo.')
  if (!nome) return falha('Indica o nome.')
  return { ok: true, valores: { nome, tipo: campos.tipo, data_inicio: campos.data_inicio, data_fim } }
}

/**
 * Efeito, em todas as equipas, de as pausas da época passarem de antes para
 * depois. Conta só o que muda por causa das pausas.
 *
 * @param {object} p
 * @param {Array} p.series training_series da época que saltam pausas, com equipa (nome)
 * @param {Array} p.eventos treinos dessas séries (carregarEventosSeries)
 * @param {Array} p.antes pausas atuais
 * @param {Array} p.depois pausas depois da alteração
 * @param {string} p.hoje
 * @returns {{ saem: number, entram: number, nEquipas: number, comPresencas: Array, alterados: number }}
 */
export function efeitoPausas({ series, eventos, antes, depois, hoje }) {
  const porSerie = new Map(series.map(s => [s.id, []]))
  for (const e of eventos) porSerie.get(e.series_id)?.push(e)
  const efeito = { saem: 0, entram: 0, comPresencas: [], alterados: 0 }
  const equipas = new Set()
  for (const serie of series) {
    const seus = porSerie.get(serie.id)
    const a = previsaoSerie(serie, { pausas: antes, hoje, eventos: seus })
    const d = previsaoSerie(serie, { pausas: depois, hoje, eventos: seus })
    const diasAntes = new Set(a.dias)
    const saem = d.retirados.filter(e => diasAntes.has(e.data_original)).length
    const entram = d.novos.filter(dia => !diasAntes.has(dia)).length
    // Ficavam na série e o dia passa a ser de pausa: não se mexe neles
    const fora = (lista) => lista.filter(e => e.foraDaSerie && diasAntes.has(e.data_original))
    const presos = fora(d.comPresencas).map(e => ({ ...e, equipa: serie.equipa }))
    const alterados = fora(d.alterados).length
    efeito.saem += saem
    efeito.entram += entram
    efeito.alterados += alterados
    efeito.comPresencas.push(...presos)
    if (saem || entram) equipas.add(serie.team_id)
  }
  return { ...efeito, nEquipas: equipas.size }
}

/** Textos do efeito: { resumo, aviso: null | { titulo, treinos, nota } }. */
export function textosEfeito(efeito) {
  const equipas = `de ${efeito.nEquipas} ${efeito.nEquipas === 1 ? 'equipa' : 'equipas'}`
  const partes = [
    efeito.saem ? `${efeito.saem === 1 ? 'sai' : 'saem'} ${nTreinos(efeito.saem)}` : '',
    efeito.entram ? `${efeito.entram === 1 ? 'volta' : 'voltam'} ${nTreinos(efeito.entram)}` : '',
  ].filter(Boolean)
  const texto = partes.length ? `${partes.join(' e ')} ${equipas}.` : 'nenhum treino por fazer muda.'
  const resumo = texto[0].toUpperCase() + texto.slice(1)
  const detalhes = efeito.alterados
    ? [`${nTreinos(efeito.alterados)} ${efeito.alterados === 1 ? 'alterado à mão fica como está' : 'alterados à mão ficam como estão'}.`]
    : []
  const n = efeito.comPresencas.length
  return {
    resumo,
    detalhes,
    aviso: n === 0 ? null : {
      titulo: n === 1 ? '1 treino com presenças fica como está:' : `${n} treinos com presenças ficam como estão:`,
      treinos: efeito.comPresencas.map(e => `${e.equipa}: ${dataCurta(e.data)} ${formatarHora(e.hora_inicio)}`),
      nota: '',
    },
  }
}

/** Confirmação de apagar uma pausa, com o efeito nos treinos. */
export function textoConfirmarApagarPausa(pausa, efeito) {
  return `Apagar a pausa ${pausa.nome} (${datasPausa(pausa)})?\n\n${textosEfeito(efeito).resumo}`
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export async function carregarPausas(cliente, epocaId) {
  const { data, error } = await cliente
    .from('epoca_pausas')
    .select('id, epoca_id, nome, tipo, data_inicio, data_fim')
    .eq('epoca_id', epocaId)
    .order('data_inicio')
    .order('nome')
  if (error) throw error
  return data
}

/** Séries que saltam pausas nas equipas não arquivadas da época (as que o trigger refaz). */
export async function carregarSeriesDaEpoca(cliente, epocaId) {
  const { data, error } = await cliente
    .from('training_series')
    .select('id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim, saltar_pausas, teams!inner(nome, epoca_id, estado)')
    .eq('saltar_pausas', true)
    .eq('teams.epoca_id', epocaId)
    .neq('teams.estado', 'arquivada')
  if (error) throw error
  return data.map(({ teams, ...s }) => ({ ...s, equipa: teams.nome }))
}

export async function gravarPausa(cliente, { id, epocaId, valores }) {
  const tabela = cliente.from('epoca_pausas')
  const { error } = await (id
    ? tabela.update(valores).eq('id', id)
    : tabela.insert({ epoca_id: epocaId, ...valores })
  ).select('id').single()
  if (error) throw error
}

export async function apagarPausa(cliente, id) {
  const { error } = await cliente.from('epoca_pausas').delete().eq('id', id).select('id').single()
  if (error) throw error
}
