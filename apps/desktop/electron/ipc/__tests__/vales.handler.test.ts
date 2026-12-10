import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, employees, employeeVales, shifts, expenses } from '../../db/schema'
import { eq, sum } from 'drizzle-orm'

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

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-tenant' })),
}))

vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/employeeSync', () => ({
  pushUnsyncedVales: vi.fn().mockResolvedValue(undefined),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerValesHandlers } from '../vales.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SHIFT_ID = 'shift-001'
const EMP_ID = 'emp-001'

const SESSION_WITH_SHIFT = {
  userId: 'user-001',
  storeId: 'store-001',
  role: 'cashier' as const,
  shiftId: SHIFT_ID,
}

const SESSION_NO_SHIFT = {
  userId: 'user-001',
  storeId: 'store-001',
  role: 'cashier' as const,
  shiftId: null,
}

describe('vales.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db

    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-001', name: 'Local A', createdAt: now }).run()
    db.insert(users).values({
      id: 'user-001',
      name: 'Cajera',
      storeId: 'store-001',
      role: 'cashier',
      active: true,
      createdAt: now,
    }).run()
    db.insert(employees).values({
      id: EMP_ID,
      name: 'Carnicero Vale',
      weeklyWage: 100000,
      active: true,
      createdAt: now,
    }).run()
    db.insert(shifts).values({
      id: SHIFT_ID,
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: now,
      openingCash: 50000,
      source: 'desktop',
    }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION_WITH_SHIFT as ReturnType<typeof getActiveSession>)

    registerValesHandlers()
  })

  describe('REGISTER_VALE', () => {
    it('registra vale y crea gasto que reduce el efectivo del turno', () => {
      const res = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 15000,
        description: 'Adelanto',
      }) as { ok: boolean; data: { id: string; amount: number } }

      expect(res.ok).toBe(true)
      expect(res.data.amount).toBe(15000)

      const [exp] = db
        .select({ total: sum(expenses.amount) })
        .from(expenses)
        .where(eq(expenses.shiftId, SHIFT_ID))
        .all()
      expect(Number(exp?.total ?? 0)).toBe(15000)

      const expenseRow = db.select().from(expenses).where(eq(expenses.shiftId, SHIFT_ID)).all()[0]
      expect(expenseRow?.concept).toContain('Carnicero Vale')
    })

    it('vale en productos no crea gasto ni baja caja', () => {
      const res = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 50000,
        description: '2 kg asado',
        items: [{
          productId: 'prod-1',
          productName: 'Asado',
          unit: 'kg',
          quantity: 2,
          unitPrice: 25000,
          subtotal: 50000,
        }],
      }) as { ok: boolean }

      expect(res.ok).toBe(true)

      const expenseRows = db.select().from(expenses).where(eq(expenses.shiftId, SHIFT_ID)).all()
      expect(expenseRows).toHaveLength(0)
    })

    it('rechaza sin turno abierto', () => {
      vi.mocked(getActiveSession).mockReturnValue(SESSION_NO_SHIFT as ReturnType<typeof getActiveSession>)
      const res = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 1000,
      }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NO_SHIFT')
    })

    it('rechaza monto inválido', () => {
      const res = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 0,
      }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza empleado inexistente', () => {
      const res = getHandler('ipc:register-vale')(null, {
        employeeId: 'no-existe',
        amount: 1000,
      }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NOT_FOUND')
    })
  })

  describe('LIST_VALES', () => {
    it('lista vales del empleado en el rango', () => {
      getHandler('ipc:register-vale')(null, { employeeId: EMP_ID, amount: 5000 })
      getHandler('ipc:register-vale')(null, { employeeId: EMP_ID, amount: 3000 })

      // Fecha de calendario en AR (el handler usa límites UTC-3).
      const today = new Date().toLocaleDateString('en-CA', {
        timeZone: 'America/Argentina/Buenos_Aires',
      })
      const res = getHandler('ipc:list-vales')(null, {
        employeeId: EMP_ID,
        weekStart: today,
        weekEnd: today,
      }) as { ok: boolean; data: { amount: number }[] }

      expect(res.ok).toBe(true)
      expect(res.data).toHaveLength(2)
      expect(res.data.reduce((a, v) => a + v.amount, 0)).toBe(8000)
    })
  })

  describe('GET_WEEKLY_VALE_SUMMARY', () => {
    it('calcula totalVales, weeklyWage y netToPay', () => {
      getHandler('ipc:register-vale')(null, { employeeId: EMP_ID, amount: 20000 })
      getHandler('ipc:register-vale')(null, { employeeId: EMP_ID, amount: 10000 })

      // Lunes de la semana actual en calendario AR.
      const todayYmd = new Date().toLocaleDateString('en-CA', {
        timeZone: 'America/Argentina/Buenos_Aires',
      })
      const anchor = new Date(`${todayYmd}T12:00:00.000Z`)
      const day = anchor.getUTCDay() // 0=dom
      const mondayOffset = day === 0 ? -6 : 1 - day
      anchor.setUTCDate(anchor.getUTCDate() + mondayOffset)
      const weekStart = anchor.toISOString().slice(0, 10)

      const res = getHandler('ipc:get-weekly-vale-summary')(null, {
        employeeId: EMP_ID,
        weekStart,
      }) as {
        ok: boolean
        data: { totalVales: number; weeklyWage: number; netToPay: number }
      }

      expect(res.ok).toBe(true)
      expect(res.data.totalVales).toBe(30000)
      expect(res.data.weeklyWage).toBe(100000)
      expect(res.data.netToPay).toBe(70000)
    })
  })

  describe('CANCEL_VALE', () => {
    it('anula vale en efectivo con contra-asiento y no borra el gasto original', () => {
      const created = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 15000,
        description: 'Adelanto',
      }) as { ok: boolean; data: { id: string } }
      expect(created.ok).toBe(true)

      const before = db.select().from(expenses).where(eq(expenses.shiftId, SHIFT_ID)).all()
      expect(before).toHaveLength(1)
      expect(Number(before[0].amount)).toBe(15000)

      const res = getHandler('ipc:cancel-vale')(null, { id: created.data.id }) as {
        ok: boolean
        data: { cancelledAt: string | null }
      }
      expect(res.ok).toBe(true)
      expect(res.data.cancelledAt).toBeTruthy()

      const after = db.select().from(expenses).where(eq(expenses.shiftId, SHIFT_ID)).all()
      expect(after).toHaveLength(2)
      expect(after.some(e => Number(e.amount) === 15000)).toBe(true)
      expect(after.some(e => Number(e.amount) === -15000)).toBe(true)

      const [exp] = db
        .select({ total: sum(expenses.amount) })
        .from(expenses)
        .where(eq(expenses.shiftId, SHIFT_ID))
        .all()
      expect(Number(exp?.total ?? 0)).toBe(0)
    })

    it('anula vale de productos sin crear gasto', () => {
      const created = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 50000,
        items: [{
          productId: 'prod-1',
          productName: 'Asado',
          unit: 'kg',
          quantity: 2,
          unitPrice: 25000,
          subtotal: 50000,
        }],
      }) as { ok: boolean; data: { id: string } }

      const res = getHandler('ipc:cancel-vale')(null, { id: created.data.id }) as { ok: boolean }
      expect(res.ok).toBe(true)
      expect(db.select().from(expenses).where(eq(expenses.shiftId, SHIFT_ID)).all()).toHaveLength(0)
    })

    it('excluye vales anulados del resumen semanal', () => {
      const created = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 20000,
      }) as { ok: boolean; data: { id: string } }
      getHandler('ipc:cancel-vale')(null, { id: created.data.id })

      const todayYmd = new Date().toLocaleDateString('en-CA', {
        timeZone: 'America/Argentina/Buenos_Aires',
      })
      const anchor = new Date(`${todayYmd}T12:00:00.000Z`)
      const day = anchor.getUTCDay()
      const mondayOffset = day === 0 ? -6 : 1 - day
      anchor.setUTCDate(anchor.getUTCDate() + mondayOffset)
      const weekStart = anchor.toISOString().slice(0, 10)

      const res = getHandler('ipc:get-weekly-vale-summary')(null, {
        employeeId: EMP_ID,
        weekStart,
      }) as { ok: boolean; data: { totalVales: number; netToPay: number } }

      expect(res.ok).toBe(true)
      expect(res.data.totalVales).toBe(0)
      expect(res.data.netToPay).toBe(100000)
    })

    it('rechaza un segundo anular', () => {
      const created = getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: 1000,
      }) as { ok: boolean; data: { id: string } }
      getHandler('ipc:cancel-vale')(null, { id: created.data.id })
      const res = getHandler('ipc:cancel-vale')(null, { id: created.data.id }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza payload malformado', () => {
      const res = getHandler('ipc:cancel-vale')(null, {}) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })
  })

  describe('descuento de empleado en vales de mercadería', () => {
    const items = [
      { productId: 'prod-asado', productName: 'Asado', unit: 'kg' as const, quantity: 2, unitPrice: 20000, subtotal: 40000 },
      { productId: 'prod-vacio', productName: 'Vacío', unit: 'kg' as const, quantity: 1, unitPrice: 25000, subtotal: 25000 },
    ]

    function setRule(minAmount: number, percentAbove: number, percentBelow: number): void {
      db.update(stores).set({
        butcherValeMinAmount: minAmount,
        butcherValePercentAbove: percentAbove,
        butcherValePercentBelow: percentBelow,
      }).run()
    }

    function register(payloadItems = items) {
      return getHandler('ipc:register-vale')(null, {
        employeeId: EMP_ID,
        amount: payloadItems.reduce((s, i) => s + i.subtotal, 0),
        items: payloadItems,
      }) as { ok: boolean; data: { amount: number; discountPercent: number | null; discountAmount: number | null } }
    }

    function savedVale() {
      return db.select().from(employeeVales).all()[0]!
    }

    it('si llega al monto aplica el % de arriba y el sueldo descuenta lo rebajado', () => {
      setRule(60000, 10, 5)
      const res = register()
      expect(res.ok).toBe(true)
      expect(res.data.amount).toBe(58500)
      expect(res.data.discountPercent).toBe(10)
      expect(res.data.discountAmount).toBe(6500)
      expect(savedVale().amount).toBe(58500)
      expect(savedVale().discountPercent).toBe(10)
      expect(savedVale().discountAmount).toBe(6500)
    })

    it('si no llega al monto aplica el % de abajo', () => {
      setRule(60000, 10, 5)
      const res = register([items[1]!])
      expect(res.data.amount).toBe(23750)
      expect(res.data.discountPercent).toBe(5)
    })

    it('sin números cargados no hay descuento', () => {
      const res = register()
      expect(res.data.amount).toBe(65000)
      expect(res.data.discountPercent).toBeNull()
      expect(savedVale().discountAmount).toBeNull()
    })

    it('el vale de una cajera también lleva el descuento', () => {
      setRule(0, 10, 10)
      db.update(employees).set({ kind: 'cashier' }).run()
      const res = register()
      expect(res.data.amount).toBe(58500)
      expect(res.data.discountPercent).toBe(10)
    })

    it('un adelanto en efectivo no lleva descuento', () => {
      setRule(0, 10, 10)
      const res = getHandler('ipc:register-vale')(null, { employeeId: EMP_ID, amount: 30000 }) as {
        ok: boolean
        data: { amount: number; discountPercent: number | null }
      }
      expect(res.data.amount).toBe(30000)
      expect(res.data.discountPercent).toBeNull()
    })
  })
})
