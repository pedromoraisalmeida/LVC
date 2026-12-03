// Datas de início e fim do período do relatório de assiduidade.
// Movida tal como estava do main.js (tarefa 1.4); os testes em
// tests/unit/periodos.test.mjs descrevem o comportamento atual.
export function calculatePeriodDates(period) {
  const today = new Date()
  let start = new Date()

  switch(period) {
    case 'semana':
      start.setDate(today.getDate() - 7)
      break
    case 'mes':
      start.setMonth(today.getMonth() - 1)
      break
    case 'trimestre':
      start.setMonth(today.getMonth() - 3)
      break
    case 'ano':
      start.setFullYear(today.getFullYear() - 1)
      break
  }

  return {
    start: start.toISOString().split('T')[0],
    end: today.toISOString().split('T')[0]
  }
}
