import { describe, expect, it } from 'vitest'
import {
  equipaAceitaSeries, linhaSerie, mensagemErroTreinos, previsaoSerie, rotuloDias, textoConfirmarApagarSerie,
  textosPrevisao, tituloSerie, validarSerie,
} from '../../src/treinos/series.js'

const EPOCA = { data_inicio: '2026-09-01', data_fim: '2027-08-31' }
const HOJE = '2027-01-04' // segunda
// seg/qua 18:30, 4 a 20 de janeiro: 4, 6, 11, 13, 18, 20
const SERIE = {
  id: 's', dias_semana: [1, 3], hora_inicio: '18:30', hora_fim: '20:00', local: 'Pavilhão',
  data_inicio: '2027-01-01', data_fim: '2027-01-20', saltar_pausas: true,
}
const treino = (data, extra = {}) => ({
  data, data_original: data, hora_inicio: '18:30:00', hora_fim: '20:00:00', local: 'Pavilhão',
  estado: 'agendado', alterado: false, temPresencas: false, ...extra,
})
const TODOS = ['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-20']
const datas = (l) => l.map(e => e.data)

describe('rótulos', () => {
  it('dias e título', () => {
    expect(rotuloDias([3, 1])).toBe('Seg e qua')
    expect(rotuloDias([1, 3, 5])).toBe('Seg, qua e sex')
    expect(rotuloDias([6])).toBe('Sáb')
    expect(tituloSerie({ ...SERIE, hora_inicio: '18:30:00', hora_fim: '20:00:00' })).toBe('Seg e qua · 18:30–20:00')
  })

  it('só equipas aprovadas e ativas têm séries', () => {
    expect(['pendente', 'aprovada', 'ativa', 'arquivada'].filter(equipaAceitaSeries)).toEqual(['aprovada', 'ativa'])
  })

  it('linha: ações só para quem edita, e série terminada', () => {
    const l = linhaSerie(SERIE, { nFuturos: 1, hoje: HOJE, podeEditar: true })
    expect(l.meta).toEqual(['Pavilhão', '1 jan a 20 jan', '1 treino por fazer'])
    expect(l.acoes.map(a => a.rotulo)).toEqual(['Editar', 'Apagar'])
    const t = linhaSerie(SERIE, { nFuturos: 0, hoje: '2027-02-01', podeEditar: false })
    expect(t.acoes).toEqual([])
    expect(t.etiquetas[0].texto).toBe('Terminada')
  })
})

describe('validarSerie', () => {
  const erro = (mudanca) => validarSerie({ ...SERIE, ...mudanca }, EPOCA).erro
  it('normaliza os valores', () => {
    expect(validarSerie({ ...SERIE, dias_semana: ['3', '1', '3'], hora_fim: '', local: '  Pavilhão ' }, EPOCA).valores)
      .toMatchObject({ dias_semana: [1, 3], hora_fim: null, local: 'Pavilhão' })
  })
  it('recusa o que a base de dados recusava', () => {
    expect(erro({ dias_semana: [] })).toMatch(/dia da semana/)
    expect(erro({ hora_inicio: '' })).toMatch(/hora de início/)
    expect(erro({ hora_fim: '18:30' })).toMatch(/depois da hora de início/)
    expect(erro({ local: '  ' })).toMatch(/local/)
    expect(erro({ data_fim: '2026-12-31' })).toMatch(/antes do início/)
    expect(erro({ data_inicio: '2026-08-31' })).toMatch(/dentro da época/)
    expect(erro({ data_fim: '' })).toMatch(/período/)
  })
})

describe('previsaoSerie', () => {
  const prever = (serie, eventos = [], pausas = []) =>
    previsaoSerie({ ...SERIE, ...serie }, { hoje: HOJE, eventos, pausas })

  it('série nova: os dias a partir de hoje', () => {
    const p = prever({})
    expect(p.total).toBe(6)
    expect(p.novos).toEqual(TODOS)
    expect(textosPrevisao(p, { edicao: false }).resumo).toBe('Vão ser criados 6 treinos, de 4 jan a 20 jan.')
  })

  it('salta as pausas e diz quais; sem saltar, treina', () => {
    const pausas = [{ nome: 'Torneio', data_inicio: '2027-01-11', data_fim: '2027-01-13' }]
    const p = prever({}, [], pausas)
    expect(p.total).toBe(4)
    expect(p.saltados).toEqual([{ data: '2027-01-11', nome: 'Torneio' }, { data: '2027-01-13', nome: 'Torneio' }])
    expect(textosPrevisao(p, { edicao: false }).detalhes).toEqual(['Saltados 2 dias: Torneio.'])
    expect(prever({ saltar_pausas: false }, [], pausas)).toMatchObject({ total: 6, saltados: [] })
  })

  it('sem mudanças, mantém tudo', () => {
    const p = prever({}, TODOS.map(d => treino(d)))
    expect(p).toMatchObject({ total: 6, novos: [], atualizados: [], retirados: [], comPresencas: [] })
    expect(p.mantidos).toHaveLength(6)
    expect(textosPrevisao(p, { edicao: true }).detalhes).toEqual(['Nenhum treino muda.'])
  })

  it('mudar a hora atualiza os treinos, menos os que têm presenças', () => {
    const p = prever({ hora_inicio: '19:00' },
      TODOS.map(d => treino(d, { temPresencas: d === '2027-01-06' })))
    expect(p.total).toBe(6)
    expect(p.atualizados).toHaveLength(5)
    expect(datas(p.comPresencas)).toEqual(['2027-01-06'])
    const t = textosPrevisao(p, { edicao: true })
    expect(t.aviso).toEqual({
      titulo: '1 treino com presenças fica como está:', treinos: ['qua, 6 jan 18:30'], nota: '',
    })
  })

  it('mudar os dias: o treino com presenças no dia antigo junta-se aos novos', () => {
    const p = prever({ dias_semana: [2] }, TODOS.map(d => treino(d, { temPresencas: d === '2027-01-06' })))
    expect(p.novos).toEqual(['2027-01-05', '2027-01-12', '2027-01-19'])
    expect(p.retirados).toHaveLength(5)
    expect(p.total).toBe(4)
    expect(textosPrevisao(p, { edicao: true }).aviso.nota).toMatch(/deixa de ter e junta-se/)
  })

  it('encurtar retira os do fim', () => {
    const p = prever({ data_fim: '2027-01-12' }, TODOS.map(d => treino(d)))
    expect(datas(p.retirados)).toEqual(['2027-01-13', '2027-01-18', '2027-01-20'])
    expect(p.total).toBe(3)
  })

  it('alterados e cancelados ficam e não se geram outra vez; os passados não contam', () => {
    const p = prever({ hora_inicio: '19:00' }, [
      treino('2026-12-30', { temPresencas: true }),
      treino('2027-01-07', { data_original: '2027-01-06', alterado: true }),
      treino('2027-01-11', { estado: 'cancelado' }),
    ])
    expect(p.novos).toEqual(['2027-01-04', '2027-01-13', '2027-01-18', '2027-01-20'])
    expect(p.total).toBe(5)
    expect(p.comPresencas).toEqual([])
    expect(textosPrevisao(p, { edicao: true }).detalhes).toContain('Também ficam como estão: 1 alterado à mão e 1 cancelado.')
  })

  it('período já passado: nenhum treino', () => {
    const p = prever({ data_fim: '2027-01-03' })
    expect(p.total).toBe(0)
    expect(textosPrevisao(p, { edicao: false }).resumo).toMatch(/não gera nenhum treino/)
  })
})

describe('textos', () => {
  it('apagar a série: quantos saem e quantos ficam', () => {
    const texto = textoConfirmarApagarSerie(SERIE, [
      treino('2026-12-30'), treino('2027-01-06', { temPresencas: true }), treino('2027-01-11'), treino('2027-01-13', { alterado: true }),
    ], HOJE)
    expect(texto).toContain('Saem 2 treinos')
    expect(texto).toContain('Ficam 2 treinos')
  })

  it('erros do Supabase', () => {
    expect(mensagemErroTreinos({ code: '42501', message: 'x' })).toMatch(/Sem permissão/)
    expect(mensagemErroTreinos({ code: '23505', message: 'violates "epoca_pausas_unica"' })).toMatch(/Já existe uma pausa/)
    expect(mensagemErroTreinos({ code: '23514', message: 'As datas da série…' })).toBe('As datas da série…')
  })
})
