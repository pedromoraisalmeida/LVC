// Recorrência das séries de treinos (tarefa 4.1).
//
// Espelha a função gerar_eventos_serie da base de dados (migração
// 20261223100000_series_treinos), que é quem cria os treinos de facto. Serve
// para a interface (4.2) mostrar antes de gravar quantos treinos a série vai
// gerar. As regras têm de ficar iguais às do SQL (os testes unitários e os
// testes SQL usam os mesmos casos).
//
// As datas são strings 'AAAA-MM-DD' (date local, Europe/Lisbon) e as contas
// fazem-se com Date.UTC, dia a dia: nunca se somam 24 h a um instante, por
// isso a mudança da hora não mexe nas datas, e as horas da série não mudam.

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/

function paraUTC(iso) {
  const m = RE_DATA.exec(iso ?? '')
  if (!m) throw new Error(`Data inválida: ${iso}`)
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

function deUTC(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

/** Soma n dias de calendário a uma data 'AAAA-MM-DD'. */
export function somarDias(iso, n) {
  const d = new Date(paraUTC(iso))
  d.setUTCDate(d.getUTCDate() + n)
  return deUTC(d.getTime())
}

/** Dia da semana ISO: 1 = segunda … 7 = domingo (como extract(isodow)). */
export function diaDaSemana(iso) {
  const d = new Date(paraUTC(iso)).getUTCDay()
  return d === 0 ? 7 : d
}

/** Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus/Jones/Butcher). */
export function pascoa(ano) {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return deUTC(Date.UTC(ano, mes - 1, dia))
}

/**
 * Feriados nacionais obrigatórios de um ano, por ordem de data (iguais aos de
 * public.feriados_nacionais). Sem Carnaval nem feriado municipal.
 * @returns {Array<{data: string, nome: string}>}
 */
export function feriadosNacionais(ano) {
  const p = pascoa(ano)
  const fixo = (mes, dia) => deUTC(Date.UTC(ano, mes - 1, dia))
  return [
    { data: fixo(1, 1), nome: 'Ano Novo' },
    { data: somarDias(p, -2), nome: 'Sexta-feira Santa' },
    { data: p, nome: 'Páscoa' },
    { data: fixo(4, 25), nome: 'Dia da Liberdade' },
    { data: fixo(5, 1), nome: 'Dia do Trabalhador' },
    { data: somarDias(p, 60), nome: 'Corpo de Deus' },
    { data: fixo(6, 10), nome: 'Dia de Portugal' },
    { data: fixo(8, 15), nome: 'Assunção de Nossa Senhora' },
    { data: fixo(10, 5), nome: 'Implantação da República' },
    { data: fixo(11, 1), nome: 'Todos os Santos' },
    { data: fixo(12, 1), nome: 'Restauração da Independência' },
    { data: fixo(12, 8), nome: 'Imaculada Conceição' },
    { data: fixo(12, 25), nome: 'Natal' },
  ].sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : 0))
}

/**
 * Feriados nacionais que caem dentro de uma época (como os que a migração
 * pré-preenche em epoca_pausas).
 * @returns {Array<{data: string, nome: string}>}
 */
export function feriadosDaEpoca(inicio, fim) {
  const anos = []
  for (let a = Number(inicio.slice(0, 4)); a <= Number(fim.slice(0, 4)); a++) anos.push(a)
  return anos.flatMap(feriadosNacionais).filter(f => f.data >= inicio && f.data <= fim)
}

/**
 * Dias em que a série gera treinos (como gerar_eventos_serie): de hoje ou do
 * início da série, o que for mais tarde, até ao fim; só nos dias da semana da
 * série; e, com saltarPausas, fora das pausas da época.
 *
 * @param {object} serie
 * @param {number[]} serie.diasSemana 1 = segunda … 7 = domingo
 * @param {string} serie.inicio 'AAAA-MM-DD'
 * @param {string} serie.fim 'AAAA-MM-DD'
 * @param {Array<{data_inicio: string, data_fim: string}>} [serie.pausas]
 * @param {boolean} [serie.saltarPausas=true]
 * @param {string|null} [serie.hoje] 'AAAA-MM-DD'; sem ele, gera desde o início
 * @returns {string[]} datas por ordem
 */
export function datasDaSerie({ diasSemana, inicio, fim, pausas = [], saltarPausas = true, hoje = null }) {
  const dias = new Set((diasSemana ?? []).map(Number))
  const desde = hoje && hoje > inicio ? hoje : inicio
  const emPausa = (d) => saltarPausas && pausas.some(p => d >= p.data_inicio && d <= (p.data_fim ?? p.data_inicio))
  const datas = []
  for (let d = desde; d <= fim; d = somarDias(d, 1)) {
    if (dias.has(diaDaSemana(d)) && !emPausa(d)) datas.push(d)
  }
  return datas
}
