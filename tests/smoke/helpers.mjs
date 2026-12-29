// Utilitários partilhados pelos testes de fumo.
import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// UUID fixos criados por supabase/seed/e2e.sql
export const SEED = {
  equipa: { id: 'e2e00000-0000-4000-8000-000000000001', nome: 'E2E Teste' },
  outraEquipa: { id: 'e2e00000-0000-4000-8000-000000000002', nome: 'E2E Outra Equipa' },
  // Equipa da época 2025/26 treinada pelo e2e_treinador (não aparece no dashboard)
  equipaEpocaAnterior: { id: 'e2e00000-0000-4000-8000-000000000003', nome: 'E2E Época Anterior' },
  // Treino e1 (dia do seed - 14), com presenças marcadas pelo seed
  treinoPassado: 'e2e00000-0000-4000-8000-0000000000e1',
  // Treino e8 (dia do seed - 45), com um atraso, uma saída antecipada e uma
  // falta justificada (5.1)
  treinoAntigo: 'e2e00000-0000-4000-8000-0000000000e8',
  // Treino e5 (dia do seed + 2), sem presenças marcadas pelo seed. Só é futuro
  // enquanto o seed for recente: os testes não podem contar com isso.
  treinoFuturo: 'e2e00000-0000-4000-8000-0000000000e5',
  jogoFuturo: 'e2e00000-0000-4000-8000-0000000000e7',
  eventoOutraEquipa: 'e2e00000-0000-4000-8000-0000000000f1',
  // Desde a 4.1: série seg/qua 19:15 na E2E Outra Equipa (dia do seed + 20 a
  // + 33), 4 treinos gerados no "Pavilhão Série E2E"; o 1.º passou para as 20:00
  serieOutraEquipa: { id: 'e2e00000-0000-4000-8000-0000000000d1', local: 'Pavilhão Série E2E' },
  atleta: 'Atleta Teste Um',
  // Desde a 2.3 (athlete_teams e athlete_contacts):
  // em vigor em E2E Teste, com contactos do EE
  atletaUm: { id: 'e2e00000-0000-4000-8000-0000000000a1', nome: 'Atleta Teste Um' },
  // saiu de E2E Teste há 10 dias; tem contactos do EE (que o treinador já não vê)
  atletaSaida: { id: 'e2e00000-0000-4000-8000-0000000000a9', nome: 'Atleta Teste Saída' },
  // inscrita em E2E Teste (nº 10, Central e Zona 4) e em E2E Outra Equipa (A7)
  atletaDupla: { id: 'e2e00000-0000-4000-8000-0000000000c1', nome: 'Atleta Dupla' },
  // só em E2E Outra Equipa
  atletasOutraEquipa: ['e2e00000-0000-4000-8000-0000000000b1', 'e2e00000-0000-4000-8000-0000000000b2'],
}

export const PAPEIS = {
  treinador: 'E2E_TREINADOR',
  // O seed cria-o sem password: sem credenciais, o setup salta-o.
  treinador2: 'E2E_TREINADOR2',
  coordenador: 'E2E_COORDENADOR',
  admin: 'E2E_ADMIN',
}

/** Credenciais de um papel, a partir do .env.test. Salta o teste se faltarem. */
export function credenciais(papel) {
  const prefixo = PAPEIS[papel]
  const user = process.env[`${prefixo}_USER`]
  const password = process.env[`${prefixo}_PASSWORD`]
  test.skip(!user || !password, `Faltam ${prefixo}_USER/${prefixo}_PASSWORD no .env.test`)
  return { user, password }
}

/**
 * Regista erros da consola e exceções não apanhadas da página.
 * Chamar antes de navegar; no fim, verificar que a lista está vazia.
 */
export function vigiarConsola(page) {
  const erros = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') erros.push(`console.error: ${msg.text()}`)
  })
  page.on('pageerror', (err) => erros.push(`pageerror: ${err.message}`))
  return erros
}

// Esperas da rede por página (seguirRede), para esperarRede(page).
const redes = new WeakMap()

/**
 * Segue os pedidos da página. A função devolvida (e esperarRede(page)) só
 * acaba quando não há pedidos pendentes há 500 ms. Chamar antes de navegar.
 * Serve para sair da sessão sem cortar pedidos a meio (ficariam sem sessão e
 * davam 401/403 na consola). Não usar waitForLoadState('networkidle') para
 * isto: numa SPA, depois da 1.ª carga da página, resolve logo.
 */
export function seguirRede(page) {
  const pendentes = new Set()
  let ultima = Date.now()
  const mexeu = () => { ultima = Date.now() }
  page.on('request', (r) => { pendentes.add(r); mexeu() })
  page.on('requestfinished', (r) => { pendentes.delete(r); mexeu() })
  page.on('requestfailed', (r) => { pendentes.delete(r); mexeu() })
  const esperar = async () => {
    await expect.poll(() => pendentes.size === 0 && Date.now() - ultima > 500, { timeout: 15_000 }).toBe(true)
  }
  redes.set(page, esperar)
  return esperar
}

/** Espera que a rede da página pare (precisa de seguirRede(page) antes). */
export async function esperarRede(page) {
  const esperar = redes.get(page)
  if (!esperar) throw new Error('Chamar seguirRede(page) antes de navegar')
  await esperar()
}

// --- Sessões ---

// Ficheiros com tokens: fora do Git (.gitignore). Não abrir nem mostrar.
const PASTA_SESSOES = fileURLToPath(new URL('../.auth/', import.meta.url))

/** Ficheiro da sessão guardada de um papel (criado por sessoes.setup.mjs). */
export const ficheiroSessao = (papel) => `${PASTA_SESSOES}${papel}.json`

/** Espera pelo dashboard com as equipas carregadas. */
async function esperarDashboard(page) {
  await expect(page.locator('#dashboardScreen')).toBeVisible()
  // A app usa a classe .loading também para "Nenhuma equipa associada" e para
  // erros, por isso espera-se só que desapareça o "Carregando equipas...".
  await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

const LOGOUT = /\/auth\/v1\/logout/

/**
 * Abre a app com a sessão guardada do papel, sem fazer login, e espera pelo
 * dashboard. Chamada outra vez na mesma página, troca de utilizador (recarrega
 * a app). Um "Sair" nesta página não chega ao servidor: acabaria com a sessão
 * guardada, que os outros testes usam. Para testar o login ou o logout, usar
 * entrarManual.
 */
export async function entrar(page, papel) {
  credenciais(papel) // salta o teste se faltarem: o setup não guardou a sessão
  await page.route(LOGOUT, (route) => route.fulfill({
    status: 204,
    headers: { 'access-control-allow-origin': '*' },
  }))
  await page.context().setStorageState(ficheiroSessao(papel))
  await page.goto('/')
  await esperarDashboard(page)
}

/**
 * Faz login pelo formulário (conta para o limite de logins do Auth) e espera
 * pelo dashboard. Com { navegar: false } usa o ecrã de login já aberto, sem
 * recarregar a página (ex.: depois de um logout no mesmo separador).
 *
 * O "Sair" da app termina todas as sessões do utilizador. Aqui passa a
 * terminar só a desta página (scope=local), para não estragar as guardadas.
 */
export async function entrarManual(page, papel, { navegar = true } = {}) {
  const { user, password } = credenciais(papel)
  await page.route(LOGOUT, (route) => {
    const url = new URL(route.request().url())
    url.searchParams.set('scope', 'local')
    return route.continue({ url: url.href })
  })
  if (navegar) await page.goto('/')
  await expect(page.locator('#loginScreen')).toBeVisible()
  await page.locator('#username').fill(user)
  await page.locator('#password').fill(password)
  await page.locator('#authBtn').click()
  await esperarDashboard(page)
}

/**
 * Dia em que o seed foi corrido ('AAAA-MM-DD'). As datas do seed são relativas
 * a esse dia (current_date), e o treinoPassado fica 14 dias antes. Precisa de
 * uma sessão que veja a equipa E2E Teste.
 */
export async function diaDoSeed(page) {
  const data = await page.evaluate(async (id) => {
    const { data, error } = await supabaseClient.from('events').select('data').eq('id', id).maybeSingle()
    return error ? `erro: ${error.message}` : data?.data ?? null
  }, SEED.treinoPassado)
  expect(data, 'treino passado do seed (correr supabase/seed/e2e.sql)').toMatch(/^\d{4}-\d{2}-\d{2}$/)
  const dia = new Date(`${data}T12:00:00Z`)
  dia.setUTCDate(dia.getUTCDate() + 14)
  return dia.toISOString().slice(0, 10)
}

/**
 * Fixa o relógio do browser ao meio-dia do dia do seed (ou à hora atual, se o
 * meio-dia ainda não chegou), para os testes que
 * dependem de "hoje" (ex.: o período "Mês Atual" do relatório) não dependerem
 * de o seed ter sido corrido há pouco. Só mexe no Date da página; o servidor
 * (tokens, RLS) continua com a hora real.
 */
export async function fixarDiaDoSeed(page) {
  const dia = await diaDoSeed(page)
  // Nunca depois da hora real: com o seed corrido hoje de manhã, o meio-dia
  // ainda não chegou, a app dava o token da sessão guardada como expirado e a
  // renovação falhava (pedidos sem sessão, 401).
  await page.clock.setFixedTime(Math.min(Date.parse(`${dia}T12:00:00Z`), Date.now()))
  return dia
}

/** Abre o calendário de uma equipa a partir do dashboard. */
export async function abrirEquipa(page, nomeEquipa) {
  await linhaDaLista(page, '#teamsContainer', nomeEquipa).locator('.item-abrir').click()
  await expect(page.locator('#calendarScreen')).toBeVisible()
  await expect(page.locator('#teamName')).toHaveText(nomeEquipa)
  await expect(page.locator('#eventsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

/**
 * Linha de um evento no calendário aberto. Liga "Mostrar anteriores", porque
 * por omissão só aparecem os eventos de há 7 dias em diante, e as datas do
 * seed dependem do dia em que foi corrido.
 */
export async function linhaDoEvento(page, eventId) {
  await page.locator('#calendarioMostrarAnteriores').check()
  return page.locator(`#eventsContainer [data-event-id="${eventId}"]`)
}

/** Abre o detalhe de um evento a partir do calendário. */
export async function abrirEvento(page, eventId) {
  await (await linhaDoEvento(page, eventId)).locator('.item-abrir').click()
  await expect(page.locator('#eventDetailsScreen')).toBeVisible()
}

// --- Listas compactas (src/ui/lista.js) ---

const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A linha de uma lista compacta dentro de container, pelo título exato. */
export function linhaDaLista(page, container, titulo) {
  return page.locator(`${container} .item-lista`, {
    has: page.locator('.item-titulo', { hasText: new RegExp(`^${escaparRegex(titulo)}$`) }),
  })
}

/**
 * Nomes das ações de uma linha: as do menu "⋯" (abre-o, lê e fecha com Esc)
 * ou o botão da própria linha. [] se não houver nenhuma.
 */
export async function acoesDaLinha(linha) {
  await expect(linha).toBeVisible()
  const menu = linha.locator('details.menu-acoes')
  if (await menu.count()) {
    await menu.locator('summary').click()
    await expect(menu.locator('.menu-acoes-lista')).toBeVisible()
    const nomes = (await menu.locator('.menu-acoes-item').allTextContents()).map(t => t.trim())
    await linha.page().keyboard.press('Escape')
    await expect(menu.locator('.menu-acoes-lista')).toBeHidden()
    return nomes
  }
  return (await linha.locator('.item-acoes button').allTextContents()).map(t => t.trim())
}

/**
 * Carrega numa ação de uma linha: abre o menu "⋯" se houver, senão usa o botão
 * da linha (que pode ter um aria-label mais longo, ex.: "Editar proposta X").
 */
export async function clicarAcao(linha, nome) {
  await expect(linha).toBeVisible()
  const menu = linha.locator('details.menu-acoes')
  if (await menu.count()) {
    await menu.locator('summary').click()
    await menu.locator('.menu-acoes-lista').getByRole('button', { name: nome, exact: true }).click()
    await expect(menu.locator('.menu-acoes-lista')).toBeHidden()
  } else {
    await linha.locator('.item-acoes').getByRole('button', { name: nome }).click()
  }
}
