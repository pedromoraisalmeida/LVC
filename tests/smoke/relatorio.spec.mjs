import { expect, test } from '@playwright/test'
import { SEED, entrar, fixarDiaDoSeed, vigiarConsola } from './helpers.mjs'

// Valores que resultam do seed (supabase/seed/e2e.sql) no período por omissão
// ("Mês Atual", o último mês até hoje): presenças nos treinos e1 (dia do seed
// - 14) e e2 (dia do seed - 7), 8 atletas em cada, 12 'confirmado' e 4
// 'ausente'. O relógio do browser fica no dia do seed (fixarDiaDoSeed), para o
// teste não falhar quando o seed foi corrido há mais de duas semanas.
// DEFEITO CONHECIDO: hoje o relatório não aplica o período nem a equipa (filtra
// em events.data e events.team_id sem !inner, o que no PostgREST só esvazia o
// evento embutido e não tira a presença). Por isso o teste ainda passaria sem
// fixar o relógio; passa a precisar dele quando o defeito for corrigido.
// Se o teste de presenças falhar a meio pode deixar uma marcação no treino
// futuro; voltar a correr o seed repõe os dados.
const ESPERADO = {
  media: '75',
  presencas: '12',
  // DEFEITO CONHECIDO: o seed tem 4 faltas, mas o relatório conta o estado
  // 'falta' e a app grava 'ausente', por isso as faltas aparecem sempre a 0.
  faltas: '0',
  justificadas: '0',
}

// Atletas com uma falta (estado 'ausente') num dos dois treinos.
const COM_UMA_FALTA = ['Atleta Teste Dois', 'Atleta Teste Três', 'Atleta Teste Seis', 'Atleta Teste Sete']
const SEM_FALTAS = ['Atleta Teste Um', 'Atleta Teste Quatro', 'Atleta Teste Cinco', 'Atleta Teste Oito']

test.describe('Relatório de assiduidade', () => {
  test('o treinador vê os cartões e a tabela da equipa E2E Teste', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    page.on('dialog', (d) => {
      erros.push(`alert: ${d.message()}`)
      d.dismiss()
    })

    await entrar(page, 'treinador')
    await fixarDiaDoSeed(page)
    await page.locator('.action-btn', { hasText: 'Assiduidade' }).click()
    await expect(page.locator('#attendanceReportScreen')).toBeVisible()

    await page.locator('#reportTeam').selectOption({ label: SEED.equipa.nome })
    await expect(page.locator('#reportPeriod')).toHaveValue('mes')

    // Cartões
    await expect(page.locator('#kpiAverage')).toHaveText(ESPERADO.media)
    await expect(page.locator('#kpiPresent')).toHaveText(ESPERADO.presencas)
    await expect(page.locator('#kpiAbsent')).toHaveText(ESPERADO.faltas)
    await expect(page.locator('#kpiJustified')).toHaveText(ESPERADO.justificadas)

    // Tabela de detalhes: uma linha por atleta da equipa.
    const linhas = page.locator('#attendanceTableContainer tbody tr')
    await expect(linhas).toHaveCount(8)

    const celula = (nome, coluna) =>
      linhas.filter({ hasText: nome }).locator(`td[data-label="${coluna}"]`)

    for (const nome of SEM_FALTAS) {
      await expect(celula(nome, 'Assiduidade'), nome).toHaveText('100%')
      await expect(celula(nome, 'Presenças'), nome).toHaveText('✅ 2')
    }
    for (const nome of COM_UMA_FALTA) {
      await expect(celula(nome, 'Assiduidade'), nome).toHaveText('50%')
      await expect(celula(nome, 'Presenças'), nome).toHaveText('✅ 1')
      // DEFEITO CONHECIDO: devia ser "❌ 1" (ver ESPERADO.faltas).
      await expect(celula(nome, 'Faltas'), nome).toHaveText('❌ 0')
    }

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })
})
