import { expect, test } from '@playwright/test'
import { SEED, entrar, vigiarConsola } from './helpers.mjs'

// Contas criadas no Auth do LVC-dev; o seed (supabase/seed/e2e.sql) define os
// papéis e liga-as às equipas. users.email vem do Auth, em minúsculas.
// (e2e_jogador, se ainda existir no dev, está inativa e não entra aqui.)
const CONTAS_E2E = [
  { email: 'e2e_admin@lvc.local', papel: '👑 Super Admin', equipas: '-' },
  { email: 'e2e_coordenador@lvc.local', papel: '📊 Coordenador', equipas: SEED.equipa.nome },
  { email: 'e2e_treinador@lvc.local', papel: '🏋️ Treinador', equipas: SEED.equipa.nome },
]

test.describe('Gestão de utilizadores', () => {
  test('o super_admin vê os utilizadores e2e com os papéis novos', { tag: '@readonly' }, async ({ page }) => {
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
      // Papel global (users.role): desde a tarefa 2.1, super_admin, coordenador
      // ou treinador.
      await expect(linha.locator('td').nth(2)).toHaveText(conta.papel)
      await expect(linha.locator('td').nth(3)).toHaveText(conta.equipas)
    }

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })
})
