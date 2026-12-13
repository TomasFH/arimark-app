import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { shiftRevisions, stores } from '../../db/schema'
import type { HistoryShiftRow } from '../../../src/types/hw-api'

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

import { withCashStatuses } from '../historyCashStatus'
import { currentCashMargin, setCashMargin } from '../../db/cashMargin'

const STORE = 'store-1'
const SEALED_AT = '2026-12-10T17:00:00.000Z'

/** Esperado $200.000; quedó $50.000 y se retiró $150.000 salvo que se diga otra cosa. */
function row(over: Partial<HistoryShiftRow> = {}): HistoryShiftRow {
  return {
    id: 's1', shiftType: 'morning', startedAt: '2026-12-10T11:00:00.000Z', closedAt: SEALED_AT,
    cashierName: 'Ana', storeId: STORE, salesCount: null, totalRevenue: 300000, totalCashSales: null,
    totalExpenses: 0, cashInHand: 200000, totalDeposits: null, totalsSealed: true,
    cashLeft: 50000, closingCash: 200000, deliveredAmount: 150000, cashMargin: null,
    moneySnapshottedAt: SEALED_AT,
    ...over,
  }
}

describe('withCashStatuses', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    db = (await createInMemoryDb()).db
    db.insert(stores).values({ id: STORE, name: 'Centro', createdAt: '2026-01-01T00:00:00.000Z' }).run()
  })

  it('sin margen cambiado usa el de fábrica ($1.000)', () => {
    const [ok] = withCashStatuses(db as never, [row({ closingCash: 199500 })])
    expect(ok!.cashStatus).toEqual({ kind: 'ok', difference: 500 })
    const [short] = withCashStatuses(db as never, [row({ closingCash: 198000 })])
    expect(short!.cashStatus).toEqual({ kind: 'short', difference: 2000 })
  })

  it('el margen guardado en el turno gana al de hoy', () => {
    setCashMargin(db as never, 100, 'Jefe', '2026-12-12T10:00:00.000Z')
    expect(currentCashMargin(db as never)).toBe(100)
    const [kept] = withCashStatuses(db as never, [row({ closingCash: 199500, cashMargin: 1000 })])
    expect(kept!.cashStatus?.kind).toBe('ok')
    const [old] = withCashStatuses(db as never, [row({ closingCash: 199500, cashMargin: null })])
    expect(old!.cashStatus?.kind).toBe('short')
  })

  it('la venta olvidada en efectivo le saca el «Sobró» al turno', () => {
    const [before] = withCashStatuses(db as never, [row({ closingCash: 210000, deliveredAmount: 160000 })])
    expect(before!.cashStatus).toEqual({ kind: 'over', difference: -10000 })
    db.insert(shiftRevisions).values({
      id: 'r1', shiftId: 's1', storeId: STORE, kind: 'add_sale', reason: 'Olvidada', createdBy: 'u1',
      createdAt: '2026-12-11T10:00:00.000Z', moneyDeltaJson: JSON.stringify({ cashTotal: 10000, soldTotal: 10000 }),
    }).run()
    const [after] = withCashStatuses(db as never, [row({ closingCash: 210000, deliveredAmount: 160000 })])
    expect(after!.cashStatus).toEqual({ kind: 'ok', difference: 0 })
    // Para auditar: queda cómo dio al cerrar.
    expect(after!.cashCorrected).toBe(true)
    expect(after!.originalCashStatus).toEqual({ kind: 'over', difference: -10000 })
  })

  it('una corrección de antes del sello ya está en la ficha y no se suma dos veces', () => {
    db.insert(shiftRevisions).values({
      id: 'r0', shiftId: 's1', storeId: STORE, kind: 'add_sale', reason: 'Antes', createdBy: 'u1',
      createdAt: '2026-12-10T16:00:00.000Z', moneyDeltaJson: JSON.stringify({ cashTotal: 10000 }),
    }).run()
    const [result] = withCashStatuses(db as never, [row()])
    expect(result!.cashStatus).toEqual({ kind: 'ok', difference: 0 })
    expect(result!.cashCorrected).toBeUndefined()
  })

  it('el margen se guarda también en un local de relleno, sin marcarlo para subir', () => {
    db.insert(stores).values({ id: 'boot', name: 'Relleno', createdAt: '2026-01-01T00:00:00.000Z', syncedAt: 'bootstrap' }).run()
    db.delete(stores).where(eq(stores.id, STORE)).run()
    setCashMargin(db as never, 2000, 'Jefe', '2026-12-13T10:00:00.000Z')
    expect(currentCashMargin(db as never)).toBe(2000)
    const boot = db.select().from(stores).where(eq(stores.id, 'boot')).get()
    expect(boot?.syncedAt).toBe('bootstrap')
  })

  it('un turno abierto o sin ficha no tiene estado', () => {
    const [open, unsealed] = withCashStatuses(db as never, [
      row({ id: 'a', closedAt: null }),
      row({ id: 'b', totalsSealed: false, cashInHand: null }),
    ])
    expect(open!.cashStatus).toBeUndefined()
    expect(unsealed!.cashStatus).toBeUndefined()
  })
})
