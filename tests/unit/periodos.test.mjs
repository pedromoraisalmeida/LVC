// Testes de caracterização de calculatePeriodDates (relatório de assiduidade).
// Descrevem o comportamento ATUAL, incluindo defeitos conhecidos (assinalados).
// Quando a Fase 5 substituir o relatório, estes testes são substituídos.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { carregarMain } from './support/carregar-main.mjs'

let app

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  app = carregarMain()
})

afterEach(() => {
  vi.useRealTimers()
})

// Hora local de Portugal (o vitest.config.mjs fixa TZ=Europe/Lisbon).
const em = (iso) => vi.setSystemTime(new Date(iso))

describe('calculatePeriodDates', () => {
  it('semana: últimos 7 dias até hoje', () => {
    em('2026-12-03T15:00:00')
    expect(app.calculatePeriodDates('semana')).toEqual({ start: '2026-11-26', end: '2026-12-03' })
  })

  it('mes: desde o mesmo dia do mês anterior (não é o mês atual)', () => {
    em('2026-12-03T15:00:00')
    expect(app.calculatePeriodDates('mes')).toEqual({ start: '2026-11-03', end: '2026-12-03' })
  })

  it('trimestre: desde o mesmo dia de há 3 meses', () => {
    em('2026-12-03T15:00:00')
    expect(app.calculatePeriodDates('trimestre')).toEqual({ start: '2026-09-03', end: '2026-12-03' })
  })

  it('ano: desde o mesmo dia do ano anterior', () => {
    em('2026-12-03T15:00:00')
    expect(app.calculatePeriodDates('ano')).toEqual({ start: '2025-12-03', end: '2026-12-03' })
  })

  it('período desconhecido: início e fim são hoje', () => {
    em('2026-12-03T15:00:00')
    expect(app.calculatePeriodDates('outro')).toEqual({ start: '2026-12-03', end: '2026-12-03' })
  })

  it('DEFEITO CONHECIDO: "mes" a 31 de março começa a 3 de março (31 de fevereiro transborda)', () => {
    em('2026-03-31T15:00:00')
    expect(app.calculatePeriodDates('mes')).toEqual({ start: '2026-03-03', end: '2026-03-31' })
  })

  it('DEFEITO CONHECIDO: depois da meia-noite no horário de verão, "hoje" ainda é ontem (UTC)', () => {
    em('2026-07-01T00:30:00') // 23:30 de 30/06 em UTC
    expect(app.calculatePeriodDates('semana').end).toBe('2026-06-30')
  })
})
