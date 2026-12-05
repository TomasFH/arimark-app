import { describe, it, expect, vi, beforeEach } from 'vitest'
import { v4 as uuidv4 } from 'uuid'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, products, sales, saleItems, salePayments, customers, debtEvents } from '../../db/schema'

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

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerSaleHandlers } from '../sale.handler'
import { computeShiftMoney } from '../../db/shiftMoney'
import type { ShiftSaleRow } from '../../../src/types/hw-api'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', shiftId: 'shift-001' }
const now = new Date().toISOString()

describe('sale.handler — GET_SHIFT_SALES', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  function insertSale(opts: {
    id: string
    total: number
    status?: 'confirmed' | 'in_progress'
    isDebt?: boolean
    customerId?: string | null
    payments: Array<{ method: 'cash' | 'debit' | 'wallet' | 'credit'; amount: number }>
    items?: Array<{ productId: string; qty: number; unitPrice: number; subtotal: number }>
    createdAt?: string
    discountAmount?: number
  }) {
    db.insert(sales).values({
      id: opts.id, storeId: 'store-001', shiftId: 'shift-001', customerId: opts.customerId ?? null,
      total: opts.total, isDebt: opts.isDebt ?? false, status: opts.status ?? 'confirmed',
      manualEntry: false, manualApprovedBy: null, manualApprovedAt: null,
      notes: null, createdAt: opts.createdAt ?? now, createdBy: 'user-001',
      discountAmount: opts.discountAmount ?? 0,
    }).run()
    for (const it of opts.items ?? [{ productId: 'prod-1', qty: 1, unitPrice: opts.total, subtotal: opts.total }]) {
      db.insert(saleItems).values({
        id: uuidv4(), saleId: opts.id, productId: it.productId,
        quantity: it.qty, unitPrice: it.unitPrice, subtotal: it.subtotal, notes: null,
      }).run()
    }
    for (const p of opts.payments) {
      db.insert(salePayments).values({
        id: uuidv4(), saleId: opts.id, paymentMethod: p.method, amount: p.amount,
        createdAt: now, createdBy: 'user-001',
      }).run()
    }
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db

    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 5000, source: 'desktop',
    }).run()
    db.insert(products).values({ id: 'prod-1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  it('retorna lista vacía si no hay ventas', () => {
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.ok).toBe(true)
    expect(result.data).toHaveLength(0)
  })

  it('un fiado trae el nombre del cliente', () => {
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María López', createdAt: now, createdBy: 'user-001',
    }).run()
    insertSale({ id: 'sale-fiado', total: 100000, isDebt: true, customerId: 'cust-1', payments: [] })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data[0]?.customerName).toBe('María López')
    expect(result.data[0]?.isDebt).toBe(true)
  })

  it('separa efectivo de digital en venta combinada', () => {
    insertSale({
      id: 'sale-1', total: 10000,
      payments: [{ method: 'cash', amount: 6000 }, { method: 'debit', amount: 4000 }],
    })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.ok).toBe(true)
    expect(result.data).toHaveLength(1)
    expect(result.data[0]!.cashAmount).toBe(6000)
    expect(result.data[0]!.digitalAmount).toBe(4000)
    expect(result.data[0]!.discountAmount).toBe(0)
    expect(result.data[0]!.paymentMethods.sort()).toEqual(['cash', 'debit'])
    expect(result.data[0]!.payments).toEqual([
      { method: 'cash', amount: 6000 },
      { method: 'debit', amount: 4000 },
    ])
  })

  it('un fiado sin cobro no trae medios, y uno con seña conserva el pago', () => {
    insertSale({ id: 'sale-fiado', total: 99999, isDebt: true, payments: [] })
    insertSale({
      id: 'sale-parcial',
      total: 10000,
      isDebt: true,
      payments: [{ method: 'cash', amount: 2000 }],
    })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    const pure = result.data.find(row => row.id === 'sale-fiado')
    const partial = result.data.find(row => row.id === 'sale-parcial')
    expect(pure?.isDebt).toBe(true)
    expect(pure?.paymentMethods).toEqual([])
    expect(pure?.payments).toEqual([])
    expect(partial?.isDebt).toBe(true)
    expect(partial?.payments).toEqual([{ method: 'cash', amount: 2000 }])
  })

  it('venta 100% digital no suma efectivo', () => {
    insertSale({ id: 'sale-2', total: 8000, payments: [{ method: 'wallet', amount: 8000 }] })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data[0]!.cashAmount).toBe(0)
    expect(result.data[0]!.digitalAmount).toBe(8000)
  })

  it('venta 100% efectivo no suma digital', () => {
    insertSale({ id: 'sale-3', total: 7000, payments: [{ method: 'cash', amount: 7000 }] })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data[0]!.cashAmount).toBe(7000)
    expect(result.data[0]!.digitalAmount).toBe(0)
  })

  it('excluye ventas no confirmadas', () => {
    insertSale({ id: 'sale-ok', total: 6000, payments: [{ method: 'cash', amount: 6000 }] })
    insertSale({ id: 'sale-wip', total: 9000, status: 'in_progress', payments: [{ method: 'cash', amount: 9000 }] })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data).toHaveLength(1)
    expect(result.data[0]!.id).toBe('sale-ok')
  })

  it('devuelve discountAmount para el precio de lista tachado', () => {
    insertSale({
      id: 'sale-desc',
      total: 90000,
      discountAmount: 10000,
      payments: [{ method: 'cash', amount: 50000 }, { method: 'debit', amount: 40000 }],
    })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.ok).toBe(true)
    expect(result.data[0]!.total).toBe(90000)
    expect(result.data[0]!.discountAmount).toBe(10000)
  })

  it('incluye los ítems con nombre de producto', () => {
    insertSale({
      id: 'sale-4', total: 16000,
      items: [{ productId: 'prod-1', qty: 1, unitPrice: 16000, subtotal: 16000 }],
      payments: [{ method: 'cash', amount: 16000 }],
    })
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data[0]!.items).toHaveLength(1)
    expect(result.data[0]!.items[0]!.productName).toBe('Asado')
  })

  it('rechaza si no hay sesión activa', () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('NO_SESSION')
  })

  it('incluye ventas canceladas (soft) para que la cajera las vea tachadas', () => {
    const cancelledId = uuidv4()
    insertSale({ id: cancelledId, total: 4000, payments: [{ method: 'cash', amount: 4000 }] })
    db.update(sales).set({ status: 'cancelled' }).where(eq(sales.id, cancelledId)).run()
    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    expect(result.data).toHaveLength(1)
    expect(result.data[0]!.status).toBe('cancelled')
    expect(result.data[0]!.cashAmount).toBe(4000)
  })

  it('marca el fiado que tuvo un cobro posterior y no la seña del ticket', () => {
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    insertSale({
      id: 'con-cobro', total: 150000, isDebt: true, customerId: 'cust-1',
      payments: [{ method: 'cash', amount: 50000 }],
    })
    insertSale({
      id: 'solo-sena', total: 150000, isDebt: true, customerId: 'cust-1',
      payments: [{ method: 'cash', amount: 50000 }],
    })
    db.insert(debtEvents).values([
      {
        id: uuidv4(), customerId: 'cust-1', saleId: 'con-cobro', storeId: 'store-001',
        eventType: 'partial_payment', amount: -20000, paymentMethod: 'cash',
        shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
      },
      {
        id: uuidv4(), customerId: 'cust-1', saleId: 'solo-sena', storeId: 'store-001',
        eventType: 'created', amount: 100000, shiftId: 'shift-001',
        createdAt: now, createdBy: 'user-001',
      },
    ]).run()

    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    const byId = new Map(result.data.map(row => [row.id, row]))
    expect(byId.get('con-cobro')?.hasLaterCollection).toBe(true)
    expect(byId.get('solo-sena')?.hasLaterCollection).toBe(false)
  })

  it('marca el fiado cuya deuda ya se canceló desde Fiados', () => {
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    insertSale({ id: 'fiado-cancelado', total: 50000, isDebt: true, customerId: 'cust-1', payments: [] })
    insertSale({ id: 'fiado-vigente', total: 30000, isDebt: true, customerId: 'cust-1', payments: [] })
    const later = new Date(Date.parse(now) + 60_000).toISOString()
    db.insert(debtEvents).values([
      {
        id: uuidv4(), customerId: 'cust-1', saleId: 'fiado-cancelado', storeId: 'store-001',
        eventType: 'created', amount: 50000, shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
      },
      {
        id: uuidv4(), customerId: 'cust-1', saleId: null, storeId: 'store-001',
        eventType: 'cancelled', amount: -50000, shiftId: 'shift-001', createdAt: later, createdBy: 'user-001',
      },
      {
        id: uuidv4(), customerId: 'cust-1', saleId: 'fiado-vigente', storeId: 'store-001',
        eventType: 'created', amount: 30000, shiftId: 'shift-001',
        createdAt: new Date(Date.parse(now) + 120_000).toISOString(), createdBy: 'user-001',
      },
    ]).run()

    const result = getHandler('ipc:get-shift-sales')(null) as { ok: boolean; data: ShiftSaleRow[] }
    const byId = new Map(result.data.map(row => [row.id, row]))
    expect(byId.get('fiado-cancelado')?.debtCancelledInFiados).toBe(true)
    // Se fió después de la cancelación: sigue debiendo.
    expect(byId.get('fiado-vigente')?.debtCancelledInFiados).toBe(false)
  })
})

describe('sale.handler — CANCEL_SALE', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db

    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 5000, source: 'desktop',
    }).run()
    db.insert(products).values({ id: 'prod-1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
  })

  it('cancela una venta confirmada del turno', () => {
    const saleId = uuidv4()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001', customerId: null,
      total: 3000, isDebt: false, status: 'confirmed',
      manualEntry: false, notes: null, createdAt: now, createdBy: 'user-001',
    }).run()

    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(sales).where(eq(sales.id, saleId)).get()?.status).toBe('cancelled')
  })

  it('no cancela dos veces la misma venta', () => {
    const saleId = uuidv4()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001',
      total: 3000, isDebt: false, status: 'cancelled',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('ALREADY_CANCELLED')
  })

  it('rechaza id que no es UUID', () => {
    const result = getHandler('ipc:cancel-sale')(null, 'sale-1') as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('VALIDATION_ERROR')
  })

  it('rechaza venta de otro turno', () => {
    db.insert(shifts).values({
      id: 'shift-otro', storeId: 'store-001', userId: 'user-001',
      shiftType: 'evening', startedAt: now, openingCash: 0, source: 'desktop',
    }).run()
    const saleId = uuidv4()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-otro',
      total: 1000, isDebt: false, status: 'confirmed',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('FORBIDDEN')
  })

  it('rechaza venta inexistente', () => {
    const result = getHandler('ipc:cancel-sale')(null, uuidv4()) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('NOT_FOUND')
  })

  it('anular un fiado sin pagos devuelve la deuda entera', () => {
    const saleId = uuidv4()
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001', customerId: 'cust-1',
      total: 8000, isDebt: true, status: 'confirmed',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(debtEvents).values({
      id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
      eventType: 'created', amount: 8000, shiftId: 'shift-001',
      createdAt: now, createdBy: 'user-001',
    }).run()

    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(sales).where(eq(sales.id, saleId)).get()?.status).toBe('cancelled')
    const events = db.select().from(debtEvents).where(eq(debtEvents.saleId, saleId)).all()
    expect(events).toHaveLength(2)
    expect(events.find(row => row.eventType === 'cancelled')).toMatchObject({
      amount: -8000,
      notes: 'Anulada en la caja',
      createdBy: 'user-001',
    })
    expect(events.find(row => row.eventType === 'cancelled')?.deviceHint).toMatch(/.+\/.+\/.+/)
    expect(events.find(row => row.eventType === 'cancelled')?.createdByName).not.toMatch(/^Usuario /)
  })

  it('un fiado con seña en el ticket anula la venta y devuelve solo la deuda', () => {
    const saleId = uuidv4()
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001', customerId: 'cust-1',
      total: 150000, isDebt: true, status: 'confirmed',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(salePayments).values({
      id: uuidv4(), saleId, paymentMethod: 'cash', amount: 50000,
      createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(debtEvents).values({
      id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
      eventType: 'created', amount: 100000, shiftId: 'shift-001',
      createdAt: now, createdBy: 'user-001',
    }).run()

    expect(computeShiftMoney(db as never, 'shift-001').cashTotal).toBe(50000)
    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(sales).where(eq(sales.id, saleId)).get()?.status).toBe('cancelled')
    expect(computeShiftMoney(db as never, 'shift-001').cashTotal).toBe(0)
    expect(computeShiftMoney(db as never, 'shift-001').debtTotal).toBe(0)
    const cancelled = db.select().from(debtEvents).where(eq(debtEvents.saleId, saleId)).all()
      .find(row => row.eventType === 'cancelled')
    expect(cancelled?.amount).toBe(-100000)
  })

  it('con el cobro anulado, el fiado se puede anular y la caja no cuenta ese cobro', () => {
    const saleId = uuidv4()
    const paymentId = uuidv4()
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001', customerId: 'cust-1',
      total: 100000, isDebt: true, status: 'confirmed',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(debtEvents).values([
      {
        id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
        eventType: 'created', amount: 100000, shiftId: 'shift-001',
        createdAt: now, createdBy: 'user-001',
      },
      {
        id: paymentId, customerId: 'cust-1', saleId, storeId: 'store-001',
        eventType: 'partial_payment', amount: -20000, paymentMethod: 'cash',
        shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
      },
      {
        id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
        eventType: 'reopened', amount: 20000, paymentMethod: 'cash', voidsEventId: paymentId,
        notes: 'Se cargó mal', shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
      },
    ]).run()

    expect(computeShiftMoney(db as never, 'shift-001').cashTotal).toBe(0)
    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(sales).where(eq(sales.id, saleId)).get()?.status).toBe('cancelled')
  })

  it('un cobro posterior del fiado bloquea la anulación aunque haya seña', () => {
    const saleId = uuidv4()
    db.insert(customers).values({
      id: 'cust-1', storeId: 'store-001', name: 'María', createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(sales).values({
      id: saleId, storeId: 'store-001', shiftId: 'shift-001', customerId: 'cust-1',
      total: 150000, isDebt: true, status: 'confirmed',
      manualEntry: false, createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(salePayments).values({
      id: uuidv4(), saleId, paymentMethod: 'cash', amount: 50000,
      createdAt: now, createdBy: 'user-001',
    }).run()
    db.insert(debtEvents).values([
      {
        id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
        eventType: 'created', amount: 100000, shiftId: 'shift-001',
        createdAt: now, createdBy: 'user-001',
      },
      {
        id: uuidv4(), customerId: 'cust-1', saleId, storeId: 'store-001',
        eventType: 'partial_payment', amount: -20000, paymentMethod: 'cash',
        shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
      },
    ]).run()

    const result = getHandler('ipc:cancel-sale')(null, saleId) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('DEBT_HAS_PAYMENT')
    expect(db.select().from(sales).where(eq(sales.id, saleId)).get()?.status).toBe('confirmed')
    expect(computeShiftMoney(db as never, 'shift-001').cashTotal).toBe(70000)
    expect(db.select().from(debtEvents).where(eq(debtEvents.saleId, saleId)).all()
      .some(row => row.eventType === 'cancelled')).toBe(false)
  })

  it('rechaza si no hay sesión', () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    const result = getHandler('ipc:cancel-sale')(null, uuidv4()) as { ok: boolean; code: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('NO_SESSION')
  })
})
