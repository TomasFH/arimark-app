import { describe, expect, it } from 'vitest'
import type { HistoryShiftDetail } from '../../types/hw-api'
import { buildShiftCashAccount } from '../shiftCashAccount'

const SUMMARY = {
  salesCount: 3, totalRevenue: 0, totalCashSales: 50000, totalDebitSales: 0, totalWalletSales: 0, totalCreditSales: 0,
  totalExpenses: 12000, totalCashInjects: 5000, cashDeposits: 4000, digitalDeposits: 0, cashInHand: 63000, debtsCount: 0, totalDebts: 0,
} as HistoryShiftDetail['summary']

const SHIFT = {
  id: 's', shiftType: 'morning', startedAt: '2026-12-22T11:00:00.000Z', closedAt: '2026-12-22T17:00:00.000Z', cashierName: 'Ana',
  openingCash: 10000, cashLeft: 10000, closingCash: 63000, deliveredAmount: 53000, deliveredTo: 'Marta', notes: null,
} as HistoryShiftDetail['shift']

const total = (lines: Array<{ amount: number | null }>) => lines.reduce((sum, line) => sum + (line.amount ?? 0), 0)

describe('buildShiftCashAccount', () => {
  it('los movimientos suman el esperado, con los cobros de fiado en efectivo', () => {
    const account = buildShiftCashAccount(SUMMARY, SHIFT)
    expect(account.movements).toContainEqual({ label: 'Cobros de fiado en efectivo', amount: 6000 })
    expect(total(account.movements)).toBe(account.expected)
    expect(account.expected).toBe(63000)
  })

  it('una entrega parcial resta una sola vez; la anulada no cuenta', () => {
    const partial = { id: 'p', createdAt: '2026-12-22T15:00:00.000Z', createdBy: 'a', createdByName: 'Ana', notes: 'Jorge', voidedAt: null, voidedByName: null, voidedReason: null }
    const account = buildShiftCashAccount(SUMMARY, {
      ...SHIFT,
      partialDeliveries: [
        { ...partial, amount: 20000 },
        { ...partial, id: 'q', amount: 9000, voidedAt: '2026-12-22T15:05:00.000Z' },
      ],
    })
    expect(account.expected).toBe(43000)
    expect(total(account.movements)).toBe(43000)
    expect(account.counted).toEqual([
      { label: 'Quedó en la caja', amount: 10000 },
      { label: 'Entregó al cerrar a Marta', amount: 33000 },
      { label: 'Efectivo al cerrar', amount: 43000 },
    ])
    expect(account.deliveredTotal).toBe(53000)
  })

  it('sin anotar queda a la vista; con el turno abierto no hay cierre', () => {
    const blank = { ...SHIFT, cashLeft: null, closingCash: null, deliveredAmount: null, deliveredTo: null }
    expect(buildShiftCashAccount(SUMMARY, blank).counted).toEqual([{ label: 'Quedó en la caja', amount: null }])
    expect(buildShiftCashAccount(SUMMARY, { ...blank, closedAt: null }).counted).toEqual([])
  })
})
