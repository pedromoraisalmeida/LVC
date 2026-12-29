import { expect, test } from '@playwright/test'
import { SEED, entrar, fixarDiaDoSeed, linhaDaLista, vigiarConsola } from './helpers.mjs'

// Valores que resultam do seed (supabase/seed/e2e.sql), com o relógio do
// browser no dia do seed (fixarDiaDoSeed):
// - E2E Teste: treinos e1 (dia - 14) e e2 (dia - 7), 8 atletas em cada, 12
//   'presente' e 4 'falta'; treino e8 (dia - 45, fora do "Mês Atual" e dentro
//   do "Trimestre"): 2 'presente', 1 'atraso' e 1 'saida_antecipada' (contam
//   como presença, A3), 3 'falta' e 1 'falta_justificada'.
// - E2E Outra Equipa: treino f0 (dia - 4): Outra Um e Atleta Dupla presentes,
//   Outra Dois ausente. A Atleta Dupla está inscrita nas duas equipas, mas só
//   tem presenças na Outra Equipa: não pode aparecer no relatório de E2E Teste.
// O coordenador vê as presenças de todas as equipas (RLS), por isso é com ele
// que se verifica o filtro pela equipa; o treinador nem recebe as da outra.

const COM_UMA_FALTA = ['Atleta Teste Dois', 'Atleta Teste Três', 'Atleta Teste Seis', 'Atleta Teste Sete']
const SEM_FALTAS = ['Atleta Teste Um', 'Atleta Teste Quatro', 'Atleta Teste Cinco', 'Atleta Teste Oito']

const LISTA = '#relatorioAtletas'

async function abrirRelatorio(page, papel) {
  const erros = vigiarConsola(page)
  page.on('dialog', (d) => {
    erros.push(`alert: ${d.message()}`)
    d.dismiss()
  })
  await entrar(page, papel)
  await fixarDiaDoSeed(page)
  await page.locator('.action-btn', { hasText: 'Assiduidade' }).click()
  await expect(page.locator('#attendanceReportScreen')).toBeVisible()
  return erros
}

async function escolher(page, equipa, periodo) {
  await page.locator('#reportTeam').selectOption({ label: equipa })
  await page.locator('#reportPeriod').selectOption(periodo)
}

async function verificarKpis(page, { media, presencas, faltas, justificadas }) {
  await expect(page.locator('#kpiAverage')).toHaveText(`${media}%`)
  await expect(page.locator('#kpiPresent')).toHaveText(String(presencas))
  await expect(page.locator('#kpiAbsent')).toHaveText(String(faltas))
  await expect(page.locator('#kpiJustified')).toHaveText(String(justificadas))
}

/** Verifica a linha de uma atleta: percentagem e presenças/faltas/justificadas. */
async function verificarAtleta(page, nome, pct, p, f, j) {
  const linha = linhaDaLista(page, LISTA, nome)
  await expect(linha, nome).toHaveCount(1)
  await expect(linha.locator('.etiqueta'), nome).toHaveText(`${pct}%`)
  await expect(linha.locator('.parte-presencas'), nome).toHaveText(`✅ ${p}`)
  await expect(linha.locator('.parte-faltas'), nome).toHaveText(`❌ ${f}`)
  await expect(linha.locator('.parte-justificadas'), nome).toHaveText(`📝 ${j}`)
  await expect(linha.locator('.barra-assiduidade-fill'), nome).toHaveAttribute('style', `width: ${pct}%`)
}

test.describe('Relatório de assiduidade', () => {
  test('o treinador vê os KPIs e a lista da equipa E2E Teste', { tag: '@readonly' }, async ({ page }) => {
    const erros = await abrirRelatorio(page, 'treinador')
    await escolher(page, SEED.equipa.nome, 'mes')

    await verificarKpis(page, { media: 75, presencas: 12, faltas: 4, justificadas: 0 })
    await expect(page.locator(`${LISTA} .item-lista`)).toHaveCount(8)
    for (const nome of SEM_FALTAS) await verificarAtleta(page, nome, 100, 2, 0, 0)
    for (const nome of COM_UMA_FALTA) await verificarAtleta(page, nome, 50, 1, 1, 0)

    // A secção "Detalhes por Jogador" (tabela) desapareceu
    await expect(page.locator('#attendanceReportScreen table')).toHaveCount(0)

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })

  test('o coordenador vê os números filtrados pela equipa e pelo período', { tag: '@readonly' }, async ({ page }) => {
    const erros = await abrirRelatorio(page, 'coordenador')

    // E2E Teste, Mês Atual: só e1 e e2 (o e8 está fora do período e o f0 é
    // de outra equipa)
    await escolher(page, SEED.equipa.nome, 'mes')
    await verificarKpis(page, { media: 75, presencas: 12, faltas: 4, justificadas: 0 })
    await expect(page.locator(`${LISTA} .item-lista`)).toHaveCount(8)
    await expect(linhaDaLista(page, LISTA, SEED.atletaDupla.nome)).toHaveCount(0)
    await expect(linhaDaLista(page, LISTA, 'Atleta Outra Um')).toHaveCount(0)
    await verificarAtleta(page, 'Atleta Teste Um', 100, 2, 0, 0)
    await verificarAtleta(page, 'Atleta Teste Sete', 50, 1, 1, 0)

    // E2E Teste, Trimestre: entra o e8
    await escolher(page, SEED.equipa.nome, 'trimestre')
    await verificarKpis(page, { media: 67, presencas: 16, faltas: 7, justificadas: 1 })
    await expect(page.locator(`${LISTA} .item-lista`)).toHaveCount(8)
    await verificarAtleta(page, 'Atleta Teste Um', 100, 3, 0, 0)       // 2 + presente no e8
    await verificarAtleta(page, 'Atleta Teste Dois', 67, 2, 1, 0)      // 1/1 + presente
    await verificarAtleta(page, 'Atleta Teste Cinco', 67, 2, 1, 0)     // 2/0 + falta
    await verificarAtleta(page, 'Atleta Teste Sete', 33, 1, 2, 0)      // 1/1 + falta
    await verificarAtleta(page, 'Atleta Teste Oito', 67, 2, 0, 1)      // 2/0 + justificada
    await expect(linhaDaLista(page, LISTA, SEED.atletaDupla.nome)).toHaveCount(0)

    // E2E Outra Equipa, Mês Atual: só o f0
    await escolher(page, SEED.outraEquipa.nome, 'mes')
    await verificarKpis(page, { media: 67, presencas: 2, faltas: 1, justificadas: 0 })
    await expect(page.locator(`${LISTA} .item-lista`)).toHaveCount(3)
    await verificarAtleta(page, 'Atleta Outra Um', 100, 1, 0, 0)
    await verificarAtleta(page, SEED.atletaDupla.nome, 100, 1, 0, 0)
    await verificarAtleta(page, 'Atleta Outra Dois', 0, 0, 1, 0)
    await expect(linhaDaLista(page, LISTA, 'Atleta Teste Um')).toHaveCount(0)

    // E2E Teste, Última Semana: só o e2 (dia - 7, no limite do período; o e1
    // já fica de fora): 6 presentes e 2 faltas
    await escolher(page, SEED.equipa.nome, 'semana')
    await verificarKpis(page, { media: 75, presencas: 6, faltas: 2, justificadas: 0 })
    await expect(page.locator(`${LISTA} .item-lista`)).toHaveCount(8)

    await page.waitForLoadState('networkidle')
    expect(erros).toEqual([])
  })
})
