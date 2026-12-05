import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { customers, debtEvents, sales, shifts, stores, users } from '../../db/schema'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))
vi.mock('../../businessConfig', () => ({ getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-key' })) }))
vi.mock('../../licensing/customerDebtSync', () => ({
  pushUnsyncedCustomerDebtOps: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../lib/deviceHint', () => ({ getDeviceHint: vi.fn(() => 'CAJA-TEST/win32/x64') }))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { pushUnsyncedCustomerDebtOps } from '../../licensing/customerDebtSync'
import { registerDebtPaymentVoidHandlers } from '../debtPaymentVoid.handler'
import { cashDebtCollected } from '../../lib/debtCash'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown
function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const CUST = 'bbbbbbbb-0000-0000-0000-000000000001'
const AT = '2026-12-05T13:00:00.000Z'

describe('anular un cobro de fiado', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  function payment(id: string, overrides: Partial<typeof debtEvents.$inferInsert> = {}) {
    db.insert(debtEvents).values({
      id, customerId: CUST, storeId: 'store-001', eventType: 'partial_payment', amount: -20000,
      paymentMethod: 'cash', shiftId: 'shift-001', createdAt: AT, createdBy: 'user-001',
      ...overrides,
    }).run()
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    const now = new Date().toISOString()
    db.insert(stores).values([
      { id: 'store-001', name: 'Local A', createdAt: now },
      { id: 'store-002', name: 'Local B', createdAt: now },
    ]).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera Test', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values([
      { id: 'shift-001', storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop' },
      { id: 'shift-000', storeId: 'store-001', userId: 'user-001', shiftType: 'evening', startedAt: now, openingCash: 0, source: 'desktop' },
    ]).run()
    db.insert(customers).values({ id: CUST, storeId: 'store-001', name: 'Jorge', active: true, createdAt: now, createdBy: 'user-001' }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerDebtPaymentVoidHandlers()
  })

  it('agrega un «reabierto» que devuelve la deuda y deja el cobro como estaba', () => {
    payment('cobro-1')
    const res = getHandler('ipc:void-debt-payment')(null, { eventId: 'cobro-1', reason: 'Se cargó de más' }) as { ok: boolean }

    expect(res.ok).toBe(true)
    const original = db.select().from(debtEvents).where(eq(debtEvents.id, 'cobro-1')).get()
    expect(original?.amount).toBe(-20000)
    const reversal = db.select().from(debtEvents).where(eq(debtEvents.eventType, 'reopened')).all()
    expect(reversal).toHaveLength(1)
    expect(reversal[0]).toMatchObject({
      voidsEventId: 'cobro-1', amount: 20000, paymentMethod: 'cash', shiftId: 'shift-001',
      notes: 'Se cargó de más', createdByName: 'Cajera Test', syncedAt: null,
    })
    expect(pushUnsyncedCustomerDebtOps).toHaveBeenCalled()
  })

  it('la caja deja de contar el efectivo del cobro anulado', () => {
    payment('cobro-1')
    payment('cobro-2', { amount: -5000, createdAt: '2026-12-05T14:00:00.000Z' })
    getHandler('ipc:void-debt-payment')(null, { eventId: 'cobro-1', reason: 'No pagó' })

    const rows = db.select().from(debtEvents).where(eq(debtEvents.shiftId, 'shift-001')).all()
    expect(cashDebtCollected(rows)).toBe(5000)
  })

  it('un cobro repartido entre locales se anula entero', () => {
    payment('cobro-a', { amount: -12000 })
    payment('cobro-b', { amount: -8000, storeId: 'store-002' })
    const res = getHandler('ipc:void-debt-payment')(null, { eventId: 'cobro-b', reason: 'Error de carga' }) as {
      ok: boolean; data: { voidedIds: string[] }
    }

    expect(res.ok).toBe(true)
    expect(res.data.voidedIds.sort()).toEqual(['cobro-a', 'cobro-b'])
    const reversals = db.select().from(debtEvents).where(eq(debtEvents.eventType, 'reopened')).all()
    expect(reversals.map(r => [r.voidsEventId, r.storeId, r.amount]).sort()).toEqual([
      ['cobro-a', 'store-001', 12000],
      ['cobro-b', 'store-002', 8000],
    ])
  })

  it('no anula dos veces el mismo cobro', () => {
    payment('cobro-1')
    const handler = getHandler('ipc:void-debt-payment')
    handler(null, { eventId: 'cobro-1', reason: 'Error' })
    const again = handler(null, { eventId: 'cobro-1', reason: 'Error' }) as { ok: boolean; code?: string }

    expect(again).toMatchObject({ ok: false, code: 'ALREADY_VOIDED' })
    expect(db.select().from(debtEvents).where(eq(debtEvents.eventType, 'reopened')).all()).toHaveLength(1)
  })

  it('solo anula cobros del turno abierto', () => {
    payment('cobro-viejo', { shiftId: 'shift-000' })
    const res = getHandler('ipc:void-debt-payment')(null, { eventId: 'cobro-viejo', reason: 'Error' }) as { ok: boolean; code?: string }
    expect(res).toMatchObject({ ok: false, code: 'FORBIDDEN' })
  })

  it('pide motivo', () => {
    payment('cobro-1')
    const res = getHandler('ipc:void-debt-payment')(null, { eventId: 'cobro-1', reason: ' ' }) as { ok: boolean; code?: string }
    expect(res).toMatchObject({ ok: false, code: 'REASON_REQUIRED' })
  })

  it('un fiado creado no es un cobro', () => {
    db.insert(sales).values({
      id: 'venta-1', storeId: 'store-001', shiftId: 'shift-001', total: 20000, status: 'confirmed',
      isDebt: true, manualEntry: false, createdAt: AT, createdBy: 'user-001',
    }).run()
    payment('alta', { eventType: 'created', amount: 20000, saleId: 'venta-1', paymentMethod: null })
    const res = getHandler('ipc:void-debt-payment')(null, { eventId: 'alta', reason: 'Error' }) as { ok: boolean; code?: string }
    expect(res).toMatchObject({ ok: false, code: 'NOT_A_PAYMENT' })
  })
})

describe('cashDebtCollected', () => {
  it('suma cobros en efectivo, resta sus anulaciones e ignora tarjeta y altas', () => {
    expect(cashDebtCollected([
      { eventType: 'partial_payment', amount: -10000, paymentMethod: 'cash' },
      { eventType: 'paid', amount: -5000, paymentMethod: 'cash' },
      { eventType: 'reopened', amount: 10000, paymentMethod: 'cash' },
      { eventType: 'partial_payment', amount: -7000, paymentMethod: 'debit' },
      { eventType: 'created', amount: 30000, paymentMethod: null },
    ])).toBe(5000)
  })
})
