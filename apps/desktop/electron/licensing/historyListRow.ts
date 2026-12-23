import type { HistoryShiftRow, ShiftType } from '../../src/types/hw-api'

/**
 * Datos que ya están en la ficha del turno.
 * La cantidad de ventas no se sella: soldHoursJson guarda montos por hora, no el conteo.
 */
export interface HistoryListFicha {
  id: string
  shiftType: ShiftType
  startedAt: string
  closedAt: string | null
  cashierName: string
  closedByOther?: string | null
  storeId?: string | null
  openingCash: number
  source?: string | null
  soldTotal: number | null
  cashTotal: number | null
  cardWalletTotal: number | null
  debtTotal: number | null
  expenseTotal: number | null
  contributionTotal: number | null
  walletCashTotal: number | null
  moneySnapshottedAt: string | null
  cashLeft?: number | null
  closingCash?: number | null
  deliveredAmount?: number | null
  cashMargin?: number | null
}

/** Quién cerró el turno, si no fue su cajera. Null: lo cerró ella o no se anotó. */
export function closedByOther(shift: {
  userId: string
  closedAt?: string | null
  closedByUserId?: string | null
  closedByName?: string | null
}): string | null {
  if (!shift.closedAt || !shift.closedByUserId || shift.closedByUserId === shift.userId) return null
  return shift.closedByName?.trim() || 'otra persona'
}

function finite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Fila de la lista. Solo números sellados.
 * Sin ficha (turno abierto, o cerrado antes de sellar) no inventa ceros:
 * las ventas se leen al abrir ese turno.
 */
export function historyListRowFromFicha(ficha: HistoryListFicha): HistoryShiftRow {
  const soldTotal = finite(ficha.soldTotal)
  const cashTotal = finite(ficha.cashTotal)
  const cardWalletTotal = finite(ficha.cardWalletTotal)
  const debtTotal = finite(ficha.debtTotal)
  const expenseTotal = finite(ficha.expenseTotal)
  const contributionTotal = finite(ficha.contributionTotal)
  const walletCashTotal = finite(ficha.walletCashTotal)
  const sealed = typeof ficha.moneySnapshottedAt === 'string'
    && ficha.moneySnapshottedAt.length > 0
    && soldTotal != null
    && cashTotal != null
    && cardWalletTotal != null
    && debtTotal != null
    && expenseTotal != null
    && contributionTotal != null
    && walletCashTotal != null

  const opening = Number.isFinite(ficha.openingCash) ? ficha.openingCash : 0
  return {
    id: ficha.id,
    shiftType: ficha.shiftType,
    startedAt: ficha.startedAt,
    closedAt: ficha.closedAt,
    cashierName: ficha.cashierName,
    closedByOther: ficha.closedByOther ?? null,
    storeId: ficha.storeId ?? null,
    salesCount: null,
    totalRevenue: sealed ? soldTotal : null,
    totalCashSales: null,
    totalExpenses: sealed ? expenseTotal : null,
    cashInHand: sealed
      ? opening + cashTotal + contributionTotal + walletCashTotal - expenseTotal
      : null,
    totalDeposits: null,
    source: ficha.source === 'mobile' ? 'mobile' : 'desktop',
    totalsSealed: sealed,
    cashLeft: finite(ficha.cashLeft),
    closingCash: finite(ficha.closingCash),
    deliveredAmount: finite(ficha.deliveredAmount),
    cashMargin: finite(ficha.cashMargin),
    moneySnapshottedAt: sealed ? ficha.moneySnapshottedAt : null,
  }
}
