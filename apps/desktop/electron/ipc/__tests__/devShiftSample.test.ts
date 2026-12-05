import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import {
  stores, users, shifts, products, productPrices, sales, expenses, debtEvents,
  orders, employeeVales, shiftCashDeliveries,
} from '../../db/schema'
import { buildInjectChains } from '../../../src/lib/injectChains'
import type { ShiftInjectRow } from '../../../src/types/hw-api'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerDevShiftSampleHandler, type ShiftSampleCounts } from '../devShiftSample'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', shiftId: 'shift-001', displayName: 'Cajera' }
const now = new Date().toISOString()

describe('devShiftSample — turno de ejemplo para Consultar turno', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  async function seedBase() {
    const instance = await createInMemoryDb()
    db = instance.db
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 5000, source: 'desktop',
    }).run()
    db.insert(products).values({
      id: 'prod-1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: now,
    }).run()
    db.insert(productPrices).values({
      id: uuidv4(), productId: 'prod-1', storeId: 'store-001', price: 16000,
      validFrom: '2026-01-01T00:00:00.000Z', validTo: null, createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
  })

  it('carga varios movimientos en cada pestaña de Consultar turno', async () => {
    await seedBase()
    registerDevShiftSampleHandler()
    const r = getHandler('ipc:dev-seed-shift-sample')(null) as { ok: boolean; data: ShiftSampleCounts }
    expect(r.ok).toBe(true)
    const c = r.data
    for (const n of Object.values(c)) expect(n).toBeGreaterThan(1)

    const shiftId = 'shift-001'
    const rows = db.select().from(expenses).where(eq(expenses.shiftId, shiftId)).all()
    expect(rows.filter(e => e.kind === 'expense')).toHaveLength(c.expenses)
    expect(rows.filter(e => e.kind === 'inject' && e.injectReason !== 'sobre_aparte')).toHaveLength(5)
    expect(rows.filter(e => e.injectReason === 'sobre_aparte')).toHaveLength(3)
    expect(db.select().from(orders).where(eq(orders.depositShiftId, shiftId)).all()).toHaveLength(c.deposits)
    expect(db.select().from(employeeVales).where(eq(employeeVales.shiftId, shiftId)).all()).toHaveLength(c.vales)
    expect(db.select().from(shiftCashDeliveries).where(eq(shiftCashDeliveries.shiftId, shiftId)).all()).toHaveLength(c.partials)
    expect(db.select().from(debtEvents).where(eq(debtEvents.shiftId, shiftId)).all()).toHaveLength(c.debts)
    expect(db.select().from(sales).where(eq(sales.shiftId, shiftId)).all().length).toBeGreaterThan(c.sales)
  })

  it('el ingreso corregido forma una sola cadena con su historial', async () => {
    await seedBase()
    registerDevShiftSampleHandler()
    getHandler('ipc:dev-seed-shift-sample')(null)
    const injects = db.select().from(expenses).where(eq(expenses.kind, 'inject')).all() as unknown as ShiftInjectRow[]
    const caja = buildInjectChains(injects.filter(i => i.injectReason !== 'sobre_aparte'))
    const sobre = buildInjectChains(injects.filter(i => i.injectReason === 'sobre_aparte'))
    // 5 filas, pero el corregido (original + nuevo) es un solo movimiento
    expect(caja).toHaveLength(4)
    expect(caja.some(ch => ch.entries.length === 2 && !ch.current.voidedAt)).toBe(true)
    expect(sobre).toHaveLength(3)
  })

  it('cada clic suma más sin chocar con lo ya cargado', async () => {
    await seedBase()
    registerDevShiftSampleHandler()
    const first = getHandler('ipc:dev-seed-shift-sample')(null) as { ok: boolean }
    const second = getHandler('ipc:dev-seed-shift-sample')(null) as { ok: boolean }
    expect(first.ok && second.ok).toBe(true)
    expect(db.select().from(shiftCashDeliveries).all()).toHaveLength(6)
  })

  it('falla con mensaje claro sin sesión o sin turno', async () => {
    await seedBase()
    registerDevShiftSampleHandler()
    vi.mocked(getActiveSession).mockReturnValue(null)
    expect(getHandler('ipc:dev-seed-shift-sample')(null)).toMatchObject({ ok: false, code: 'NO_SESSION' })
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: null } as ReturnType<typeof getActiveSession>)
    expect(getHandler('ipc:dev-seed-shift-sample')(null)).toMatchObject({ ok: false, code: 'NO_SHIFT' })
  })
})
