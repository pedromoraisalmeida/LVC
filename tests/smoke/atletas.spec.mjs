// Atletas, inscrições e contactos do EE (tarefa 2.3), pela API e com as sessões
// da app. Os testes SQL completos estão em supabase/tests/rls_atletas.sql.
//
// Escreve no LVC-dev: o treinador cria a atleta "E2E Atleta Temporária" (UUID
// fixo) na equipa E2E Teste, que o coordenador apaga no fim (e no início, se
// tiver ficado de uma execução anterior que falhou a meio).
import { expect, test } from '@playwright/test'
import { SEED, entrar } from './helpers.mjs'

const ATLETA_ID = 'e2e00000-0000-4000-8000-0000000000d2'

async function apagarAtleta(page) {
  return page.evaluate(async (id) => {
    const { error } = await supabaseClient.from('athletes').delete().eq('id', id)
    return error?.message ?? null
  }, ATLETA_ID)
}

test.describe('Atletas e inscrições', () => {
  test('o treinador cria, inscreve e remove uma atleta; os contactos do EE deixam de estar visíveis; não a apaga', async ({ page, browser }) => {
    // Coordenador noutro contexto (sessão separada), só para limpar.
    const coord = await browser.newPage()
    await entrar(coord, 'coordenador')
    expect(await apagarAtleta(coord)).toBeNull()

    try {
      await entrar(page, 'treinador')
      const r = await page.evaluate(async ({ id, equipa, outraEquipa }) => {
        const c = supabaseClient
        const hoje = new Date()
        const dia = (n) => {
          const d = new Date(hoje)
          d.setDate(d.getDate() + n)
          return d.toLocaleDateString('sv-SE') // YYYY-MM-DD na hora local
        }
        const out = {}

        // Criar a pessoa com RETURNING (precisa do caso "criei e ainda não inscrevi").
        const criada = await c.from('athletes')
          .insert({ id, nome: 'E2E Atleta Temporária', ano_nascimento: 2012 })
          .select('id, nome').single()
        out.criar = criada.error?.message ?? criada.data.nome

        const contactos = await c.from('athlete_contacts')
          .insert({ athlete_id: id, ee_nome: 'EE Temporário', ee_telefone: '900000099' })
        out.contactos = contactos.error?.message ?? 'ok'

        const noutra = await c.from('athlete_teams')
          .insert({ athlete_id: id, team_id: outraEquipa, numero: 98 })
        out.inscreverNoutra = noutra.error?.code ?? 'inscreveu'

        const inscricao = await c.from('athlete_teams')
          .insert({ athlete_id: id, team_id: equipa, numero: 98, posicoes: ['zona_4', 'central', 'zona_4'],
                    entrada_em: dia(-30) })
          .select('posicoes').single()
        out.posicoes = inscricao.error?.message ?? inscricao.data.posicoes

        const comContactos = await c.from('athlete_contacts').select('ee_nome').eq('athlete_id', id)
        out.contactosAntes = comContactos.data?.length ?? comContactos.error?.message

        // "Remover" = saída ontem.
        const saida = await c.from('athlete_teams')
          .update({ saida_em: dia(-1) }).eq('athlete_id', id).eq('team_id', equipa).select('saida_em')
        out.saida = saida.error?.message ?? saida.data.length

        const nome = await c.from('athletes').select('nome').eq('id', id)
        out.nomeDepois = nome.data?.length ?? nome.error?.message
        const semContactos = await c.from('athlete_contacts').select('ee_nome').eq('athlete_id', id)
        out.contactosDepois = semContactos.data?.length ?? semContactos.error?.message

        // O treinador não apaga (o RLS não deixa: 0 linhas, sem erro).
        const apagar = await c.from('athletes').delete().eq('id', id).select('id')
        out.apagar = apagar.error?.code ?? apagar.data.length
        return out
      }, { id: ATLETA_ID, equipa: SEED.equipa.id, outraEquipa: SEED.outraEquipa.id })

      expect(r).toEqual({
        criar: 'E2E Atleta Temporária',
        contactos: 'ok',
        inscreverNoutra: '42501',
        posicoes: ['central', 'zona_4'],
        contactosAntes: 1,
        saida: 1,
        nomeDepois: 1,
        contactosDepois: 0,
        apagar: 0,
      })
    } finally {
      expect(await apagarAtleta(coord)).toBeNull()
      const restos = await coord.evaluate(async (id) => {
        const { data } = await supabaseClient.from('athletes').select('id').eq('id', id)
        return data?.length ?? -1
      }, ATLETA_ID)
      expect(restos).toBe(0)
      await coord.close()
    }
  })
})
