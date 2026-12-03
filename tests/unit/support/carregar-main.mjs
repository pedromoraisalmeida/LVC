// Carrega o main.js (script clássico, não módulo) num contexto isolado do Node,
// com os mínimos de browser de que precisa para ser avaliado. Devolve o
// contexto, onde ficam as funções de topo (ex.: ctx.calculatePeriodDates).
//
// É uma ponte temporária: quando o código passar para módulos ES (tarefa 1.4),
// os testes importam as funções diretamente.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const codigo = readFileSync(new URL('../../../main.js', import.meta.url), 'utf8')

export function carregarMain() {
  const silencioso = { log() {}, warn() {}, error() {}, info() {} }
  const ctx = {
    console: silencioso,
    ENV: { SUPABASE_URL: 'http://localhost', SUPABASE_KEY: 'teste' },
    supabase: { createClient: () => ({}) },
    addEventListener() {},
    document: { addEventListener() {} },
  }
  // Date vem sempre do contexto dos testes, para que vi.setSystemTime funcione.
  Object.defineProperty(ctx, 'Date', { get: () => globalThis.Date })
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(codigo, ctx, { filename: 'main.js' })
  return ctx
}
