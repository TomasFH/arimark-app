import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { productPrices, products, shifts, stores, users } from '../../db/schema'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

import { seedCashStatusSample } from '../devCashStatusSample'
import { withCashStatuses } from '../../licensing/historyCashStatus'
import { historyListRowFromFicha } from '../../licensing/historyListRow'

const STORE = 'store-1'
const USER = 'user-1'
const NOW = '2026-01-01T00:00:00.000Z'

describe('seedCashStatusSample', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    db = (await createInMemoryDb()).db
    db.insert(stores).values({ id: STORE, name: 'Centro', createdAt: NOW }).run()
    db.insert(users).values({ id: USER, name: 'Ana', storeId: STORE, role: 'cashier', active: true, createdAt: NOW }).run()
    db.insert(products).values([
      { id: 'p1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: NOW, updatedAt: NOW },
      { id: 'p2', name: 'Chorizo', category: 'other', unit: 'unit', pluNumber: 2, active: true, createdAt: NOW, updatedAt: NOW },
    ]).run()
    db.insert(productPrices).values([
      { id: 'pr1', productId: 'p1', storeId: STORE, price: 18000, validFrom: NOW, validTo: null, createdBy: USER },
      { id: 'pr2', productId: 'p2', storeId: STORE, price: 2500, validFrom: NOW, validTo: null, createdBy: USER },
    ]).run()
  })

  it('cada turno sale con el estado que dice su nota', () => {
    expect(seedCashStatusSample(db as never, { storeId: STORE, userId: USER })).toBe(7)
    const rows = db.select().from(shifts).all().map(s => historyListRowFromFicha({
      ...s, cashierName: 'Ana', closedAt: s.closedAt ?? null,
    }))
    const byNote = new Map(
      withCashStatuses(db as never, rows).map(r => {
        const shift = db.select().from(shifts).all().find(s => s.id === r.id)!
        return [shift.notes, r.cashStatus ?? null]
      }),
    )
    const kind = (start: string) => [...byNote].find(([note]) => note?.startsWith(`[dev] ${start}`))?.[1]
    expect(kind('Caja exacta')).toEqual({ kind: 'ok', difference: 0 })
    expect(kind('Faltaron $320')).toEqual({ kind: 'ok', difference: 320 })
    expect(kind('Sobraron $700')).toEqual({ kind: 'ok', difference: -700 })
    expect(kind('Faltó $12.481')).toEqual({ kind: 'short', difference: 12481 })
    expect(kind('Sobró $10.000')).toEqual({ kind: 'over', difference: -10000 })
    expect(kind('Faltaron $1.800')).toEqual({ kind: 'short', difference: 1800 })
    expect(kind('Cierre sin anotar')).toBeNull()
  })
})
