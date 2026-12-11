import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, products, productPrices, saleItems, sales } from '../../db/schema'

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

type HandlerFn = (_event: unknown, payload: unknown) => Promise<unknown>
function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const now = '2026-12-07T12:00:00.000Z'

describe('venta: tickets escaneados y origen de cada línea', () => {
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
      { id: 'bolsa', name: 'Bolsa', category: 'bags', unit: 'unit', pluNumber: 900, active: true, createdAt: now },
    ]).run()
    db.insert(productPrices).values({
      id: 'pp-1', productId: 'vacio', storeId: 'store-001', price: 10000, validFrom: '2026-01-01T00:00:00.000Z', createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  const ticket = {
    ticketNo: 1, brand: 'kretz', code: '2099904315165', amount: 15001, articles: null,
    linesSum: 15000, status: 'rounding', splitByApp: false,
  }

  it('guarda el total escaneado, el ticket de cada línea y las bolsas del botón aparte', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items: [
        { productId: 'vacio', quantity: 1.5, unitPrice: 10000, subtotal: 15000, scaleSource: 'kretz', ticketNo: 1 },
        { productId: 'bolsa', quantity: 1, unitPrice: 100, subtotal: 100, scaleSource: 'bag_button' },
      ],
      payments: [{ paymentMethod: 'cash', amount: 15100 }],
      tickets: [ticket],
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const items = db.select().from(saleItems).all()
    expect(items.map(i => [i.productId, i.scaleSource, i.ticketNo])).toEqual([
      ['vacio', 'kretz', 1],
      ['bolsa', 'bag_button', null],
    ])
    const [sale] = db.select().from(sales).all()
    expect(JSON.parse(sale!.ticketsJson!)).toEqual([ticket])

    // La lista de «Consultar turno» trae los tickets y el origen de cada línea.
    const listed = await getHandler('ipc:get-shift-sales')({}, undefined) as { ok: true; data: Array<{ tickets: unknown[]; items: Array<{ scaleSource: string | null; ticketNo: number | null }> }> }
    expect(listed.data[0]!.tickets).toEqual([ticket])
    expect(listed.data[0]!.items.map(i => [i.scaleSource, i.ticketNo])).toEqual([['kretz', 1], ['bag_button', null]])
  })

  it('sin totales escaneados la venta queda como siempre', async () => {
    await getHandler('ipc:create-sale')({}, {
      items: [{ productId: 'vacio', quantity: 1, unitPrice: 10000, subtotal: 10000 }],
      payments: [{ paymentMethod: 'cash', amount: 10000 }],
    })
    const [sale] = db.select().from(sales).all()
    expect(sale!.ticketsJson).toBeNull()
    expect(db.select().from(saleItems).all()[0]).toMatchObject({ scaleSource: null, ticketNo: null })
  })

  it('rechaza una línea que apunta a un ticket que no vino', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items: [{ productId: 'vacio', quantity: 1, unitPrice: 10000, subtotal: 10000, ticketNo: 2 }],
      payments: [{ paymentMethod: 'cash', amount: 10000 }],
      tickets: [ticket],
    }) as { ok: boolean; code?: string }
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(db.select().from(sales).all()).toHaveLength(0)
  })

  it('rechaza un código de total que no son 13 números', async () => {
    const result = await getHandler('ipc:create-sale')({}, {
      items: [{ productId: 'vacio', quantity: 1, unitPrice: 10000, subtotal: 10000, ticketNo: 1 }],
      payments: [{ paymentMethod: 'cash', amount: 10000 }],
      tickets: [{ ...ticket, code: '20999' }],
    }) as { ok: boolean }
    expect(result.ok).toBe(false)
  })
})
