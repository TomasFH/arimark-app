import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, products, productPrices, saleItems } from '../../db/schema'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))
vi.mock('../auth.handler', () => ({ getStoredAdminSession: vi.fn().mockReturnValue(null), registerAuthHandlers: vi.fn() }))
vi.mock('../../businessConfig', () => ({ getBusinessConfig: vi.fn().mockReturnValue({ tenant_id: 'test-tenant' }) }))
vi.mock('../../licensing/saleSync', () => ({ pushUnsyncedSales: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../licensing/orderSync', () => ({ pushUnsyncedOrders: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../inactivityDaemon', () => ({ notifySaleOccurred: vi.fn() }))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerSaleHandlers } from '../sale.handler'
import { snapshotShiftMoney } from '../../db/shiftMoney'

type HandlerFn = (_event: unknown, payload: unknown) => Promise<unknown>
function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const now = '2026-12-07T12:00:00.000Z'

describe('venta: precio de lista guardado en cada producto', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop', openedLocally: true,
    }).run()
    db.insert(products).values([
      { id: 'vacio', name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now },
      { id: 'varios', name: 'Varios', category: 'other', unit: 'kg', pluNumber: 250, active: true, createdAt: now },
    ]).run()
    db.insert(productPrices).values({
      id: 'pp-1', productId: 'vacio', storeId: 'store-001', price: 10000, validFrom: '2026-01-01T00:00:00.000Z', createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  async function sell(items: unknown[], total: number, notes?: string) {
    return await getHandler('ipc:create-sale')({}, { items, payments: [{ paymentMethod: 'cash', amount: total }], notes }) as { ok: boolean }
  }

  it('a precio de lista guarda la lista y no marca nada', async () => {
    expect((await sell([{ productId: 'vacio', quantity: 1.5, unitPrice: 10000, subtotal: 15000, priceOrigin: 'ticket' }], 15000)).ok).toBe(true)
    const [item] = db.select().from(saleItems).all()
    expect(item).toMatchObject({ listPrice: 10000, priceFlag: null, priceOrigin: 'ticket' })
  })

  it('un precio escrito distinto a la lista queda marcado, con la lista de ese momento', async () => {
    await sell([{ productId: 'vacio', quantity: 1.5, unitPrice: 9000, subtotal: 13500, priceOrigin: 'typed' }], 13500)
    const [item] = db.select().from(saleItems).all()
    expect(item).toMatchObject({ listPrice: 10000, priceFlag: 'changed', priceOrigin: 'typed' })
  })

  it('un producto sin precio de lista queda como precio libre', async () => {
    await sell([{ productId: 'varios', quantity: 1, unitPrice: 7000, subtotal: 7000 }], 7000)
    const [item] = db.select().from(saleItems).all()
    expect(item).toMatchObject({ listPrice: null, priceFlag: 'no_list', priceOrigin: null })
  })

  it('la ficha del turno cuenta ventas con precio cambiado, no productos', async () => {
    await sell([
      { productId: 'vacio', quantity: 1, unitPrice: 9000, subtotal: 9000 },
      { productId: 'varios', quantity: 1, unitPrice: 7000, subtotal: 7000 },
    ], 16000)
    await sell([{ productId: 'vacio', quantity: 1, unitPrice: 10000, subtotal: 10000 }], 10000)
    const shift = db.select().from(shifts).all()[0]!
    expect(snapshotShiftMoney(db as never, shift, now)?.priceChangedSales).toBe(1)
  })
})
