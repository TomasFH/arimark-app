import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, products, sales, orders } from '../../db/schema'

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

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn().mockReturnValue({ tenant_id: 'test-tenant' }),
}))

vi.mock('../../licensing/saleSync', () => ({
  pushUnsyncedSales: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/orderSync', () => ({
  pushUnsyncedOrders: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../inactivityDaemon', () => ({
  notifySaleOccurred: vi.fn(),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerSaleHandlers } from '../sale.handler'

type HandlerFn = (_event: unknown, payload: unknown) => Promise<unknown>

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const now = new Date().toISOString()

describe('sale.handler — recargo', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    // El local tiene descuento por efectivo: con recargo no tiene que aplicarse.
    db.insert(stores).values({
      id: 'store-001',
      name: 'Local 1',
      createdAt: now,
      cashDiscountMinAmount: 50000,
      cashDiscountPercent: 10,
    }).run()
    db.insert(users).values({
      id: 'user-001', name: 'Cajera', storeId: 'store-001', role: 'cashier', active: true, createdAt: now,
    }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop',
    }).run()
    db.insert(products).values({
      id: 'prod-001', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now,
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  const items = [{ productId: 'prod-001', quantity: 1, unitPrice: 100000, subtotal: 100000 }]
  type CreateResult = { ok: boolean; data?: { total: number }; code?: string; error?: string }

  it('crédito con 10%: cobra 110000 y lo guarda en la venta', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'credit', amount: 110000, installments: 3 }],
      surchargePercent: 10,
    }) as CreateResult
    expect(result.ok).toBe(true)
    expect(result.data?.total).toBe(110000)
    const row = db.select().from(sales).all()[0]
    expect(row?.total).toBe(110000)
    expect(row?.surchargeAmount).toBe(10000)
    expect(row?.surchargePercent).toBe(10)
    expect(row?.discountAmount).toBe(0)
    const listed = await getHandler('ipc:get-shift-sales')(null, undefined) as {
      ok: boolean
      data: Array<{ surchargeAmount?: number; surchargePercent?: number }>
    }
    expect(listed.data[0]?.surchargeAmount).toBe(10000)
    expect(listed.data[0]?.surchargePercent).toBe(10)
  })

  it('en efectivo con recargo no aplica el descuento del local', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'cash', amount: 105000 }],
      surchargePercent: 5,
    }) as CreateResult
    expect(result.ok).toBe(true)
    const row = db.select().from(sales).all()[0]
    expect(row?.total).toBe(105000)
    expect(row?.discountAmount).toBe(0)
    expect(row?.surchargeAmount).toBe(5000)
  })

  it('dividido: los medios suman el total con recargo', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [
        { paymentMethod: 'cash', amount: 40000 },
        { paymentMethod: 'credit', amount: 70000, installments: 1 },
      ],
      surchargePercent: 10,
    }) as CreateResult
    expect(result.ok).toBe(true)
    expect(db.select().from(sales).all()[0]?.total).toBe(110000)
  })

  it('rechaza si los pagos no cubren el recargo', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'credit', amount: 100000, installments: 1 }],
      surchargePercent: 10,
    }) as CreateResult
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_PAYLOAD')
    expect(db.select().from(sales).all()).toHaveLength(0)
  })

  it('rechaza recargo junto con descuento', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'credit', amount: 110000, installments: 1 }],
      surchargePercent: 10,
      discountException: true,
    }) as CreateResult
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_PAYLOAD')
  })

  it('rechaza un % fuera de 1 a 100', async () => {
    for (const surchargePercent of [0, 101, 2.5]) {
      const result = await getHandler('ipc:create-sale')({}, {
        items,
        payments: [{ paymentMethod: 'credit', amount: 100000, installments: 1 }],
        surchargePercent,
      }) as CreateResult
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    }
  })

  it('fiado con recargo: el total de la venta lo incluye', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'credit', amount: 50000, installments: 1 }],
      isDebt: true,
      surchargePercent: 10,
    }) as CreateResult
    expect(result.ok).toBe(true)
    const row = db.select().from(sales).all()[0]
    expect(row?.total).toBe(110000)
    expect(row?.surchargeAmount).toBe(10000)
  })

  it('con seña, el recargo sale de lo que falta pagar', async () => {
    db.insert(orders).values({
      id: '33333333-3333-4333-8333-333333333333',
      storeId: 'store-001',
      customerName: 'Juan',
      items: 'Asado',
      pickupDate: '2026-09-11',
      status: 'ready',
      depositAmount: 20000,
      depositMethod: 'cash',
      createdAt: now,
      createdBy: 'user-001',
    }).run()
    const result = await getHandler('ipc:create-sale')({}, {
      items,
      payments: [{ paymentMethod: 'credit', amount: 88000, installments: 1 }],
      orderId: '33333333-3333-4333-8333-333333333333',
      depositCredit: 20000,
      surchargePercent: 10,
    }) as CreateResult
    expect(result.ok).toBe(true)
    const row = db.select().from(sales).all()[0]
    expect(row?.surchargeAmount).toBe(8000)
    expect(row?.total).toBe(108000)
  })
})
