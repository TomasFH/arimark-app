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
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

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

const { mockPushExpenses } = vi.hoisted(() => ({ mockPushExpenses: vi.fn().mockResolvedValue(undefined) }))

vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: mockPushExpenses,
}))
vi.mock('../../licensing/shiftSync', () => ({
  pushUnsyncedShifts: vi.fn().mockResolvedValue(undefined),
  reconcileStoreShifts: vi.fn().mockResolvedValue(undefined),
  loadCashHandoverForStore: vi.fn().mockResolvedValue(null),
}))
vi.mock('../../licensing/shiftRevisionSync', () => ({
  pushUnsyncedShiftRevisions: vi.fn().mockResolvedValue(undefined),
  pullShiftRevisions: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedProviders: vi.fn().mockResolvedValue(undefined),
  markDebtEventsDeletedInFirestore: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/saleSync', () => ({ pushUnsyncedSales: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../licensing/firebase', () => ({ isFirebaseAvailable: vi.fn(() => false) }))

import { ipcMain } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerShiftHandlers } from '../shift.handler'
import { registerInjectCorrectionHandlers } from '../injectCorrection.handler'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, expenses, shiftRevisions } from '../../db/schema'
import type { ShiftInjectRow, ShiftSummary } from '../../../src/types/hw-api'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown | Promise<unknown>

function handler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001', displayName: 'Cajera Test' }

async function seed(opts: { closed?: boolean } = {}) {
  const { db } = await createInMemoryDb()
  const now = new Date().toISOString()
  db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
  db.insert(users).values({ id: 'user-001', name: 'Cajera Test', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
  db.insert(shifts).values({
    id: 'shift-001', storeId: 'store-001', userId: 'user-001', shiftType: 'morning',
    startedAt: now, openingCash: 10_000, source: 'desktop',
    ...(opts.closed ? { closedAt: now, closingCash: 10_000, cashLeft: 10_000 } : {}),
  }).run()
  db.insert(expenses).values([
    { id: 'sobre-1', storeId: 'store-001', shiftId: 'shift-001', kind: 'inject', injectReason: 'sobre_aparte', concept: 'Sobre aparte', amount: 570_000, notes: 'clienta', createdAt: now, createdBy: 'user-001' },
    { id: 'aporte-1', storeId: 'store-001', shiftId: 'shift-001', kind: 'inject', injectReason: 'aporte', concept: 'Aporte', amount: 5_000, createdAt: now, createdBy: 'user-001' },
  ]).run()
  vi.mocked(getActiveSession).mockReturnValue(opts.closed ? { ...SESSION, shiftId: null } : SESSION)
  vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  return db
}

async function summary(): Promise<ShiftSummary> {
  const r = await handler('ipc:get-shift-summary')({}) as { ok: true; data: ShiftSummary }
  return r.data
}

describe('corregir y anular ingresos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    registerShiftHandlers()
    registerInjectCorrectionHandlers()
  })

  it('corrige el importe del sobre: el original queda tachado y el sobre baja', async () => {
    const db = await seed()
    expect((await summary()).sobreAparteTotal).toBe(570_000)

    const r = await handler('ipc:correct-shift-inject')({}, { id: 'sobre-1', amount: 100_000, reason: 'Solo pudo transferir 100 mil' }) as { ok: boolean; data: { id: string } }
    expect(r.ok).toBe(true)

    const original = db.select().from(expenses).where(eq(expenses.id, 'sobre-1')).get()
    expect(original?.voidedAt).toBeTruthy()
    expect(original?.voidedByName).toBe('Cajera Test')
    expect(original?.voidedReason).toContain('Solo pudo transferir 100 mil')
    const nuevo = db.select().from(expenses).where(eq(expenses.id, r.data.id)).get()
    expect(nuevo).toMatchObject({ amount: 100_000, injectReason: 'sobre_aparte', notes: 'clienta', voidedAt: null })

    const s = await summary()
    expect(s.sobreAparteTotal).toBe(100_000)
    expect(s.cashInHand).toBe(15_000)
    expect(mockPushExpenses).toHaveBeenCalled()

    const list = await handler('ipc:list-shift-injects')({}) as { ok: true; data: ShiftInjectRow[] }
    expect(list.data).toHaveLength(3)
  })

  it('corregir un sobre con recargo lo vuelve a calcular con el mismo %, y el sobre suma el efectivo', async () => {
    const db = await seed()
    db.update(expenses).set({ amount: 100_000, surchargePercent: 5, surchargeAmount: 5_000 }).where(eq(expenses.id, 'sobre-1')).run()

    const r = await handler('ipc:correct-shift-inject')({}, { id: 'sobre-1', amount: 80_000, reason: 'Eran 80 mil' }) as { ok: boolean; data: { id: string } }
    expect(r.ok).toBe(true)
    const nuevo = db.select().from(expenses).where(eq(expenses.id, r.data.id)).get()
    expect(nuevo).toMatchObject({ amount: 80_000, surchargePercent: 5, surchargeAmount: 4_000 })
    expect((await summary()).sobreAparteTotal).toBe(80_000)

    const list = await handler('ipc:list-shift-injects')({}) as { ok: true; data: ShiftInjectRow[] }
    expect(list.data.find(row => row.id === r.data.id)).toMatchObject({ surchargePercent: 5, surchargeAmount: 4_000 })
  })

  it('corregir un sobre viejo (sin recargo) sigue sin recargo', async () => {
    const db = await seed()
    const r = await handler('ipc:correct-shift-inject')({}, { id: 'sobre-1', amount: 100_000, reason: 'Eran 100 mil' }) as { ok: boolean; data: { id: string } }
    const nuevo = db.select().from(expenses).where(eq(expenses.id, r.data.id)).get()
    expect(nuevo).toMatchObject({ surchargePercent: null, surchargeAmount: null })
  })

  it('anular un aporte pide motivo y lo saca de la caja', async () => {
    await seed()
    const sin = await handler('ipc:void-shift-inject')({}, { id: 'aporte-1', reason: '' }) as { ok: boolean; code?: string }
    expect(sin).toMatchObject({ ok: false, code: 'REASON_REQUIRED' })
    const ok = await handler('ipc:void-shift-inject')({}, { id: 'aporte-1', reason: 'Cargado de más' }) as { ok: boolean }
    expect(ok.ok).toBe(true)
    expect((await summary()).cashInHand).toBe(10_000)
  })

  it('rechaza un motivo de más de 100 letras al corregir o anular', async () => {
    await seed()
    const largo = 'a'.repeat(101)
    const anular = await handler('ipc:void-shift-inject')({}, { id: 'aporte-1', reason: largo }) as { ok: boolean; code?: string }
    expect(anular).toMatchObject({ ok: false, code: 'REASON_TOO_LONG' })
    const corregir = await handler('ipc:correct-shift-inject')({}, { id: 'aporte-1', amount: 6_000, reason: largo }) as { ok: boolean; code?: string }
    expect(corregir).toMatchObject({ ok: false, code: 'REASON_TOO_LONG' })
    const justo = await handler('ipc:void-shift-inject')({}, { id: 'aporte-1', reason: 'a'.repeat(100) }) as { ok: boolean }
    expect(justo.ok).toBe(true)
  })

  it('no corrige con el mismo importe ni un ingreso anulado', async () => {
    await seed()
    const igual = await handler('ipc:correct-shift-inject')({}, { id: 'aporte-1', amount: 5_000, reason: 'Probando' }) as { code?: string }
    expect(igual.code).toBe('SAME_AMOUNT')
    await handler('ipc:void-shift-inject')({}, { id: 'aporte-1', reason: 'Error' })
    const anulado = await handler('ipc:correct-shift-inject')({}, { id: 'aporte-1', amount: 3_000, reason: 'Probando' }) as { code?: string }
    expect(anulado.code).toBe('ALREADY_VOIDED')
  })

  it('en un turno cerrado corrige el importe y anota la corrección', async () => {
    const db = await seed({ closed: true })
    const r = await handler('ipc:correct-closed-shift-inject')({}, {
      shiftId: 'shift-001', expenseId: 'sobre-1', amount: 100_000, reason: 'Solo pudo transferir 100 mil',
    }) as { ok: boolean; data: { id: string } }
    expect(r.ok).toBe(true)
    expect(db.select().from(expenses).where(eq(expenses.id, 'sobre-1')).get()?.voidedAt).toBeTruthy()
    expect(db.select().from(expenses).where(eq(expenses.id, r.data.id)).get()?.amount).toBe(100_000)
    const rev = db.select().from(shiftRevisions).all()
    expect(rev).toHaveLength(1)
    expect(rev[0]).toMatchObject({ kind: 'void_expense', refId: 'sobre-1', afterText: expect.stringContaining('Corregido a') })
  })
})
