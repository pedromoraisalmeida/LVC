import { describe, expect, it } from 'vitest'
import {
  datasPausa, efeitoPausas, epocaEditavel, linhaPausa, textoConfirmarApagarPausa, textosEfeito, validarPausa,
} from '../../src/treinos/pausas.js'

const EPOCA = { data_inicio: '2026-09-01', data_fim: '2027-08-31' }
const HOJE = '2027-01-04'
const PAUSA = { id: 'p', nome: 'Torneio', tipo: 'ferias', data_inicio: '2027-01-11', data_fim: '2027-01-13' }
const serie = (id, team_id, dias_semana) => ({
  id, team_id, equipa: `Equipa ${team_id}`, dias_semana, hora_inicio: '18:30:00', hora_fim: null, local: 'P',
  data_inicio: '2027-01-01', data_fim: '2027-01-20', saltar_pausas: true,
})
const treino = (series_id, data, extra = {}) => ({
  series_id, data, data_original: data, hora_inicio: '18:30:00', hora_fim: null, local: 'P',
  estado: 'agendado', alterado: false, temPresencas: false, ...extra,
})
const SERIES = [serie('a', 'A', [1, 3]), serie('b', 'B', [2])]

describe('pausas', () => {
  it('datas e linha', () => {
    expect(datasPausa(PAUSA)).toBe('11 jan 2027 a 13 jan 2027')
    expect(datasPausa({ data_inicio: '2026-12-25', data_fim: '2026-12-25' })).toBe('sex, 25 dez 2026')
    expect(linhaPausa(PAUSA, { podeEditar: false, hoje: HOJE }).acoes).toEqual([])
    expect(linhaPausa(PAUSA, { podeEditar: true, hoje: HOJE }).acoes).toHaveLength(2)
  })

  it('época terminada só para consulta', () => {
    expect(epocaEditavel(EPOCA, '2027-08-31')).toBe(true)
    expect(epocaEditavel(EPOCA, '2027-09-01')).toBe(false)
    expect(epocaEditavel(undefined, HOJE)).toBe(false)
  })

  it('validação', () => {
    expect(validarPausa({ ...PAUSA, data_fim: '' }, EPOCA).valores.data_fim).toBe('2027-01-11')
    expect(validarPausa({ ...PAUSA, nome: ' ' }, EPOCA).erro).toMatch(/nome/)
    expect(validarPausa({ ...PAUSA, data_inicio: '' }, EPOCA).erro).toMatch(/data/)
    expect(validarPausa({ ...PAUSA, data_fim: '2027-01-01' }, EPOCA).erro).toMatch(/antes do primeiro/)
    expect(validarPausa({ ...PAUSA, data_fim: '2027-09-01' }, EPOCA).erro).toMatch(/dentro da época/)
  })
})

describe('efeitoPausas', () => {
  const completos = [
    ...['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-20'].map(d => treino('a', d)),
    ...['2027-01-05', '2027-01-12', '2027-01-19'].map(d => treino('b', d)),
  ]

  it('criar: conta os treinos que saem em todas as equipas', () => {
    const e = efeitoPausas({ series: SERIES, eventos: completos, antes: [], depois: [PAUSA], hoje: HOJE })
    expect(e).toEqual({ saem: 3, entram: 0, nEquipas: 2, comPresencas: [], alterados: 0 })
    expect(textosEfeito(e).resumo).toBe('Saem 3 treinos de 2 equipas.')
  })

  it('criar: os treinos com presenças ficam e são avisados', () => {
    const eventos = completos.map(t => (t.data === '2027-01-12' ? { ...t, temPresencas: true } : t))
    const e = efeitoPausas({ series: SERIES, eventos, antes: [], depois: [PAUSA], hoje: HOJE })
    expect(e).toMatchObject({ saem: 2, nEquipas: 1 })
    expect(textosEfeito(e).aviso).toMatchObject({
      titulo: '1 treino com presenças fica como está:', treinos: ['Equipa B: ter, 12 jan 18:30'],
    })
  })

  it('apagar: os treinos voltam', () => {
    const eventos = completos.filter(t => t.data < '2027-01-11' || t.data > '2027-01-13')
    const e = efeitoPausas({ series: SERIES, eventos, antes: [PAUSA], depois: [], hoje: HOJE })
    expect(e).toMatchObject({ saem: 0, entram: 3, nEquipas: 2 })
    expect(textoConfirmarApagarPausa(PAUSA, e)).toContain('Voltam 3 treinos de 2 equipas.')
  })

  it('duas pausas no mesmo dia: apagar uma não traz treinos', () => {
    const outra = { ...PAUSA, id: 'q' }
    const e = efeitoPausas({ series: SERIES, eventos: [], antes: [PAUSA, outra], depois: [outra], hoje: HOJE })
    expect(e.entram).toBe(0)
  })

  it('só mudar o nome não mexe em nada', () => {
    const e = efeitoPausas({ series: SERIES, eventos: completos, antes: [], depois: [], hoje: HOJE })
    expect(textosEfeito(e).resumo).toBe('Nenhum treino por fazer muda.')
  })
})
