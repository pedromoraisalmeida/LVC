import { expect, test } from '@playwright/test'
import { SEED, credenciais, entrar, vigiarConsola } from './helpers.mjs'

// Contas criadas no Auth do LVC-dev; o seed (supabase/seed/e2e.sql) define os
// papéis e liga-as às equipas. users.email vem do Auth, em minúsculas.
// (e2e_jogador, se ainda existir no dev, está inativa e não entra aqui.)
const CONTAS_E2E = [
  { email: 'e2e_admin@lvc.local', papel: '👑 Super Admin', equipas: '-' },
  { email: 'e2e_coordenador@lvc.local', papel: '📊 Coordenador', equipas: SEED.equipa.nome },
  { email: 'e2e_treinador@lvc.local', papel: '🏋️ Treinador', equipas: SEED.equipa.nome },
]

// Colunas da tabela: Username, Nome, Papel, Estado, Equipas, Ações.
const COL = { papel: 2, estado: 3, equipas: 4, acoes: 5 }

/** Abre o ecrã de Gestão a partir do dashboard. */
async function abrirGestao(page) {
  // O botão só aparece depois de o dashboard confirmar o papel em users.
  await page.locator('#managementBtn').click()
  await expect(page.locator('#managementScreen')).toBeVisible()
  await expect(page.locator('#usersListContainer table')).toBeVisible()
}

function linha(page, email) {
  return page.locator('#usersListContainer tbody tr', { hasText: email })
}

/**
 * Segue os pedidos da página. esperar() devolve quando não há pedidos pendentes
 * há 500 ms. O dashboard faz várias consultas seguidas (sessão, equipas, papel);
 * sair a meio deixa-as correr sem sessão e enche a consola de 401/403.
 */
function seguirRede(page) {
  const pendentes = new Set()
  let ultima = Date.now()
  const mexeu = () => { ultima = Date.now() }
  page.on('request', (r) => { pendentes.add(r); mexeu() })
  page.on('requestfinished', (r) => { pendentes.delete(r); mexeu() })
  page.on('requestfailed', (r) => { pendentes.delete(r); mexeu() })
  return async function esperar() {
    await expect.poll(() => pendentes.size === 0 && Date.now() - ultima > 500, { timeout: 15_000 }).toBe(true)
  }
}

/** Da Gestão ou do dashboard para o ecrã de login (Voltar + Sair). */
async function sair(page, esperarRede) {
  if (await page.locator('#managementScreen').isVisible()) {
    await page.locator('#managementScreen .btn-back').click()
  }
  await expect(page.locator('#dashboardScreen')).toBeVisible()
  await esperarRede()
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page.locator('#loginScreen')).toBeVisible()
}

/** Preenche o formulário de login sem esperar pelo resultado. */
async function tentarLogin(page, user, password) {
  await page.locator('#username').fill(user)
  await page.locator('#password').fill(password)
  await page.locator('#authBtn').click()
}

test.describe('Gestão de utilizadores', () => {
  test('o super_admin vê os utilizadores e2e com os papéis novos', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    page.on('dialog', (d) => {
      erros.push(`alert: ${d.message()}`)
      d.dismiss()
    })

    await entrar(page, 'admin')
    await abrirGestao(page)

    for (const conta of CONTAS_E2E) {
      const l = linha(page, conta.email)
      await expect(l, conta.email).toHaveCount(1)
      // Papel global (users.role): desde a tarefa 2.1, super_admin, coordenador
      // ou treinador.
      await expect(l.locator('td').nth(COL.papel)).toHaveText(conta.papel)
      await expect(l.locator('td').nth(COL.estado)).toHaveText('Ativo')
      await expect(l.locator('td').nth(COL.equipas)).toHaveText(conta.equipas)
    }

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('o super_admin muda papéis; ninguém atua sobre super_admin nem sobre si', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'admin')
    await abrirGestao(page)

    const acoes = (email) => linha(page, email).locator('td').nth(COL.acoes)
    await expect(acoes('e2e_treinador@lvc.local').getByRole('button', { name: 'Passar a coordenador' })).toBeVisible()
    await expect(acoes('e2e_coordenador@lvc.local').getByRole('button', { name: 'Passar a treinador' })).toBeVisible()
    await expect(acoes('e2e_coordenador@lvc.local').getByRole('button', { name: 'Desativar' })).toBeVisible()
    // A própria conta (super_admin): sem botões
    await expect(acoes('e2e_admin@lvc.local').getByRole('button')).toHaveCount(0)

    expect(erros).toEqual([])
  })

  test('o coordenador entra na Gestão e só gere treinadores', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirGestao(page)

    const acoes = (email) => linha(page, email).locator('td').nth(COL.acoes)
    const treinador = acoes('e2e_treinador@lvc.local')
    await expect(treinador.getByRole('button', { name: 'Repor password' })).toBeVisible()
    await expect(treinador.getByRole('button', { name: 'Desativar' })).toBeVisible()
    // "Papel" é só do super_admin
    await expect(page.getByRole('button', { name: /^Passar a/ })).toHaveCount(0)
    // Sem ações sobre o super_admin nem sobre a própria conta
    await expect(acoes('e2e_admin@lvc.local').getByRole('button')).toHaveCount(0)
    // Desde a 3.2 as equipas de cada conta mudam-se no ecrã Equipas: aqui a
    // coluna é só de leitura
    await expect(page.locator('#usersListContainer').getByRole('button', { name: 'Equipas' })).toHaveCount(0)
    await expect(linha(page, 'e2e_treinador@lvc.local').locator('td').nth(COL.equipas)).toHaveText(SEED.equipa.nome)
    await expect(acoes('e2e_coordenador@lvc.local').getByRole('button', { name: /Desativar|Repor password/ })).toHaveCount(0)

    // O formulário de criar só oferece "treinador" e não pede password
    await page.getByRole('button', { name: '➕ Novo Utilizador' }).click()
    await expect(page.locator('#newRole option')).toHaveCount(1)
    await expect(page.locator('#newRole')).toHaveValue('treinador')
    await expect(page.locator('#usersListContainer input[type="password"]')).toHaveCount(0)

    expect(erros).toEqual([])
  })

  // Escreve no LVC-dev: cria uma conta e2e_tmp_<timestamp> e deixa-a desativada.
  // A Edge Function não apaga contas; o seed apaga as e2e_tmp_* (tests/README.md).
  test('o coordenador cria, desativa e reativa um treinador pela interface', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const coord = credenciais('coordenador')
    const username = `e2e_tmp_${Date.now()}`
    const email = `${username}@lvc.local`

    const erros = vigiarConsola(page)
    const esperarRede = seguirRede(page)
    page.on('dialog', (d) => d.accept())

    // --- criar ---
    await entrar(page, 'coordenador')
    await abrirGestao(page)
    await page.getByRole('button', { name: '➕ Novo Utilizador' }).click()
    // Em maiúsculas de propósito: a conta fica em minúsculas.
    await page.locator('#newUsername').fill(username.toUpperCase())
    await page.locator('#newName').fill(`Teste ${testInfo.project.name}`)
    await page.locator('#createUserBtn').click()

    const campoPassword = page.locator('#passwordGerada')
    await expect(campoPassword).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('#usernameGerado')).toHaveText(username)
    const password = await campoPassword.inputValue()
    expect(password).toHaveLength(12)

    await page.getByRole('button', { name: '📋 Copiar password' }).click()
    await expect(page.locator('#passwordCopiada')).not.toBeEmpty()

    await page.getByRole('button', { name: 'Voltar à lista' }).click()
    await expect(linha(page, email).locator('td').nth(COL.estado)).toHaveText('Ativo')
    await expect(linha(page, email).locator('td').nth(COL.papel)).toHaveText('🏋️ Treinador')

    // A conta nova entra (com o username em maiúsculas)
    await sair(page, esperarRede)
    await tentarLogin(page, username.toUpperCase(), password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    await expect(page.locator('#managementBtn')).toHaveCount(0)

    // --- desativar ---
    await sair(page, esperarRede)
    await entrar(page, 'coordenador', { navegar: false })
    await abrirGestao(page)
    await linha(page, email).getByRole('button', { name: 'Desativar' }).click()
    await expect(linha(page, email).locator('td').nth(COL.estado)).toHaveText('Inativo')
    await expect(linha(page, email).getByRole('button', { name: 'Reativar' })).toBeVisible()

    await sair(page, esperarRede)
    await tentarLogin(page, username, password)
    await expect(page.locator('#authError')).toHaveText('❌ Conta desativada. Fala com o coordenador.')
    await expect(page.locator('#dashboardScreen')).toBeHidden()

    // --- reativar ---
    await tentarLogin(page, coord.user, coord.password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    await abrirGestao(page)
    await linha(page, email).getByRole('button', { name: 'Reativar' }).click()
    await expect(linha(page, email).locator('td').nth(COL.estado)).toHaveText('Ativo')

    await sair(page, esperarRede)
    await tentarLogin(page, username, password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()

    // --- arrumar: a conta fica desativada até o seed a apagar ---
    await sair(page, esperarRede)
    await entrar(page, 'coordenador', { navegar: false })
    await abrirGestao(page)
    await linha(page, email).getByRole('button', { name: 'Desativar' }).click()
    await expect(linha(page, email).locator('td').nth(COL.estado)).toHaveText('Inativo')

    // O login recusado (conta banida) gera um 400 na consola do browser: é esperado.
    expect(erros.filter((e) => !/Failed to load resource.*400/.test(e))).toEqual([])
  })
})
