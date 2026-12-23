import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, entrar, vigiarConsola } from './helpers.mjs'

// Tarefa 4.1: os treinos gerados pela série do seed aparecem no calendário
// atual (que ainda lê hora/oponente/descricao), incluindo a exceção.
test.describe('Séries de treinos', () => {
  test('os treinos gerados pela série aparecem no calendário, com a exceção', { tag: '@readonly' }, async ({ page }) => {
    const erros = vigiarConsola(page)
    await entrar(page, 'coordenador')
    await abrirEquipa(page, SEED.outraEquipa.nome)

    const treinos = page.locator('#eventsContainer .event-card', { hasText: SEED.serieOutraEquipa.local })
    await expect(treinos).toHaveCount(4)
    await expect(treinos.filter({ hasText: 'Hora: 19:15' })).toHaveCount(3)
    await expect(treinos.filter({ hasText: 'Hora: 20:00' })).toHaveCount(1)
    await expect(treinos.first()).toContainText('Treino')
    // A exceção é o 1.º treino da série (a lista está por data)
    await expect(treinos.first()).toContainText('Hora: 20:00')
    expect(erros).toEqual([])
  })

  // Série e treinos lidos pela API com a sessão de cada papel
  const lerSerie = (page) => page.evaluate(async (serie) => {
    const { data: series } = await supabaseClient
      .from('training_series').select('id, dias_semana, hora_inicio').eq('id', serie)
    const { data: treinos } = await supabaseClient
      .from('events').select('id, alterado').eq('series_id', serie)
    return {
      series: series ?? null,
      treinos: treinos?.length ?? -1,
      excecoes: treinos?.filter(t => t.alterado).length ?? -1,
    }
  }, SEED.serieOutraEquipa.id)

  test('o coordenador vê a série e os seus treinos', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'coordenador')
    expect(await lerSerie(page)).toEqual({
      series: [{ id: SEED.serieOutraEquipa.id, dias_semana: [1, 3], hora_inicio: '19:15:00' }],
      treinos: 4,
      excecoes: 1,
    })
  })

  test('o treinador não vê a série de uma equipa que não treina', { tag: '@readonly' }, async ({ page }) => {
    await entrar(page, 'treinador')
    expect(await lerSerie(page)).toEqual({ series: [], treinos: 0, excecoes: 0 })
  })
})
