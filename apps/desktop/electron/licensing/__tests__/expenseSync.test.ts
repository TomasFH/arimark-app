/**
 * Tests del servicio de sincronización de gastos (expenseSync).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, expenses, providers } from '../../db/schema'
import { isNull, isNotNull } from 'drizzle-orm'
import { providerIdFromName } from '../../ipc/providerUtils'

const { mockSetDoc, mockUpdateDoc, mockDoc } = vi.hoisted(() => ({
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockUpdateDoc: vi.fn().mockResolvedValue(undefined),
  mockDoc: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: (...args: unknown[]) => { mockDoc(...args); return { path: args.join('/') } },
  setDoc: mockSetDoc,
  updateDoc: mockUpdateDoc,
}))

vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(() => ({})),
  isFirebaseAvailable: vi.fn(() => true),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

import { getDb } from '../../db/client'
import { isFirebaseAvailable } from '../firebase'
import { pushUnsyncedExpenses } from '../expenseSync'

const TENANT = 'test-tenant'

describe('expenseSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const instance = await createInMemoryDb()
    db = instance.db

    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-001', name: 'Local A', createdAt: now }).run()
    db.insert(users).values({
      id: 'user-001',
      name: 'Cajera Test',
      storeId: 'store-001',
      role: 'cashier',
      active: true,
      createdAt: now,
    }).run()
    db.insert(shifts).values({
      id: 'shift-001',
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: now,
      openingCash: 0,
      source: 'desktop',
    }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  })

  describe('pushUnsyncedExpenses', () => {
    it('pushea gastos con syncedAt=null e incluye providerName', async () => {
      const now = new Date().toISOString()
      const pid = providerIdFromName('oso')
      db.insert(providers).values({
        id: pid,
        name: 'Oso',
        nameKey: 'oso',
        createdAt: now,
        syncedAt: now,
      }).run()
      db.insert(expenses).values({
        id: 'exp-pending',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: null,
        providerId: pid,
        amount: 5000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: null,
      }).run()
      db.insert(expenses).values({
        id: 'exp-synced',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Luz',
        amount: 1000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: now,
      }).run()

      await pushUnsyncedExpenses(TENANT)

      expect(mockSetDoc).toHaveBeenCalledTimes(1)
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          id: 'exp-pending',
          providerId: pid,
          providerName: 'Oso',
          amount: 5000,
          deleted: false,
          kind: 'expense',
        }),
        { merge: true },
      )

      const remaining = db.select().from(expenses).where(isNull(expenses.syncedAt)).all()
      expect(remaining).toHaveLength(0)
      const synced = db.select().from(expenses).where(isNotNull(expenses.syncedAt)).all()
      expect(synced).toHaveLength(2)
    })

    it('pushea injectReason wallet_cash en aportes', async () => {
      const now = new Date().toISOString()
      db.insert(expenses).values({
        id: 'exp-inject',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Efectivo por digital',
        amount: 3500,
        kind: 'inject',
        injectReason: 'wallet_cash',
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: null,
      }).run()

      await pushUnsyncedExpenses(TENANT)

      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          id: 'exp-inject',
          kind: 'inject',
          injectReason: 'wallet_cash',
          concept: 'Efectivo por digital',
        }),
        { merge: true },
      )
    })

    it('el Efectivo por digital con recargo sube el % y los pesos; sin recargo no agrega nada', async () => {
      const now = new Date().toISOString()
      db.insert(expenses).values([
        {
          id: 'sobre-recargo', storeId: 'store-001', shiftId: 'shift-001', concept: 'Sobre aparte',
          amount: 100000, kind: 'inject', injectReason: 'sobre_aparte', surchargePercent: 5, surchargeAmount: 5000,
          createdAt: now, createdBy: 'user-001', syncedAt: null,
        },
        {
          id: 'sobre-viejo', storeId: 'store-001', shiftId: 'shift-001', concept: 'Sobre aparte',
          amount: 50000, kind: 'inject', injectReason: 'sobre_aparte',
          createdAt: now, createdBy: 'user-001', syncedAt: null,
        },
      ]).run()

      await pushUnsyncedExpenses(TENANT)

      const payloads = mockSetDoc.mock.calls.map(call => call[1] as Record<string, unknown>)
      expect(payloads.find(p => p.id === 'sobre-recargo')).toMatchObject({ amount: 100000, surchargePercent: 5, surchargeAmount: 5000 })
      expect(payloads.find(p => p.id === 'sobre-viejo')).not.toHaveProperty('surchargeAmount')
    })

    it('no pushea si Firebase no está disponible', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      db.insert(expenses).values({
        id: 'exp-1',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Agua',
        amount: 100,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
        syncedAt: null,
      }).run()

      await pushUnsyncedExpenses(TENANT)
      expect(mockSetDoc).not.toHaveBeenCalled()
    })
  })

  it('un gasto anulado viaja con quién y con deleted (el celu no lo suma); un ingreso anulado, sin deleted', async () => {
    const now = new Date().toISOString()
    const base = { storeId: 'store-001', shiftId: 'shift-001', amount: 100, createdAt: now, createdBy: 'user-001', voidedAt: now, voidedByName: 'Ana', syncedAt: null }
    db.insert(expenses).values([
      { ...base, id: 'gasto', concept: 'Hielo' },
      { ...base, id: 'aporte', concept: 'Aporte', kind: 'inject', injectReason: 'aporte' },
    ]).run()
    await pushUnsyncedExpenses(TENANT)
    const payloads = mockSetDoc.mock.calls.map(call => call[1] as Record<string, unknown>)
    expect(payloads.find(x => x.id === 'gasto')).toMatchObject({ deleted: true, voidedAt: now, voidedByName: 'Ana' })
    expect(payloads.find(x => x.id === 'aporte')).toMatchObject({ deleted: false, voidedAt: now })
  })
})
