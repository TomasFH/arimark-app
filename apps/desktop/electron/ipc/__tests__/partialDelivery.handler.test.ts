import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn().mockReturnValue([]) },
  net: { isOnline: vi.fn(() => true) },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/dailyBackup', () => ({ requestDailyBackup: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

vi.mock('../../activeSession', () => ({
  getActiveSession: vi.fn(),
  updateActiveShift: vi.fn(),
}))

vi.mock('../inactivityDaemon', () => ({
  startDaemon: vi.fn(),
  stopDaemon: vi.fn(),
  dismissWarning: vi.fn(),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn().mockReturnValue({ inactivityThresholdHours: 2, tenant_id: 'test-tenant' }),
}))

const { mockPushUnsyncedShifts } = vi.hoisted(() => ({
  mockPushUnsyncedShifts: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/shiftSync', () => ({
  pushUnsyncedShifts: mockPushUnsyncedShifts,
  reconcileStoreShifts: vi.fn().mockResolvedValue(undefined),
  loadCashHandoverForStore: vi.fn().mockResolvedValue(null),
}))

import { ipcMain } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerShiftHandlers } from '../shift.handler'
import { registerPartialDeliveryHandlers } from '../partialDelivery.handler'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, shiftCashDeliveries } from '../../db/schema'
import type { PartialDeliveryRow, ShiftSummary } from '../../../src/types/hw-api'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown | Promise<unknown>

function handler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001', displayName: 'Cajera Test' }

async function seed() {
  const { db } = await createInMemoryDb()
  const now = new Date().toISOString()
  db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
  db.insert(users).values({ id: 'user-001', name: 'Cajera Test', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
  db.insert(shifts).values({
    id: 'shift-001', storeId: 'store-001', userId: 'user-001', shiftType: 'morning',
    startedAt: now, openingCash: 10_000, source: 'desktop', syncedAt: now,
  }).run()
  vi.mocked(getActiveSession).mockReturnValue(SESSION)
  vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  return db
}

async function add(amount: number, notes?: string) {
  return await handler('ipc:add-partial-delivery')({}, { amount, notes }) as { ok: boolean; data: PartialDeliveryRow; error?: string }
}

async function summary(): Promise<ShiftSummary> {
  const r = await handler('ipc:get-shift-summary')({}) as { ok: true; data: ShiftSummary }
  expect(r.ok).toBe(true)
  return r.data
}

describe('entrega parcial', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    registerShiftHandlers()
    registerPartialDeliveryHandlers()
  })

  it('resta de la caja, anota quién fue y marca el turno para subir', async () => {
    const db = await seed()
    const r = await add(3_000, 'Se la llevó Juan')
    expect(r.ok).toBe(true)
    expect(r.data).toMatchObject({ amount: 3_000, notes: 'Se la llevó Juan', createdByName: 'Cajera Test', voidedAt: null })

    const s = await summary()
    expect(s.cashInHand).toBe(7_000)
    expect(s.partialDeliveredTotal).toBe(3_000)
    expect(s.partialDeliveries).toHaveLength(1)

    expect(db.select().from(shifts).where(eq(shifts.id, 'shift-001')).get()?.syncedAt).toBeNull()
    expect(mockPushUnsyncedShifts).toHaveBeenCalledWith('test-tenant')
  })

  it('rechaza monto 0 o sin turno', async () => {
    await seed()
    expect((await add(0)).ok).toBe(false)
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: null })
    expect((await add(500)).ok).toBe(false)
  })

  it('anular pide motivo y devuelve la plata a la caja', async () => {
    const db = await seed()
    const { data } = await add(2_000)

    const sinMotivo = await handler('ipc:void-partial-delivery')({}, { id: data.id, reason: ' ' }) as { ok: boolean }
    expect(sinMotivo.ok).toBe(false)

    const ok = await handler('ipc:void-partial-delivery')({}, { id: data.id, reason: 'Cargada dos veces' }) as { ok: boolean }
    expect(ok.ok).toBe(true)
    const row = db.select().from(shiftCashDeliveries).where(eq(shiftCashDeliveries.id, data.id)).get()
    expect(row).toMatchObject({ voidedReason: 'Cargada dos veces', voidedByName: 'Cajera Test' })

    const s = await summary()
    expect(s.cashInHand).toBe(10_000)
    expect(s.partialDeliveredTotal).toBe(0)
    expect(s.partialDeliveries?.[0]?.voidedAt).toBeTruthy()
  })

  it('no anula una entrega de otro turno', async () => {
    await seed()
    const { data } = await add(1_000)
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: 'shift-otro' })
    const r = await handler('ipc:void-partial-delivery')({}, { id: data.id, reason: 'Probando' }) as { ok: boolean; code?: string }
    expect(r).toMatchObject({ ok: false, code: 'NOT_FOUND' })
  })

  it('al cerrar suma las parciales a lo entregado y al efectivo al cerrar; quedó no cambia', async () => {
    const db = await seed()
    await add(3_000)
    await add(1_000)
    const voided = await add(500)
    await handler('ipc:void-partial-delivery')({}, { id: voided.data.id, reason: 'Error' })

    // En caja tienen que quedar 6.000. Entrega final 2.000, quedan 4.000.
    expect((await summary()).cashInHand).toBe(6_000)
    const r = await handler('ipc:close-shift')({}, { closingCash: 6_000, cashLeft: 4_000, deliveredAmount: 2_000 }) as { ok: boolean }
    expect(r.ok).toBe(true)

    const row = db.select().from(shifts).where(eq(shifts.id, 'shift-001')).get()
    expect(row).toMatchObject({ cashLeft: 4_000, deliveredAmount: 6_000, closingCash: 10_000 })
  })

  it('sin entrega al cerrar, lo entregado son las parciales', async () => {
    const db = await seed()
    await add(3_000)
    await handler('ipc:close-shift')({}, { closingCash: 7_000, cashLeft: 7_000 })
    const row = db.select().from(shifts).where(eq(shifts.id, 'shift-001')).get()
    expect(row).toMatchObject({ cashLeft: 7_000, deliveredAmount: 3_000, closingCash: 10_000 })
  })

  it('no se puede cargar con el turno ya cerrado', async () => {
    await seed()
    await handler('ipc:close-shift')({}, { closingCash: 10_000, cashLeft: 10_000 })
    vi.mocked(getActiveSession).mockReturnValue(SESSION)
    const r = await add(100)
    expect(r.ok).toBe(false)
  })

  it('cerrar el turno de otra cajera suma las parciales a «se retiró»', async () => {
    const db = await seed()
    await add(3_000)
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, userId: 'user-002', shiftId: null })
    const r = await handler('ipc:close-other-shift')({}, { shiftId: 'shift-001', cashLeft: 7_000, withdrawn: 0 }) as { ok: boolean }
    expect(r.ok).toBe(true)
    const row = db.select().from(shifts).where(eq(shifts.id, 'shift-001')).get()
    expect(row).toMatchObject({ cashLeft: 7_000, deliveredAmount: 3_000, closingCash: 10_000 })
  })
})
