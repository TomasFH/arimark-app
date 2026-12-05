import { describe, expect, it } from 'vitest'
import { shiftDebtSummary } from '../shiftDebtSummary'
import type { HistoryDebtRow } from '../../../src/types/hw-api'

type Debt = Pick<HistoryDebtRow, 'eventType' | 'amount' | 'saleId'>

describe('shiftDebtSummary — línea «Fiados» del resumen del turno', () => {
  it('cuenta solo lo fiado: un cobro no resta ni suma', () => {
    const debts: Debt[] = [
      { eventType: 'created', amount: 30000, saleId: 'v1' },
      { eventType: 'partial_payment', amount: -12000, saleId: null },
      { eventType: 'paid', amount: -5000, saleId: null },
    ]
    expect(shiftDebtSummary(debts, [{ id: 'v1', status: 'confirmed' }]))
      .toEqual({ debtsCount: 1, totalDebts: 30000 })
  })

  it('no cuenta el fiado de una venta anulada, igual que el cierre de caja', () => {
    const debts: Debt[] = [
      { eventType: 'created', amount: 20000, saleId: 'v1' },
      { eventType: 'created', amount: 8000, saleId: 'v2' },
      { eventType: 'cancelled', amount: -8000, saleId: 'v2' },
    ]
    const sales = [
      { id: 'v1', status: 'confirmed' as const },
      { id: 'v2', status: 'cancelled' as const },
    ]
    expect(shiftDebtSummary(debts, sales)).toEqual({ debtsCount: 1, totalDebts: 20000 })
  })

  it('un fiado viejo sin venta conocida se cuenta igual', () => {
    expect(shiftDebtSummary([{ eventType: 'created', amount: 4500 }], []))
      .toEqual({ debtsCount: 1, totalDebts: 4500 })
  })

  it('sin fiados creados, la línea queda en cero', () => {
    expect(shiftDebtSummary([{ eventType: 'paid', amount: -20000, saleId: null }], []))
      .toEqual({ debtsCount: 0, totalDebts: 0 })
  })
})
