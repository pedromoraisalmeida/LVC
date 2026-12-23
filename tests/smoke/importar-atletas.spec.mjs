// Importação de atletas por CSV (coordenador e super_admin): modelo, erros do
// ficheiro, pré-visualização (novas, possíveis duplicadas, com erros), nada
// gravado antes de confirmar, gravação, resumo com o aviso de apagar o
// ficheiro, e a reimportação do mesmo ficheiro (as já criadas são duplicadas).
//
// Precisa da migração 20261221100000_gestao_atletas no LVC-dev (a importação
// grava com a função criar_atleta_inscrita).
// Cria atletas "E2E Tmp Import <hora> ..." em E2E Teste, que o coordenador
// apaga no início e no fim. Não mexe nas atletas do seed: a linha que repete a
// Atleta Teste Um fica de fora (possível duplicada) e nunca é importada.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { SEED, entrar, linhaDaLista, vigiarConsola } from './helpers.mjs'

const PREFIXO = 'E2E Tmp Import '

async function limpar(page) {
  return page.evaluate(async (prefixo) => {
    const { error } = await window.supabaseClient.from('athletes').delete().like('nome', `${prefixo}%`)
    return error ? error.message : null
  }, PREFIXO)
}

async function exigirMigracao(page) {
  const codigo = await page.evaluate(async () => {
    const { error } = await window.supabaseClient.rpc('criar_atleta_inscrita', { p_nome: null, p_team_id: null })
    return error?.code ?? 'sem erro'
  })
  test.skip(codigo !== '23502', `Falta a migração 20261221100000_gestao_atletas no LVC-dev (rpc deu ${codigo})`)
}

const carregar = (page, nome, texto) =>
  page.locator('#importarFicheiro').setInputFiles({ name: nome, mimeType: 'text/csv', buffer: Buffer.from(texto, 'utf-8') })

const linhaPrevia = (page, estado, nome) => linhaDaLista(page, `#importar-${estado}`, nome)

test.describe('Importar atletas por CSV', () => {
  test('treinador: não tem o botão de importar', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    await page.evaluate((id) => window.showAthletes(id), SEED.equipa.id)
    await expect(page.locator('#athletesScreen')).toBeVisible()
    await expect(page.locator('#atletasListContainer .loading', { hasText: 'Carregando' })).toHaveCount(0)
    await expect(page.locator('#importarAtletasBtn')).toBeHidden()
    // Pela consola também não entra: volta ao dashboard
    await page.evaluate(() => window.showImportAthletes(null))
    await expect(page.locator('#dashboardScreen')).toBeVisible()
  })

  test('coordenador: modelo, pré-visualização, importação, resumo e reimportação', async ({ page }) => {
    await entrar(page, 'coordenador')
    // O pedido de exigirMigracao dá 400 de propósito: a consola só é vigiada depois.
    await exigirMigracao(page)
    expect(await limpar(page)).toBeNull()
    const erros = vigiarConsola(page)
    const hora = Date.now()
    const nomeA = `${PREFIXO}${hora} A`
    const nomeB = `${PREFIXO}${hora} B`
    const nomeC = `${PREFIXO}${hora} C`
    const nomeD = `${PREFIXO}${hora} D`
    // Excel em português: BOM, ";" e \r\n
    const csv = '\uFEFFNome;Ano de nascimento;Número;Posições;Nome do EE;Telefone do EE;Email do EE\r\n' +
      `${nomeA};2011;98;Central / Zona 4;EE Tmp;912 345 678;ee.tmp@example.invalid\r\n` +
      `${nomeB};2012;;Distribuidor/a;;;\r\n` +
      `${SEED.atletaUm.nome};;;;;;\r\n` +
      `${nomeC};2012;1;;;;\r\n` +
      `${nomeD};1800;;;;;\r\n`

    try {
      await page.evaluate((id) => window.showAthletes(id), SEED.equipa.id)
      await expect(page.locator('#importarAtletasBtn')).toBeVisible()
      await page.locator('#importarAtletasBtn').click()
      await expect(page.locator('#importAthletesScreen')).toBeVisible()
      await expect(page.locator('#importarEquipa')).toBeEnabled()
      await expect(page.locator('#importarEquipa option:checked')).toContainText(SEED.equipa.nome)

      // Modelo: só os títulos, com ";" e BOM
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /Descarregar modelo/ }).click(),
      ])
      expect(download.suggestedFilename()).toBe('modelo-atletas.csv')
      expect(readFileSync(await download.path(), 'utf-8'))
        .toBe('\uFEFFNome;Ano de nascimento;Número;Posições;Nome do EE;Telefone do EE;Email do EE\r\n')

      // Erro do ficheiro todo: coluna desconhecida
      await carregar(page, 'errado.csv', 'Nome;Clube\nAna;LVC\n')
      await expect(page.locator('#importarErro')).toContainText('Coluna desconhecida: «Clube»')
      await expect(page.locator('#importarBarra')).toBeHidden()

      // Pré-visualização
      await carregar(page, 'atletas.csv', csv)
      await expect(page.locator('#importarErro')).toBeHidden()
      await expect(page.locator('.importar-contagens')).toContainText('2 novas')
      await expect(page.locator('.importar-contagens')).toContainText('1 possível duplicada')
      await expect(page.locator('.importar-contagens')).toContainText('2 com erros')
      // E2E Teste é Juvenis: rótulos neutros
      await expect(linhaPrevia(page, 'nova', nomeA).locator('.item-meta-parte'))
        .toHaveText(['Linha 2', 'Nº 98', '2011', 'Central, Zona 4', 'EE ✓'])
      await expect(linhaPrevia(page, 'nova', nomeB).locator('.item-meta')).toContainText('Distribuidor/a')
      const dup = linhaPrevia(page, 'duplicada', SEED.atletaUm.nome)
      await expect(dup.locator('.item-nota')).toContainText('Já está nesta equipa')
      await expect(linhaPrevia(page, 'erro', nomeC).locator('.item-nota'))
        .toHaveText('O número 1 já está atribuído a outra atleta desta equipa.')
      await expect(linhaPrevia(page, 'erro', nomeD).locator('.item-nota')).toContainText('ano de nascimento')

      // Importar mesmo assim, e voltar atrás (a do seed nunca é importada)
      const confirmar = page.locator('#importarConfirmar')
      await expect(confirmar).toHaveText('Importar 2 atletas')
      await dup.getByRole('button', { name: `Importar mesmo assim ${SEED.atletaUm.nome}` }).click()
      await expect(confirmar).toHaveText('Importar 3 atletas')
      await expect(linhaPrevia(page, 'duplicada', SEED.atletaUm.nome).locator('.etiqueta')).toHaveText('Vai ser importada')
      await linhaPrevia(page, 'duplicada', SEED.atletaUm.nome).getByRole('button', { name: `Não importar ${SEED.atletaUm.nome}` }).click()
      await expect(confirmar).toHaveText('Importar 2 atletas')

      // Nada gravado antes de confirmar
      const contar = () => page.evaluate(async (prefixo) => {
        const { count } = await window.supabaseClient.from('athletes')
          .select('id', { count: 'exact', head: true }).like('nome', `${prefixo}%`)
        return count
      }, `${PREFIXO}${hora}`)
      expect(await contar()).toBe(0)

      await confirmar.click()
      const resumo = page.locator('#importarResumo')
      await expect(resumo).toContainText(`2 atletas criadas em ${SEED.equipa.nome}`)
      await expect(resumo).toContainText('3 linhas ficaram de fora')
      await expect(resumo).toContainText('Este ficheiro tem dados de menores')
      await expect(page.locator('#importarPrevia')).toBeEmpty()
      await expect(page.locator('#importarFicheiro')).toHaveValue('')
      expect(await contar()).toBe(2)

      // Reimportar o mesmo ficheiro: as já criadas aparecem como duplicadas
      await resumo.getByRole('button', { name: 'Importar outro ficheiro' }).click()
      await expect(page.locator('#importarPassos')).toBeVisible()
      await carregar(page, 'atletas.csv', csv)
      await expect(page.locator('.importar-contagens')).toContainText('0 novas')
      await expect(page.locator('.importar-contagens')).toContainText('3 possíveis duplicadas')
      await expect(linhaPrevia(page, 'duplicada', nomeA).locator('.item-nota')).toContainText('Já está nesta equipa. O número 98 já está atribuído')
      await expect(confirmar).toHaveText('Nada para importar')
      await expect(confirmar).toBeDisabled()
      await page.locator('#importarBarra').getByRole('button', { name: 'Cancelar' }).click()
      await expect(page.locator('#importarPrevia')).toBeEmpty()

      // Voltar regressa ao ecrã Atletas, com as atletas novas
      await page.getByRole('button', { name: '← Voltar' }).and(page.locator('#importAthletesScreen button')).click()
      await expect(page.locator('#athletesScreen')).toBeVisible()
      await expect(linhaDaLista(page, '#atletasListContainer', nomeA).locator('.item-meta')).toContainText('#98')
      await expect(linhaDaLista(page, '#atletasListContainer', nomeB)).toHaveCount(1)
      expect(erros).toEqual([])
    } finally {
      expect(await limpar(page)).toBeNull()
    }
  })
})
