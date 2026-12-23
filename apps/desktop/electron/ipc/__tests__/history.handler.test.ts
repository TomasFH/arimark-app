import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, sales, salePayments, expenses, orders, employees, employeeVales, customers, debtEvents, providerDebtEvents, merchandiseIntakes, merchandiseIntakeLines } from '../../db/schema'
import { eq } from 'drizzle-orm'
import type { HistoryShiftDetail } from '../../../src/types/hw-api'
import { cashierHistoryWindow, type CashHandoverAudit } from '@carniceria/shared'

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

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
}))

vi.mock('../../licensing/historyFirestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../licensing/historyFirestore')>()
  return {
    ...actual,
    fetchHistoryShiftsFromFirestore: vi.fn(async () => []),
    fetchHistoryShiftDetailFromFirestore: vi.fn(async () => null),
    fetchEmployeeValesFromFirestore: vi.fn(async () => []),
  }
})

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import {
  fetchHistoryShiftsFromFirestore,
  fetchHistoryShiftDetailFromFirestore,
  fetchEmployeeValesFromFirestore,
  defaultHistoryFromDate,
} from '../../licensing/historyFirestore'
import { registerHistoryHandlers } from '../history.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown | Promise<unknown>

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const STORE_ID = 'store-001'
const USER_ID  = '00000000-0000-0000-0000-000000000001'
const SHIFT_ID = '00000000-0000-0000-0000-000000000002'
const ADMIN_SESSION   = { userId: USER_ID, storeId: STORE_ID, role: 'admin', shiftId: SHIFT_ID }
const CASHIER_SESSION = { userId: USER_ID, storeId: STORE_ID, role: 'cashier', shiftId: SHIFT_ID }

describe('history.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']
  let sqlite: Awaited<ReturnType<typeof createInMemoryDb>>['sqlite']

  beforeEach(async () => {
    vi.clearAllMocks()
    const result = await createInMemoryDb()
    db = result.db
    sqlite = result.sqlite
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as unknown as ReturnType<typeof getActiveSession>)
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    vi.mocked(fetchHistoryShiftsFromFirestore).mockResolvedValue([])
    vi.mocked(fetchHistoryShiftDetailFromFirestore).mockResolvedValue(null)
    vi.mocked(fetchEmployeeValesFromFirestore).mockResolvedValue([])
    registerHistoryHandlers()

    const now = new Date().toISOString()
    db.insert(stores).values({ id: STORE_ID, name: 'Local 1', address: 'Calle 1', createdAt: now }).run()
    db.insert(users).values({ id: USER_ID, storeId: STORE_ID, name: 'Admin', active: true, createdAt: now }).run()
    // Turno cerrado
    db.insert(shifts).values({
      id: SHIFT_ID,
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: '2026-07-01T08:00:00.000Z',
      closedAt: '2026-07-01T16:00:00.000Z',
      openingCash: 1000,
      source: 'desktop',
    }).run()
  })

  // --------------------------------------------------------------------------
  // GET_HISTORY_SHIFTS
  // --------------------------------------------------------------------------
  describe('GET_HISTORY_SHIFTS', () => {
    it('el hasta incluye las 23:59 de Argentina y deja afuera las 00:00 del día siguiente', async () => {
      const lateId = '22222222-2222-4222-8222-222222222222'
      const nextId = '33333333-3333-4333-8333-333333333333'
      db.insert(shifts).values([
        {
          id: lateId,
          storeId: STORE_ID,
          userId: USER_ID,
          shiftType: 'evening',
          startedAt: '2026-11-30T02:30:00.000Z',
          openingCash: 0,
          source: 'desktop',
        },
        {
          id: nextId,
          storeId: STORE_ID,
          userId: USER_ID,
          shiftType: 'morning',
          startedAt: '2026-11-30T03:30:00.000Z',
          openingCash: 0,
          source: 'desktop',
        },
      ]).run()
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null, { fromDate: '2026-11-29', toDate: '2026-11-29' }) as { ok: boolean; data: { id: string }[] }
      expect(res.ok).toBe(true)
      expect(res.data.map(row => row.id)).toContain(lateId)
      expect(res.data.map(row => row.id)).not.toContain(nextId)
    })

    it('retorna lista vacía si el admin no tiene turnos en ese período', async () => {
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null, { fromDate: '2030-01-01', toDate: '2030-01-31' }) as { ok: boolean; data: unknown[] }
      expect(res.ok).toBe(true)
      expect(res.data).toHaveLength(0)
    })

    it('rechaza si el rol es cajera y no manda fechas', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })

    it('la cajera ve la ventana y un pedido más viejo se rechaza', async () => {
      const window = cashierHistoryWindow()
      const recentId = '11111111-1111-4111-8111-111111111111'
      db.insert(shifts).values({
        id: recentId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'evening',
        startedAt: `${window.fromYmd}T15:00:00.000Z`,
        closedAt: `${window.fromYmd}T20:00:00.000Z`,
        openingCash: 0,
        source: 'desktop',
      }).run()
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const list = getHandler('ipc:get-history-shifts')
      const oldRange = await list(null, { fromDate: '2026-07-01', toDate: '2026-07-02' }) as { ok: boolean; code: string }
      expect(oldRange.ok).toBe(false)
      expect(oldRange.code).toBe('FORBIDDEN')
      const recent = await list(null, { fromDate: window.fromYmd, toDate: window.toYmd }) as { ok: boolean; data: { id: string }[] }
      expect(recent.ok).toBe(true)
      expect(recent.data.map(row => row.id)).toContain(recentId)
      expect(recent.data.map(row => row.id)).not.toContain(SHIFT_ID)
      const detail = getHandler('ipc:get-history-shift-detail')
      const denied = await detail(null, { shiftId: SHIFT_ID }) as { ok: boolean; code: string }
      expect(denied.code).toBe('FORBIDDEN')
      const allowed = await detail(null, { shiftId: recentId }) as { ok: boolean }
      expect(allowed.ok).toBe(true)
    })

    it('la cajera ve su propio turno abierto aunque sea más viejo que la ventana', async () => {
      const id = '22222222-2222-4222-8222-222222222222'
      db.insert(shifts).values({ id, storeId: STORE_ID, userId: USER_ID, shiftType: 'morning', startedAt: '2026-07-01T15:00:00.000Z', openingCash: 0, source: 'desktop' }).run()
      const detail = getHandler('ipc:get-history-shift-detail')
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      expect((await detail(null, { shiftId: id, localOnly: true }) as { code: string }).code).toBe('FORBIDDEN')
      vi.mocked(getActiveSession).mockReturnValue({ ...CASHIER_SESSION, shiftId: id } as unknown as ReturnType<typeof getActiveSession>)
      expect((await detail(null, { shiftId: id, localOnly: true }) as { ok: boolean }).ok).toBe(true)
    })

    it('rechaza si no hay sesión', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean }
      expect(res.ok).toBe(false)
    })

    it('retorna el turno cerrado del local', async () => {
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean; data: { id: string; shiftType: string; cashierName: string }[] }
      expect(res.ok).toBe(true)
      expect(res.data).toHaveLength(1)
      expect(res.data[0].id).toBe(SHIFT_ID)
      expect(res.data[0].shiftType).toBe('morning')
      expect(res.data[0].cashierName).toBe('Admin')
    })

    it('el listado lee la ficha sellada y no los gastos', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      db.insert(expenses).values({
        id: '33333333-0000-0000-0000-000000000021',
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        kind: 'expense',
        concept: 'Bolsas',
        amount: 9999,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.update(shifts).set({
        soldTotal: 0,
        cashTotal: 0,
        cardWalletTotal: 0,
        debtTotal: 0,
        expenseTotal: 400,
        contributionTotal: 1500,
        walletCashTotal: 0,
        moneySnapshottedAt: '2026-07-01T16:00:00.000Z',
      }).where(eq(shifts.id, SHIFT_ID)).run()

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as {
        ok: boolean
        data: Array<{ id: string; totalExpenses: number | null; cashInHand: number | null; totalsSealed: boolean; salesCount: number | null }>
      }
      expect(res.ok).toBe(true)
      const row = res.data.find(s => s.id === SHIFT_ID)
      expect(row?.totalsSealed).toBe(true)
      expect(row?.totalExpenses).toBe(400)
      expect(row?.salesCount).toBeNull()
      // opening 1000 + aporte 1500 - gasto 400, ya sellados
      expect(row?.cashInHand).toBe(2100)
    })

    it('un turno sin ficha no muestra totales aunque tenga gastos', async () => {
      db.insert(expenses).values({
        id: '33333333-0000-0000-0000-000000000023',
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        kind: 'expense',
        concept: 'Bolsas',
        amount: 400,
        createdAt: '2026-07-01T10:00:00.000Z',
        createdBy: USER_ID,
      }).run()

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as {
        ok: boolean
        data: Array<{ id: string; totalExpenses: number | null; totalRevenue: number | null; totalsSealed: boolean }>
      }
      const row = res.data.find(s => s.id === SHIFT_ID)
      expect(row?.totalsSealed).toBe(false)
      expect(row?.totalRevenue).toBeNull()
      expect(row?.totalExpenses).toBeNull()
    })

    it('una visita con deuda vieja resta la caja una sola vez en listado y detalle', async () => {
      const now = '2026-07-01T12:00:00.000Z'
      db.update(shifts).set({ openingCash: 10_040_001 }).where(eq(shifts.id, SHIFT_ID)).run()
      db.insert(expenses).values({
        id: '33333333-0000-0000-0000-000000000031',
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        kind: 'expense',
        concept: 'Visita',
        amount: 2_734_642,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(providerDebtEvents).values({
        id: '44444444-0000-0000-0000-000000000031',
        storeId: STORE_ID,
        provider: 'Guido',
        type: 'payment',
        amount: 2_634_642,
        expenseId: '33333333-0000-0000-0000-000000000031',
        shiftId: SHIFT_ID,
        createdAt: now,
        createdBy: USER_ID,
      }).run()

      const list = getHandler('ipc:get-history-shifts')
      const listed = await list(null) as {
        ok: boolean
        data: Array<{ id: string; totalExpenses: number | null; cashInHand: number | null }>
      }
      const row = listed.data.find(s => s.id === SHIFT_ID)
      expect(row?.totalExpenses).toBeNull()
      expect(row?.cashInHand).toBeNull()

      const detail = getHandler('ipc:get-history-shift-detail')
      const opened = await detail(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: { summary: { totalExpenses: number; cashInHand: number } }
      }
      expect(opened.ok).toBe(true)
      expect(opened.data.summary.totalExpenses).toBe(2_734_642)
      expect(opened.data.summary.cashInHand).toBe(7_305_359)
    })

    it('la entrega del cambio usa los montos escritos si nadie contó billetes', async () => {
      const previousId = '33333333-0000-0000-0000-000000000051'
      const currentId = '33333333-0000-0000-0000-000000000052'
      db.insert(shifts).values([
        {
          id: previousId, storeId: STORE_ID, userId: USER_ID, shiftType: 'morning',
          startedAt: '2026-07-02T08:00:00.000Z', closedAt: '2026-07-02T13:45:00.000Z',
          openingCash: 30_000, cashLeft: 50_000, source: 'desktop',
        },
        {
          id: currentId, storeId: STORE_ID, userId: USER_ID, shiftType: 'evening',
          startedAt: '2026-07-02T16:30:00.000Z', closedAt: '2026-07-02T20:47:00.000Z',
          openingCash: 50_000, cashLeft: 83_940, openingCounted: true, source: 'desktop',
          handoverFromShiftId: previousId, handoverFromCashierName: 'Admin',
          handoverFromClosedAt: '2026-07-02T13:45:00.000Z',
        },
      ]).run()

      const detail = getHandler('ipc:get-history-shift-detail')
      const opened = await detail(null, { shiftId: currentId }) as {
        ok: boolean
        data: { cashHandover: CashHandoverAudit | null }
      }
      expect(opened.ok).toBe(true)
      expect(opened.data.cashHandover?.found).toMatchObject({ total: 50_000, typed: true })
      expect(opened.data.cashHandover?.expected).toMatchObject({ total: 50_000, typed: true })
      expect(opened.data.cashHandover?.left).toMatchObject({ total: 83_940, typed: true })
      expect(opened.data.cashHandover?.amountDiff).toBe(0)
    })

    it('el detalle de un gasto de visita trae todos los renglones', async () => {
      const now = '2026-07-01T12:00:00.000Z'
      const expenseId = '33333333-0000-0000-0000-000000000041'
      const intakeId = '33333333-0000-0000-0000-000000000042'
      db.insert(expenses).values({
        id: expenseId,
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        kind: 'expense',
        concept: 'Mercadería: Asado, Vacío, Matambre…',
        amount: 1000,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(merchandiseIntakes).values({
        id: intakeId,
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        paymentKind: 'paid_now',
        expenseId,
        createdBy: USER_ID,
        createdAt: now,
      }).run()
      db.insert(merchandiseIntakeLines).values([
        { id: 'line-1', intakeId, rubroId: 'r1', rubroName: 'Asado', template: 'weight', sortOrder: 0, count: 1, netKg: 2.5, unitCost: 4000, costTotal: 10000 },
        { id: 'line-2', intakeId, rubroId: 'r2', rubroName: 'Vacío', template: 'weight', sortOrder: 1, count: 1 },
        { id: 'line-3', intakeId, rubroId: 'r3', rubroName: 'Matambre', template: 'weight', sortOrder: 2, count: 1 },
        { id: 'line-4', intakeId, rubroId: 'r4', rubroName: 'Falda', template: 'weight', sortOrder: 3, count: 1 },
      ]).run()

      const detail = getHandler('ipc:get-history-shift-detail')
      const opened = await detail(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: { expenses: Array<{ id: string; concept?: string; lineNames?: string[]; intakeId?: string; visitLines?: Array<{ name: string; unitPrice: number; subtotal: number }> }> }
      }
      expect(opened.ok).toBe(true)
      const expense = opened.data.expenses.find(row => row.id === expenseId)
      expect(expense?.concept).toBe('Mercadería: Asado, Vacío, Matambre…')
      expect(expense?.lineNames).toEqual(['Asado', 'Vacío', 'Matambre', 'Falda'])
      expect(expense?.intakeId).toBe(intakeId)
      expect(expense?.visitLines?.[0]).toMatchObject({ name: 'Asado', unitPrice: 4000, subtotal: 10000 })
    })

    it('incluye turnos abiertos (closedAt null) en la lista', async () => {
      const openId = '00000000-0000-0000-0000-0000000000bb'
      db.insert(shifts).values({
        id: openId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'evening',
        startedAt: '2026-08-16T11:00:00.000Z',
        closedAt: null,
        openingCash: 2000,
        source: 'desktop',
      }).run()

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean; data: Array<{ id: string; closedAt: string | null }> }
      expect(res.ok).toBe(true)
      const open = res.data.find(s => s.id === openId)
      expect(open).toBeDefined()
      expect(open?.closedAt).toBeNull()
    })

    it('incluye turnos source=mobile y los etiqueta', async () => {
      const mobileId = '00000000-0000-0000-0000-0000000000cc'
      db.insert(shifts).values({
        id: mobileId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'evening',
        startedAt: '2026-08-28T18:00:00.000Z',
        closedAt: '2026-08-28T22:00:00.000Z',
        openingCash: 500,
        source: 'mobile',
      }).run()

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as {
        ok: boolean
        data: Array<{ id: string; source?: 'desktop' | 'mobile' }>
      }
      expect(res.ok).toBe(true)
      const mobile = res.data.find(s => s.id === mobileId)
      expect(mobile).toBeDefined()
      expect(mobile?.source).toBe('mobile')
      expect(res.data.find(s => s.id === SHIFT_ID)?.source).toBe('desktop')
    })

    it('rechaza payload inválido', async () => {
      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null, { fromDate: 'no-es-fecha' }) as { ok: boolean }
      expect(res.ok).toBe(false)
    })

    it('fusiona turnos remotos cuando Firebase está disponible', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const remoteId = '00000000-0000-0000-0000-0000000000aa'
      vi.mocked(fetchHistoryShiftsFromFirestore).mockResolvedValue([
        {
          id: remoteId,
          shiftType: 'evening',
          startedAt: '2026-06-01T08:00:00.000Z',
          closedAt: '2026-06-01T16:00:00.000Z',
          cashierName: 'uid-remoto',
          salesCount: null,
          totalRevenue: 9000,
          totalCashSales: null,
          totalExpenses: 100,
          cashInHand: 4900,
          totalDeposits: null,
          totalsSealed: true,
        },
      ])

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean; data: { id: string }[] }
      expect(res.ok).toBe(true)
      expect(res.data.map(r => r.id)).toEqual([SHIFT_ID, remoteId])
      expect(fetchHistoryShiftsFromFirestore).toHaveBeenCalled()
    })

    it('pone el turno abierto primero aunque sea más viejo que un cerrado reciente', async () => {
      const openId = '00000000-0000-0000-0000-0000000000bb'
      db.insert(shifts).values({
        id: openId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'evening',
        startedAt: '2026-08-16T11:00:00.000Z',
        closedAt: null,
        openingCash: 2000,
        source: 'desktop',
      }).run()

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as { ok: boolean; data: Array<{ id: string; closedAt: string | null }> }
      expect(res.ok).toBe(true)
      expect(res.data[0].id).toBe(openId)
      expect(res.data[0].closedAt).toBeNull()
    })

    it('usa totales de Firestore si el turno local no tiene ventas', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(fetchHistoryShiftsFromFirestore).mockResolvedValue([
        {
          id: SHIFT_ID,
          shiftType: 'morning',
          startedAt: '2026-07-01T08:00:00.000Z',
          closedAt: '2026-07-01T16:00:00.000Z',
          cashierName: 'Admin Prueba',
          salesCount: null,
          totalRevenue: 149620,
          totalCashSales: null,
          totalExpenses: 0,
          cashInHand: 150620,
          totalDeposits: null,
          totalsSealed: true,
        },
      ])

      const handler = getHandler('ipc:get-history-shifts')
      const res = await handler(null) as {
        ok: boolean
        data: Array<{ id: string; salesCount: number | null; totalRevenue: number | null; totalsSealed: boolean }>
      }
      expect(res.ok).toBe(true)
      expect(res.data).toHaveLength(1)
      expect(res.data[0].id).toBe(SHIFT_ID)
      expect(res.data[0].totalsSealed).toBe(true)
      expect(res.data[0].totalRevenue).toBe(149620)
      expect(res.data[0].salesCount).toBeNull()
    })
  })

  // --------------------------------------------------------------------------
  // GET_HISTORY_SHIFT_DETAIL
  // --------------------------------------------------------------------------
  describe('GET_HISTORY_SHIFT_DETAIL', () => {
    it('rechaza si el rol es cajera', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })

    it('rechaza payload inválido', async () => {
      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: 'no-es-uuid' }) as { ok: boolean }
      expect(res.ok).toBe(false)
    })

    it('retorna 404 para turno inexistente', async () => {
      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: '00000000-0000-0000-0000-000000000099' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NOT_FOUND')
    })

    it('lee detalle desde Firestore si no está en SQLite', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const remoteShiftId = '00000000-0000-0000-0000-000000000099'
      const remoteDetail: HistoryShiftDetail = {
        shift: {
          id: remoteShiftId,
          shiftType: 'morning',
          startedAt: '2026-07-01T08:00:00.000Z',
          closedAt: '2026-07-01T16:00:00.000Z',
          cashierName: 'uid-remoto',
          openingCash: 500,
          closingCash: 800,
          deliveredAmount: 800,
          deliveredTo: 'Admin',
          notes: null,
        },
        sales: [],
        expenses: [],
        debts: [],
        deposits: [],
        vales: [],
        summary: {
          salesCount: 0,
          totalRevenue: 0,
          totalCashSales: 0,
          totalDebitSales: 0,
          totalWalletSales: 0,
          totalCreditSales: 0,
          totalExpenses: 0,
          totalCashInjects: 0,
          cashDeposits: 0,
          digitalDeposits: 0,
          cashInHand: 500,
          debtsCount: 0,
          totalDebts: 0,
        },
      }
      vi.mocked(fetchHistoryShiftDetailFromFirestore).mockResolvedValue(remoteDetail)

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: remoteShiftId }) as {
        ok: boolean
        data: HistoryShiftDetail
      }
      expect(res.ok).toBe(true)
      expect(res.data.shift.id).toBe(remoteShiftId)
      expect(fetchHistoryShiftDetailFromFirestore).toHaveBeenCalledWith(remoteShiftId, false)
    })

    it('completa el gasto de Oso con la visita que esta PC ya tiene, aunque el turno no esté en SQLite', async () => {
      const shiftId = 'fa85503f-9041-4849-b2d2-7d5df302dac6'
      const expenseId = 'd9e906ac-e4c7-4245-8e23-b2efd13ccea2'
      const intakeId = '891b80eb-8fea-420a-9c96-b7e8ce87c88d'
      const createdAt = '2026-11-25T12:53:24.793Z'
      db.insert(shifts).values({
        id: shiftId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'morning',
        startedAt: '2026-11-25T11:00:00.000Z',
        closedAt: '2026-11-25T17:00:00.000Z',
        openingCash: 0,
        source: 'desktop',
      }).run()
      db.insert(merchandiseIntakes).values({
        id: intakeId,
        storeId: STORE_ID,
        shiftId,
        paymentKind: 'on_account',
        providerName: 'Oso',
        expenseId,
        status: 'confirmed',
        createdBy: USER_ID,
        createdAt,
      }).run()
      db.insert(merchandiseIntakeLines).values([
        { id: 'line-morcilla', intakeId, rubroId: 'r1', rubroName: 'Morcilla', template: 'weight', sortOrder: 0, count: 1, netKg: 16.95, unitCost: 2970, costTotal: 50342 },
        { id: 'line-chorizo', intakeId, rubroId: 'r2', rubroName: 'Chorizo de cerdo', template: 'weight', sortOrder: 1, count: 1, netKg: 19.2, unitCost: 4620, costTotal: 88704 },
        { id: 'line-pechito-1', intakeId, rubroId: 'r3', rubroName: 'Pechito', template: 'weight', sortOrder: 2, count: 1, netKg: 24.95, unitCost: 5800, costTotal: 144710 },
        { id: 'line-pechito-2', intakeId, rubroId: 'r3', rubroName: 'Pechito', template: 'weight', sortOrder: 3, count: 1, netKg: 32.95, unitCost: 5800, costTotal: 191110 },
      ]).run()
      sqlite.exec('PRAGMA foreign_keys = OFF')
      sqlite.exec(`DELETE FROM shifts WHERE id = '${shiftId}'`)
      sqlite.exec('PRAGMA foreign_keys = ON')

      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(fetchHistoryShiftDetailFromFirestore).mockResolvedValue({
        shift: {
          id: shiftId,
          shiftType: 'morning',
          startedAt: '2026-11-25T11:00:00.000Z',
          closedAt: '2026-11-25T17:00:00.000Z',
          cashierName: 'Cajera',
          openingCash: 0,
          closingCash: 0,
          deliveredAmount: null,
          deliveredTo: null,
          notes: null,
        },
        sales: [],
        debts: [],
        deposits: [],
        vales: [],
        expenses: [{
          id: expenseId,
          createdAt: '2026-11-25T12:55:00.000Z',
          provider: 'Oso',
          concept: 'Mercadería: Morcilla, Chorizo de cerdo, Pechito…',
          amount: 822000,
          notes: null,
          createdBy: 'Cajera',
        }],
        summary: {
          salesCount: 0,
          totalRevenue: 0,
          totalCashSales: 0,
          totalDebitSales: 0,
          totalWalletSales: 0,
          totalCreditSales: 0,
          totalExpenses: 822000,
          totalCashInjects: 0,
          cashDeposits: 0,
          digitalDeposits: 0,
          cashInHand: 0,
          debtsCount: 0,
          totalDebts: 0,
        },
      })

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId }) as {
        ok: boolean
        data: HistoryShiftDetail
      }
      expect(res.ok).toBe(true)
      const expense = res.data.expenses.find(row => row.id === expenseId)
      expect(expense?.concept).toBe('Mercadería: Morcilla, Chorizo de cerdo, Pechito…')
      expect(expense?.visitLines?.map(line => line.name)).toEqual([
        'Morcilla', 'Chorizo de cerdo', 'Pechito', 'Pechito',
      ])
      expect(expense?.visitLines?.[0]).toMatchObject({ name: 'Morcilla', unitPrice: 2970, subtotal: 50342 })
      expect(expense?.visitLines?.[2]).toMatchObject({ name: 'Pechito', subtotal: 144710 })
      expect(expense?.visitLines?.[3]).toMatchObject({ name: 'Pechito', subtotal: 191110 })
      expect(expense?.intakeId).toBe(intakeId)
    })

    it('usa detalle de Firestore si el turno local no tiene movimientos', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const remoteDetail: HistoryShiftDetail = {
        shift: {
          id: SHIFT_ID,
          shiftType: 'morning',
          startedAt: '2026-07-01T08:00:00.000Z',
          closedAt: '2026-07-01T16:00:00.000Z',
          cashierName: 'Admin Prueba',
          openingCash: 500,
          closingCash: 800,
          deliveredAmount: 800,
          deliveredTo: 'Admin',
          notes: null,
        },
        sales: [{
          id: 'sale-remote-1',
          createdAt: '2026-07-01T10:00:00.000Z',
          total: 149620,
          status: 'confirmed',
          cashAmount: 149620,
          digitalAmount: 0,
          paymentMethods: ['cash'],
          manualEntry: false,
          isDebt: false,
          customerName: null,
          items: [],
        }],
        expenses: [],
        debts: [],
        deposits: [],
        vales: [],
        summary: {
          salesCount: 3,
          totalRevenue: 149620,
          totalCashSales: 149620,
          totalDebitSales: 0,
          totalWalletSales: 0,
          totalCreditSales: 0,
          totalExpenses: 0,
          totalCashInjects: 0,
          cashDeposits: 0,
          digitalDeposits: 0,
          cashInHand: 150120,
          debtsCount: 0,
          totalDebts: 0,
        },
      }
      vi.mocked(fetchHistoryShiftDetailFromFirestore).mockResolvedValue(remoteDetail)

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: HistoryShiftDetail
      }
      expect(res.ok).toBe(true)
      expect(res.data.summary.totalRevenue).toBe(149620)
      expect(res.data.sales).toHaveLength(1)
      expect(fetchHistoryShiftDetailFromFirestore).toHaveBeenCalledWith(SHIFT_ID, false)
    })

    it('con localOnly no lee Firestore: «Consultar turno» usa solo la base de esta PC', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID, localOnly: true }) as { ok: boolean }

      expect(res.ok).toBe(true)
      expect(fetchHistoryShiftDetailFromFirestore).not.toHaveBeenCalled()
    })

    it('con localOnly, un turno que no está en esta PC no se busca en la nube', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: '00000000-0000-4000-8000-000000000999', localOnly: true }) as { ok: boolean; code?: string }

      expect(res).toMatchObject({ ok: false, code: 'NOT_FOUND' })
      expect(fetchHistoryShiftDetailFromFirestore).not.toHaveBeenCalled()
    })

    it('completa las ventas desde Firestore si el turno local solo tiene un fiado', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const now = '2026-07-01T11:00:00.000Z'
      db.insert(customers).values({
        id: 'cust-1',
        storeId: STORE_ID,
        name: 'Juan',
        active: true,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(debtEvents).values({
        id: 'debt-1',
        customerId: 'cust-1',
        storeId: STORE_ID,
        eventType: 'created',
        amount: 1000,
        shiftId: SHIFT_ID,
        createdAt: now,
        createdBy: USER_ID,
      }).run()

      const remoteDetail: HistoryShiftDetail = {
        shift: {
          id: SHIFT_ID,
          shiftType: 'morning',
          startedAt: '2026-07-01T08:00:00.000Z',
          closedAt: null,
          cashierName: 'Admin Prueba',
          openingCash: 1000,
          closingCash: null,
          deliveredAmount: null,
          deliveredTo: null,
          notes: null,
        },
        sales: [{
          id: 'sale-remote-2',
          createdAt: '2026-07-01T12:00:00.000Z',
          total: 20000,
          status: 'confirmed',
          cashAmount: 20000,
          digitalAmount: 0,
          paymentMethods: ['cash'],
          manualEntry: false,
          isDebt: false,
          customerName: null,
          items: [{ productName: 'Asado', quantity: 1, unit: 'kg', unitPrice: 20000, subtotal: 20000 }],
        }],
        expenses: [{
          id: 'exp-remote-1',
          createdAt: '2026-07-01T13:00:00.000Z',
          concept: 'Hielo',
          amount: 4000,
          notes: null,
          createdBy: 'Admin',
          kind: 'expense',
        }],
        debts: [],
        deposits: [],
        vales: [],
        summary: {
          salesCount: 1,
          totalRevenue: 20000,
          totalCashSales: 20000,
          totalDebitSales: 0,
          totalWalletSales: 0,
          totalCreditSales: 0,
          totalExpenses: 0,
          totalCashInjects: 0,
          cashDeposits: 0,
          digitalDeposits: 0,
          cashInHand: 21000,
          debtsCount: 0,
          totalDebts: 0,
        },
      }
      vi.mocked(fetchHistoryShiftDetailFromFirestore).mockResolvedValue(remoteDetail)

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: HistoryShiftDetail
      }
      expect(res.ok).toBe(true)
      expect(res.data.sales).toHaveLength(1)
      expect(res.data.sales[0].items[0].productName).toBe('Asado')
      expect(res.data.expenses).toHaveLength(1)
      expect(res.data.expenses[0].concept).toBe('Hielo')
      expect(res.data.summary.totalExpenses).toBe(4000)
      expect(res.data.debts.length).toBeGreaterThan(0)
      expect(res.data.shift.closedAt).toBe('2026-07-01T16:00:00.000Z')
    })

    it('no pisa el detalle local si hay ventas en SQLite', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const now = '2026-07-01T10:00:00.000Z'
      const saleId = '11111111-0000-0000-0000-000000000099'
      db.insert(sales).values({
        id: saleId,
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        total: 5000,
        isDebt: false,
        status: 'confirmed',
        manualEntry: false,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(salePayments).values({
        id: '22222222-0000-0000-0000-000000000099',
        saleId,
        paymentMethod: 'cash',
        amount: 5000,
        createdAt: now,
        createdBy: USER_ID,
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: { sales: { total: number }[]; summary: { totalRevenue: number } }
      }
      expect(res.ok).toBe(true)
      expect(res.data.sales).toHaveLength(1)
      expect(res.data.sales[0].total).toBe(5000)
      expect(res.data.summary.totalRevenue).toBe(5000)
      expect(fetchHistoryShiftDetailFromFirestore).toHaveBeenCalledWith(SHIFT_ID, false)
    })

    it('retorna el detalle de un turno de otro local (cross-store)', async () => {
      const OTHER_STORE_ID = 'store-002'
      const OTHER_SHIFT_ID = '00000000-0000-0000-0000-000000000003'
      const now = new Date().toISOString()
      db.insert(stores).values({ id: OTHER_STORE_ID, name: 'Local 2', address: 'Calle 2', createdAt: now }).run()
      db.insert(shifts).values({
        id: OTHER_SHIFT_ID,
        storeId: OTHER_STORE_ID,
        userId: USER_ID,
        shiftType: 'evening',
        startedAt: '2026-07-01T14:00:00.000Z',
        closedAt: '2026-07-01T22:00:00.000Z',
        openingCash: 500,
        source: 'desktop',
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: OTHER_SHIFT_ID }) as {
        ok: boolean
        data: { shift: { id: string; shiftType: string } }
      }
      expect(res.ok).toBe(true)
      expect(res.data.shift.id).toBe(OTHER_SHIFT_ID)
      expect(res.data.shift.shiftType).toBe('evening')
    })

    it('retorna detalle completo del turno', async () => {
      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: {
          shift: { id: string; cashierName: string }
          sales: unknown[]
          expenses: unknown[]
          debts: unknown[]
          deposits: unknown[]
          summary: { salesCount: number; cashInHand: number }
        }
      }
      expect(res.ok).toBe(true)
      expect(res.data.shift.id).toBe(SHIFT_ID)
      expect(res.data.shift.cashierName).toBe('Admin')
      expect(res.data.sales).toHaveLength(0)
      expect(res.data.expenses).toHaveLength(0)
      expect(res.data.deposits).toHaveLength(0)
      expect(res.data.summary.salesCount).toBe(0)
      expect(res.data.summary.cashInHand).toBe(1000)
    })

    it('lista vales del turno en el detalle', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      db.insert(employees).values({
        id: 'emp-hist',
        name: 'Carnicero Hist',
        weeklyWage: 100000,
        active: true,
        createdAt: now,
      }).run()
      db.insert(employeeVales).values({
        id: 'vale-hist-1',
        employeeId: 'emp-hist',
        shiftId: SHIFT_ID,
        amount: 8000,
        description: 'Adelanto',
        paidAt: now,
        recordedBy: USER_ID,
        createdAt: now,
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: { vales: { employeeName: string; amount: number; cancelledAt: string | null }[] }
      }
      expect(res.ok).toBe(true)
      expect(res.data.vales).toHaveLength(1)
      expect(res.data.vales[0].employeeName).toBe('Carnicero Hist')
      expect(res.data.vales[0].amount).toBe(8000)
      expect(res.data.vales[0].cancelledAt).toBeNull()
    })

    it('la media res sin pago queda aparte y no suma al gasto', async () => {
      db.insert(merchandiseIntakes).values({
        id: 'intake-media',
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        paymentKind: 'none',
        providerName: 'Frigorífico',
        status: 'confirmed',
        createdBy: USER_ID,
        createdAt: '2026-07-01T11:00:00.000Z',
      }).run()
      db.insert(merchandiseIntakeLines).values([
        {
          id: 'line-media',
          intakeId: 'intake-media',
          rubroId: 'custom:media res',
          rubroName: 'Media res',
          template: 'pieces_weight',
          sortOrder: 0,
          count: 2,
          netKg: 130,
          unitCost: 0,
          costTotal: 0,
        },
        {
          id: 'line-delantero',
          intakeId: 'intake-media',
          rubroId: 'custom:delantero',
          rubroName: 'Delantero',
          template: 'pieces_weight',
          sortOrder: 1,
          count: 1,
          netKg: 65,
          unitCost: 0,
          costTotal: 0,
        },
      ]).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: {
          expenses: unknown[]
          summary: { totalExpenses: number }
          unpaidArrivals?: Array<{ providerName: string | null; lines: Array<{ name: string; quantityLabel: string }> }>
        }
      }
      expect(res.ok).toBe(true)
      expect(res.data.expenses).toHaveLength(0)
      expect(res.data.summary.totalExpenses).toBe(0)
      expect(res.data.unpaidArrivals).toHaveLength(1)
      expect(res.data.unpaidArrivals?.[0]?.providerName).toBe('Frigorífico')
      expect(res.data.unpaidArrivals?.[0]?.lines.map(line => line.name)).toEqual(['Media res', 'Delantero'])
      expect(res.data.unpaidArrivals?.[0]?.lines[0]?.quantityLabel).toContain('2 u')
      expect(res.data.unpaidArrivals?.[0]?.lines[1]?.quantityLabel).toContain('1 u')
    })

    it('incluye fiados del turno aunque el evento no tenga shiftId (vía saleId)', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      const saleId = '00000000-0000-0000-0000-0000000000aa'
      const custId = 'cust-hist-1'
      db.insert(customers).values({
        id: custId, storeId: STORE_ID, name: 'Fiado Hist',
        active: true, createdAt: now, createdBy: USER_ID,
      }).run()
      db.insert(sales).values({
        id: saleId, storeId: STORE_ID, shiftId: SHIFT_ID,
        total: 15000, status: 'confirmed', isDebt: true, customerId: custId,
        manualEntry: false, createdAt: now, createdBy: USER_ID,
      }).run()
      db.insert(debtEvents).values({
        id: 'debt-hist-1', customerId: custId, saleId, storeId: STORE_ID,
        eventType: 'created', amount: 15000, shiftId: null,
        createdAt: now, createdBy: USER_ID,
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: { debts: { customerName: string; amount: number }[] }
      }
      expect(res.ok).toBe(true)
      expect(res.data.debts).toHaveLength(1)
      expect(res.data.debts[0].customerName).toBe('Fiado Hist')
      expect(res.data.debts[0].amount).toBe(15000)
    })

    it('suma solo el efectivo de una seña mixta al efectivo esperado y lista el pedido', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      db.insert(orders).values({
        id: '33333333-0000-0000-0000-000000000001',
        storeId: STORE_ID,
        customerName: 'Pedido B',
        items: 'asado',
        pickupDate: '2026-07-01',
        status: 'pending',
        depositAmount: 30000,
        depositMethod: 'cash',
        depositPayments: JSON.stringify([
          { method: 'cash', amount: 20000 },
          { method: 'debit', amount: 10000 },
        ]),
        depositShiftId: SHIFT_ID,
        createdAt: now,
        createdBy: USER_ID,
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: {
          deposits: { customerName: string; depositAmount: number }[]
          summary: { cashDeposits: number; digitalDeposits: number; cashInHand: number }
        }
      }
      expect(res.ok).toBe(true)
      expect(res.data.deposits).toHaveLength(1)
      expect(res.data.deposits[0].customerName).toBe('Pedido B')
      expect(res.data.summary.cashDeposits).toBe(20000)
      expect(res.data.summary.digitalDeposits).toBe(10000)
      // apertura 1000 + seña efectivo 20000
      expect(res.data.summary.cashInHand).toBe(21000)
    })

    it('retorna el detalle de un turno todavía abierto', async () => {
      const openId = '00000000-0000-0000-0000-0000000000cc'
      db.insert(shifts).values({
        id: openId,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'morning',
        startedAt: '2026-08-16T11:00:00.000Z',
        closedAt: null,
        openingCash: 1500,
        source: 'desktop',
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: openId }) as {
        ok: boolean
        data: { shift: { id: string; closedAt: string | null } }
      }
      expect(res.ok).toBe(true)
      expect(res.data.shift.id).toBe(openId)
      expect(res.data.shift.closedAt).toBeNull()
    })

    it('incluye ventas y gastos del turno en el detalle', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      const saleId = '11111111-0000-0000-0000-000000000001'
      db.insert(sales).values({
        id: saleId,
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        total: 5000,
        isDebt: false,
        status: 'confirmed',
        manualEntry: false,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(salePayments).values({
        id: '22222222-0000-0000-0000-000000000001',
        saleId,
        paymentMethod: 'cash',
        amount: 5000,
        createdAt: now,
        createdBy: USER_ID,
      }).run()
      db.insert(expenses).values({
        id: '33333333-0000-0000-0000-000000000001',
        storeId: STORE_ID,
        shiftId: SHIFT_ID,
        concept: 'Limpieza',
        amount: 200,
        createdAt: now,
        createdBy: USER_ID,
      }).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: {
          sales: { total: number }[]
          expenses: { amount: number }[]
          summary: { totalRevenue: number; totalExpenses: number; cashInHand: number }
        }
      }
      expect(res.ok).toBe(true)
      expect(res.data.sales).toHaveLength(1)
      expect(res.data.sales[0].total).toBe(5000)
      expect(res.data.expenses).toHaveLength(1)
      expect(res.data.expenses[0].amount).toBe(200)
      expect(res.data.summary.cashInHand).toBe(5800)
      expect(res.data.summary.totalRevenue).toBe(5000)
      expect(res.data.summary.totalExpenses).toBe(200)
    })

    it('suma aportes y no los incluye en totalExpenses', async () => {
      const now = '2026-07-01T10:00:00.000Z'
      db.insert(expenses).values([
        {
          id: '33333333-0000-0000-0000-000000000011',
          storeId: STORE_ID,
          shiftId: SHIFT_ID,
          kind: 'expense',
          concept: 'Limpieza',
          amount: 500,
          createdAt: now,
          createdBy: USER_ID,
        },
        {
          id: '33333333-0000-0000-0000-000000000012',
          storeId: STORE_ID,
          shiftId: SHIFT_ID,
          kind: 'inject',
          concept: 'Aporte',
          amount: 2000,
          notes: 'Cambio',
          createdAt: now,
          createdBy: USER_ID,
        },
      ]).run()

      const handler = getHandler('ipc:get-history-shift-detail')
      const res = await handler(null, { shiftId: SHIFT_ID }) as {
        ok: boolean
        data: {
          expenses: Array<{ kind?: string; amount: number }>
          summary: { totalExpenses: number; totalCashInjects: number; cashInHand: number }
        }
      }
      expect(res.ok).toBe(true)
      expect(res.data.expenses).toHaveLength(2)
      expect(res.data.summary.totalExpenses).toBe(500)
      expect(res.data.summary.totalCashInjects).toBe(2000)
      // opening(1000) + injects(2000) - expenses(500) = 2500
      expect(res.data.summary.cashInHand).toBe(2500)
    })
  })

  describe('GET_REMOTE_EMPLOYEE_VALES', () => {
    it('la cajera recibe FORBIDDEN y no se consulta Firestore', async () => {
      vi.mocked(getActiveSession).mockReturnValue(
        CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>,
      )
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const handler = getHandler('ipc:get-remote-employee-vales')
      const res = await handler(null, { storeIdFilter: STORE_ID }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
      expect(fetchEmployeeValesFromFirestore).not.toHaveBeenCalled()
    })

    it('payload inválido → INVALID_PAYLOAD', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const handler = getHandler('ipc:get-remote-employee-vales')
      const res = await handler(null, { storeIdFilter: 123 }) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })

    it('sin Firebase → UNAVAILABLE', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      const handler = getHandler('ipc:get-remote-employee-vales')
      const res = await handler(null, {}) as { ok: boolean; code?: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('UNAVAILABLE')
    })

    it('admin con Firebase → lista de vales', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(fetchEmployeeValesFromFirestore).mockResolvedValue([
        {
          id: 'vale-1',
          employeeId: 'emp-1',
          employeeName: 'Carnicero',
          storeId: STORE_ID,
          shiftId: SHIFT_ID,
          amount: 1500,
          description: 'adelanto',
          items: [],
          paidAt: '2026-08-03T12:00:00.000Z',
          createdAt: '2026-08-03T12:00:00.000Z',
          cancelledAt: null,
        },
      ])
      const handler = getHandler('ipc:get-remote-employee-vales')
      const res = await handler(null, { storeIdFilter: STORE_ID }) as {
        ok: boolean
        data: { id: string; amount: number }[]
      }
      expect(res.ok).toBe(true)
      expect(res.data).toHaveLength(1)
      expect(res.data[0].amount).toBe(1500)
      expect(fetchEmployeeValesFromFirestore).toHaveBeenCalledWith(
        STORE_ID,
        `${defaultHistoryFromDate()}T03:00:00.000Z`,
      )
    })
  })
})
