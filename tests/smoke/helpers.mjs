// Utilitários partilhados pelos testes de fumo.
import { expect, test } from '@playwright/test'

// UUID fixos criados por supabase/seed/e2e.sql
export const SEED = {
  equipa: { id: 'e2e00000-0000-4000-8000-000000000001', nome: 'E2E Teste' },
  outraEquipa: { id: 'e2e00000-0000-4000-8000-000000000002', nome: 'E2E Outra Equipa' },
  // Equipa da época 2025/26 treinada pelo e2e_treinador (não aparece no dashboard)
  equipaEpocaAnterior: { id: 'e2e00000-0000-4000-8000-000000000003', nome: 'E2E Época Anterior' },
  // Treino passado (current_date - 14), com presenças marcadas pelo seed
  treinoPassado: 'e2e00000-0000-4000-8000-0000000000e1',
  // Treino futuro (current_date + 2), sem presenças marcadas pelo seed
  treinoFuturo: 'e2e00000-0000-4000-8000-0000000000e5',
  jogoFuturo: 'e2e00000-0000-4000-8000-0000000000e7',
  eventoOutraEquipa: 'e2e00000-0000-4000-8000-0000000000f1',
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

const PAPEIS = {
  treinador: 'E2E_TREINADOR',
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

/**
 * Faz login pelo formulário e espera pelo dashboard com as equipas carregadas.
 * Com { navegar: false } usa o ecrã de login já aberto, sem recarregar a página
 * (ex.: depois de um logout no mesmo separador).
 */
export async function entrar(page, papel, { navegar = true } = {}) {
  const { user, password } = credenciais(papel)
  if (navegar) await page.goto('/')
  await expect(page.locator('#loginScreen')).toBeVisible()
  await page.locator('#username').fill(user)
  await page.locator('#password').fill(password)
  await page.locator('#authBtn').click()
  await expect(page.locator('#dashboardScreen')).toBeVisible()
  // A app usa a classe .loading também para "Nenhuma equipa associada" e para
  // erros, por isso espera-se só que desapareça o "Carregando equipas...".
  await expect(page.locator('#teamsContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
}

/** Abre o calendário de uma equipa a partir do dashboard. */
export async function abrirEquipa(page, nomeEquipa) {
  const cartao = page.locator('.team-card', { hasText: nomeEquipa })
  await cartao.getByRole('button', { name: 'Ver Eventos' }).click()
  await expect(page.locator('#calendarScreen')).toBeVisible()
  await expect(page.locator('#teamName')).toHaveText(nomeEquipa)
  await expect(page.locator('#eventsContainer .loading')).toHaveCount(0)
}
