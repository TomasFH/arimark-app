/**
 * Anular un pago de sueldo: quién puede, qué pasa con la plata del turno y
 * que la semana quede pendiente para volver a pagar.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { and, eq, isNull, sum } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { employees, expenses, salaryPayments, shiftRevisions, shifts, stores, users } from '../../db/schema'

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
vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
  getFirebaseApp: vi.fn(),
}))
vi.mock('../../licensing/saleSync', () => ({
  pushUnsyncedSales: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/customerDebtSync', () => ({
  pushUnsyncedCustomerDebtOps: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/shiftRevisionSync', () => ({
  pushUnsyncedShiftRevisions: vi.fn().mockResolvedValue(undefined),
  pullShiftRevisions: vi.fn().mockResolvedValue(0),
}))
vi.mock('../../licensing/employeeSync', () => ({
  pushUnsyncedSalaryPayments: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/salaryFirestore', () => ({
  fetchSalaryPaymentsByWeekStart: vi.fn().mockResolvedValue([]),
  fetchValesInPaidAtRange: vi.fn().mockResolvedValue([]),
  firestorePaidAtBounds: (weekStart: string, weekEnd: string) => ({
    from: `${weekStart}T00:00:00.000Z`,
    to: `${weekEnd}T23:59:59.999Z`,
  }),
  voidRemoteSalaryPayment: vi.fn().mockResolvedValue(undefined),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { voidRemoteSalaryPayment } from '../../licensing/salaryFirestore'
import { weekStartMondayLocalYmd } from '../../../src/lib/datetime'
import { registerSalaryHandlers } from '../salary.handler'
import { registerSalaryVoidHandlers } from '../salaryVoid.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown
type Result = { ok: boolean; data?: { moneyBack: boolean }; code?: string; error?: string }

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const OPEN_SHIFT = 'shift-open'
const EMP_ID = 'emp-001'
const WEEK = weekStartMondayLocalYmd()

const CASHIER = { userId: 'cashier-1', storeId: 'store-001', role: 'cashier' as const, shiftId: OPEN_SHIFT, displayName: 'Jaz' }
const BOSS = { userId: 'boss-1', storeId: 'store-001', role: 'admin' as const, shiftId: OPEN_SHIFT, displayName: 'Jefe' }

function asSession(s: typeof CASHIER | typeof BOSS): void {
  vi.mocked(getActiveSession).mockReturnValue(s as ReturnType<typeof getActiveSession>)
}

describe('salaryVoid.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  async function voidPayment(payload: unknown): Promise<Result> {
    return await (getHandler('ipc:void-salary-payment')(null, payload) as Promise<Result>)
  }

  function pay(): string {
    const res = getHandler('ipc:pay-weekly-salary')(null, {
      employeeId: EMP_ID,
      weekStart: WEEK,
      amount: 100000,
      valesDeducted: 25000,
    }) as { ok: boolean; data: { id: string }; error?: string }
    expect(res.ok, res.error).toBe(true)
    return res.data.id
  }

  function cashOut(shiftId: string): number {
    const [row] = db.select({ total: sum(expenses.amount) }).from(expenses)
      .where(and(eq(expenses.shiftId, shiftId), isNull(expenses.voidedAt))).all()
    return Number(row?.total ?? 0)
  }

  function closeShift(id: string): void {
    db.update(shifts).set({ closedAt: new Date().toISOString() }).where(eq(shifts.id, id)).run()
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    db = (await createInMemoryDb()).db
    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-001', name: 'Local A', createdAt: now }).run()
    for (const u of [CASHIER, BOSS]) {
      db.insert(users).values({
        id: u.userId, name: u.displayName, storeId: 'store-001', role: 'cashier', active: true, createdAt: now,
      }).run()
    }
    db.insert(employees).values({ id: EMP_ID, name: 'Mauri', weeklyWage: 100000, active: true, createdAt: now }).run()
    db.insert(shifts).values({
      id: OPEN_SHIFT, storeId: 'store-001', userId: CASHIER.userId, shiftType: 'morning',
      startedAt: now, openingCash: 200000, source: 'desktop',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    asSession(CASHIER)
    registerSalaryHandlers()
    registerSalaryVoidHandlers()
  })

  it('la cajera anula en su turno abierto: la plata vuelve y la semana se puede pagar de nuevo', async () => {
    const id = pay()
    expect(cashOut(OPEN_SHIFT)).toBe(75000)

    const res = await voidPayment({ id, reason: 'me equivoqué de empleado' })
    expect(res).toEqual({ ok: true, data: { moneyBack: true } })
    expect(cashOut(OPEN_SHIFT)).toBe(0)

    const row = db.select().from(salaryPayments).where(eq(salaryPayments.id, id)).get()
    expect(row?.voidedAt).not.toBeNull()
    expect(row?.voidedBy).toBe(CASHIER.userId)
    expect(row?.voidedByName).toBe('Jaz')
    expect(row?.voidReason).toBe('me equivoqué de empleado')
    expect(row?.syncedAt).toBeNull()

    pay()
    expect(cashOut(OPEN_SHIFT)).toBe(75000)
    expect(db.select().from(salaryPayments).all()).toHaveLength(2)
  })

  it('pide motivo', async () => {
    const id = pay()
    const res = await voidPayment({ id, reason: ' ' })
    expect(res.code).toBe('REASON_REQUIRED')
    expect(cashOut(OPEN_SHIFT)).toBe(75000)
  })

  it('no anula dos veces', async () => {
    const id = pay()
    await voidPayment({ id, reason: 'prueba' })
    const res = await voidPayment({ id, reason: 'prueba' })
    expect(res.code).toBe('ALREADY_VOIDED')
  })

  it('la cajera no anula un pago de un turno cerrado', async () => {
    const id = pay()
    closeShift(OPEN_SHIFT)
    const res = await voidPayment({ id, reason: 'prueba' })
    expect(res.code).toBe('FORBIDDEN')
    expect(db.select().from(salaryPayments).where(eq(salaryPayments.id, id)).get()?.voidedAt).toBeNull()
  })

  it('un jefe anula en un turno cerrado: queda como corrección de ese turno', async () => {
    const id = pay()
    closeShift(OPEN_SHIFT)
    asSession({ ...BOSS, shiftId: null } as unknown as typeof BOSS)

    const res = await voidPayment({ id, reason: 'pago de prueba' })
    expect(res).toEqual({ ok: true, data: { moneyBack: true } })
    expect(cashOut(OPEN_SHIFT)).toBe(0)
    const [revision] = db.select().from(shiftRevisions).where(eq(shiftRevisions.shiftId, OPEN_SHIFT)).all()
    expect(revision?.kind).toBe('void_expense')
    expect(revision?.reason).toBe('pago de prueba')
    expect(revision?.createdByName).toBe('Jefe')
  })

  it('con el turno abierto en otra caja, se anula desde ahí', async () => {
    const id = pay()
    asSession({ ...BOSS, shiftId: 'otro-turno' })
    const res = await voidPayment({ id, reason: 'prueba' })
    expect(res.code).toBe('SHIFT_OPEN_ELSEWHERE')
  })

  it('un pago de otra PC: el jefe anula solo el registro en la nube', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    asSession(BOSS)
    const res = await voidPayment({ id: 'pago-remoto', reason: 'pago de prueba' })
    expect(res).toEqual({ ok: true, data: { moneyBack: false } })
    expect(voidRemoteSalaryPayment).toHaveBeenCalledWith('pago-remoto', expect.objectContaining({
      voidedBy: BOSS.userId,
      voidedByName: 'Jefe',
      voidReason: 'pago de prueba',
    }))
  })

  it('un pago de otra PC: la cajera no puede', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const res = await voidPayment({ id: 'pago-remoto', reason: 'pago de prueba' })
    expect(res.code).toBe('FORBIDDEN')
    expect(voidRemoteSalaryPayment).not.toHaveBeenCalled()
  })

  it('sin internet, el pago de otra PC no se anula y lo dice', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    vi.mocked(voidRemoteSalaryPayment).mockRejectedValueOnce(new Error('offline'))
    asSession(BOSS)
    const res = await voidPayment({ id: 'pago-remoto', reason: 'pago de prueba' })
    expect(res.code).toBe('OFFLINE')
  })
})
