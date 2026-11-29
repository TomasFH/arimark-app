/**
 * Venta «a cuenta de proveedor»: baja la deuda con el proveedor, no entra en la caja,
 * queda en su propia línea de la ficha y vuelve la deuda si se anula.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, products, providers, providerDebtEvents, salePayments, sales } from '../../db/schema'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
}))
vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))
vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))
vi.mock('../../activeSession', () => ({
  getActiveSession: vi.fn(),
}))
vi.mock('../auth.handler', () => ({
  getStoredAdminSession: vi.fn().mockReturnValue(null),
  registerAuthHandlers: vi.fn(),
}))
vi.mock('../inactivityDaemon', () => ({
  notifySaleOccurred: vi.fn(),
}))
vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-tenant' })),
}))
vi.mock('../../licensing/saleSync', () => ({
  pushUnsyncedSales: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerSaleHandlers } from '../sale.handler'
import { computeShiftMoney } from '../../db/shiftMoney'
import { pushUnsyncedDebtEvents } from '../../licensing/providerSync'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const now = new Date().toISOString()
const ITEMS = [{ productId: 'prod-1', quantity: 10, unitPrice: 20_000, subtotal: 200_000 }]

describe('venta a cuenta de proveedor', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  function osoBalance(): number {
    return db.select().from(providerDebtEvents).where(eq(providerDebtEvents.providerId, 'oso')).all()
      .reduce((sum, ev) => sum + (ev.type === 'debt' ? ev.amount : -ev.amount), 0)
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop', openedLocally: true,
    }).run()
    db.insert(products).values({ id: 'prod-1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now }).run()
    db.insert(providers).values({ id: 'oso', name: 'Oso', nameKey: 'oso', createdAt: now, createdBy: 'user-001' }).run()
    // El local le debe $1.000.000 al Oso.
    db.insert(providerDebtEvents).values({
      id: 'deuda-oso', storeId: 'store-001', providerId: 'oso', provider: 'Oso', type: 'debt',
      amount: 1_000_000, shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  it('baja la deuda con el proveedor, queda en su línea y no entra en la caja', async () => {
    const result = await getHandler('ipc:create-sale')(null, {
      items: ITEMS,
      payments: [{ paymentMethod: 'provider', amount: 200_000, providerId: 'oso' }],
    }) as { ok: boolean; data: { saleId: string } }
    expect(result.ok).toBe(true)
    expect(osoBalance()).toBe(800_000)
    const event = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.saleId, result.data.saleId)).get()
    expect(event).toMatchObject({ type: 'payment', amount: 200_000, storeId: 'store-001', shiftId: 'shift-001' })
    expect(db.select().from(salePayments).all()[0]).toMatchObject({ paymentMethod: 'provider', providerId: 'oso' })
    expect(pushUnsyncedDebtEvents).toHaveBeenCalled()

    const money = computeShiftMoney(db as unknown as ReturnType<typeof getDb>, 'shift-001')
    expect(money).toMatchObject({ soldTotal: 200_000, cashTotal: 0, cardWalletTotal: 0, providerAccountTotal: 200_000 })
  })

  it('anular la venta devuelve la deuda una sola vez', async () => {
    const created = await getHandler('ipc:create-sale')(null, {
      items: ITEMS,
      payments: [{ paymentMethod: 'provider', amount: 200_000, providerId: 'oso' }],
    }) as { ok: boolean; data: { saleId: string } }
    const cancel = getHandler('ipc:cancel-sale')
    expect(cancel(null, created.data.saleId)).toMatchObject({ ok: true })
    expect(osoBalance()).toBe(1_000_000)
    expect(db.select().from(sales).where(eq(sales.id, created.data.saleId)).get()?.status).toBe('cancelled')
    expect(cancel(null, created.data.saleId)).toMatchObject({ ok: false, code: 'ALREADY_CANCELLED' })
    expect(osoBalance()).toBe(1_000_000)
    const money = computeShiftMoney(db as unknown as ReturnType<typeof getDb>, 'shift-001')
    expect(money.providerAccountTotal).toBe(0)
  })

  it('pide el proveedor', async () => {
    const result = await getHandler('ipc:create-sale')(null, {
      items: ITEMS,
      payments: [{ paymentMethod: 'provider', amount: 200_000 }],
    })
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('rechaza un proveedor que no existe', async () => {
    const result = await getHandler('ipc:create-sale')(null, {
      items: ITEMS,
      payments: [{ paymentMethod: 'provider', amount: 200_000, providerId: 'nadie' }],
    })
    expect(result).toMatchObject({ ok: false, code: 'PROVIDER_NOT_FOUND' })
    expect(db.select().from(sales).all()).toHaveLength(0)
  })

  it('no se mezcla con fiado ni con dos proveedores', async () => {
    const twice = await getHandler('ipc:create-sale')(null, {
      items: ITEMS,
      payments: [
        { paymentMethod: 'provider', amount: 100_000, providerId: 'oso' },
        { paymentMethod: 'provider', amount: 100_000, providerId: 'oso' },
      ],
    })
    expect(twice).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(osoBalance()).toBe(1_000_000)
  })
})
