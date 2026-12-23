import { expect, test } from '@playwright/test'
import { SEED, acoesDaLinha, clicarAcao, credenciais, entrar, entrarManual, seguirRede, vigiarConsola } from './helpers.mjs'

// Contas criadas no Auth do LVC-dev; o seed (supabase/seed/e2e.sql) define os
// papéis e liga-as às equipas. A lista mostra o username (sem @lvc.local).
// (e2e_jogador, se ainda existir no dev, está inativa e não entra aqui.)
// As equipas verificam-se com "contém": o LVC-dev pode ter outras equipas
// destas contas, criadas à mão, que o seed não apaga.
const CONTAS_E2E = [
  { username: 'e2e_admin', papel: '👑 Super Admin', equipas: '—' },
  { username: 'e2e_coordenador', papel: '📊 Coordenador', equipas: SEED.equipa.nome },
  { username: 'e2e_treinador', papel: '🏋️ Treinador', equipas: SEED.equipa.nome },
]

/** Abre o ecrã de Gestão a partir do dashboard. */
async function abrirGestao(page) {
  // O botão só aparece depois de o dashboard confirmar o papel em users.
  await page.locator('#managementBtn').click()
  await expect(page.locator('#managementScreen')).toBeVisible()
  await expect(page.locator('#listaUtilizadores')).toBeVisible()
}

/** Linha da lista compacta de uma conta, pelo username. */
function linha(page, username) {
  return page.locator(`#listaUtilizadores .item-lista[data-username="${username}"]`)
}

const papel = (l) => l.locator('.etiqueta').first()
const inativo = (l) => l.locator('.etiqueta.conta-inativa')
const equipas = (l) => l.locator('.conta-equipas')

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
      const l = linha(page, conta.username)
      await expect(l, conta.username).toHaveCount(1)
      // Papel global (users.role): desde a tarefa 2.1, super_admin, coordenador
      // ou treinador.
      await expect(papel(l)).toHaveText(conta.papel)
      await expect(inativo(l)).toHaveCount(0)
      await expect(l.locator('.conta-username')).toHaveText(conta.username)
      await expect(equipas(l)).toContainText(conta.equipas)
    }

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('o super_admin muda papéis; ninguém atua sobre super_admin nem sobre si', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'admin')
    await abrirGestao(page)

    expect(await acoesDaLinha(linha(page, 'e2e_treinador'))).toContain('Passar a coordenador')
    expect(await acoesDaLinha(linha(page, 'e2e_coordenador'))).toEqual(
      expect.arrayContaining(['Passar a treinador', 'Desativar']))
    // A própria conta (super_admin): sem ações
    expect(await acoesDaLinha(linha(page, 'e2e_admin'))).toEqual([])

    expect(erros).toEqual([])
  })

  test('o coordenador entra na Gestão e só gere treinadores', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirGestao(page)

    // "Papel" é só do super_admin
    expect(await acoesDaLinha(linha(page, 'e2e_treinador'))).toEqual(['Repor password', 'Desativar'])
    await expect(page.locator('#usersListContainer .menu-acoes-item', { hasText: /^Passar a/ })).toHaveCount(0)
    // Sem ações sobre o super_admin nem sobre a própria conta
    expect(await acoesDaLinha(linha(page, 'e2e_admin'))).toEqual([])
    expect(await acoesDaLinha(linha(page, 'e2e_coordenador'))).toEqual([])
    // Desde a 3.2 as equipas de cada conta mudam-se no ecrã Equipas: aqui são
    // só de leitura
    await expect(page.locator('#usersListContainer').getByRole('button', { name: 'Equipas' })).toHaveCount(0)
    await expect(equipas(linha(page, 'e2e_treinador'))).toContainText(SEED.equipa.nome)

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

    const erros = vigiarConsola(page)
    const esperarRede = seguirRede(page)
    page.on('dialog', (d) => d.accept())

    // --- criar ---
    await entrarManual(page, 'coordenador')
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
    await expect(linha(page, username)).toBeVisible()
    await expect(inativo(linha(page, username))).toHaveCount(0)
    await expect(papel(linha(page, username))).toHaveText('🏋️ Treinador')

    // A conta nova entra (com o username em maiúsculas)
    await sair(page, esperarRede)
    await tentarLogin(page, username.toUpperCase(), password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    await expect(page.locator('#managementBtn')).toHaveCount(0)

    // --- desativar ---
    await sair(page, esperarRede)
    await entrarManual(page, 'coordenador', { navegar: false })
    await abrirGestao(page)
    await clicarAcao(linha(page, username), 'Desativar')
    await expect(inativo(linha(page, username))).toHaveText('Inativo')
    expect(await acoesDaLinha(linha(page, username))).toContain('Reativar')

    await sair(page, esperarRede)
    await tentarLogin(page, username, password)
    await expect(page.locator('#authError')).toHaveText('❌ Conta desativada. Fala com o coordenador.')
    await expect(page.locator('#dashboardScreen')).toBeHidden()

    // --- reativar ---
    await tentarLogin(page, coord.user, coord.password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()
    await abrirGestao(page)
    await clicarAcao(linha(page, username), 'Reativar')
    await expect(linha(page, username)).toBeVisible()
    await expect(inativo(linha(page, username))).toHaveCount(0)

    await sair(page, esperarRede)
    await tentarLogin(page, username, password)
    await expect(page.locator('#dashboardScreen')).toBeVisible()

    // --- arrumar: a conta fica desativada até o seed a apagar ---
    await sair(page, esperarRede)
    await entrarManual(page, 'coordenador', { navegar: false })
    await abrirGestao(page)
    await clicarAcao(linha(page, username), 'Desativar')
    await expect(inativo(linha(page, username))).toHaveText('Inativo')

    // O login recusado (conta banida) gera um 400 na consola do browser: é esperado.
    expect(erros.filter((e) => !/Failed to load resource.*400/.test(e))).toEqual([])
  })
})
