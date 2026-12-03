import { expect, test } from '@playwright/test'
import { SEED, entrar, vigiarConsola } from './helpers.mjs'

// Contas criadas no Auth do LVC-dev e ligadas pelo seed (supabase/seed/e2e.sql).
// users.email vem do Auth, que o guarda em minúsculas.
const CONTAS_E2E = [
  { email: 'e2e_admin@lvc.local', papel: '👑 Super Admin', equipas: '-' },
  { email: 'e2e_coordenador@lvc.local', papel: '⚽ Jogador', equipas: SEED.equipa.nome },
  { email: 'e2e_treinador@lvc.local', papel: '⚽ Jogador', equipas: SEED.equipa.nome },
  { email: 'e2e_jogador@lvc.local', papel: '⚽ Jogador', equipas: SEED.equipa.nome },
]

test.describe('Gestão de utilizadores', () => {
  test('o super_admin vê os 4 utilizadores e2e', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    page.on('dialog', (d) => {
      erros.push(`alert: ${d.message()}`)
      d.dismiss()
    })

    await entrar(page, 'admin')
    // O botão só aparece depois de o dashboard confirmar users.role = 'super_admin'.
    await page.locator('#managementBtn').click()
    await expect(page.locator('#managementScreen')).toBeVisible()

    const tabela = page.locator('#usersListContainer table')
    await expect(tabela).toBeVisible()

    for (const conta of CONTAS_E2E) {
      const linha = tabela.locator('tbody tr', { hasText: conta.email })
      await expect(linha, conta.email).toHaveCount(1)
      // Colunas: Username, Nome, Papel, Equipas, Ações.
      // O papel global (users.role) de quem não é super_admin é sempre 'jogador';
      // o papel na equipa (user_teams.role) não aparece nesta tabela.
      await expect(linha.locator('td').nth(2)).toHaveText(conta.papel)
      await expect(linha.locator('td').nth(3)).toHaveText(conta.equipas)
    }

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })
})
