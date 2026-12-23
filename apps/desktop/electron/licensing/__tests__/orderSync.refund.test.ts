import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { orders, shifts, stores, users } from '../../db/schema'

const { setDoc, getDocs } = vi.hoisted(() => ({ setDoc: vi.fn(), getDocs: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})), collection: vi.fn(), doc: vi.fn(), query: vi.fn(), where: vi.fn(),
  getDoc: vi.fn(), onSnapshot: vi.fn(), setDoc, getDocs,
}))
vi.mock('../firebase', () => ({ getFirebaseApp: vi.fn(() => ({})), isFirebaseAvailable: vi.fn(() => true) }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../notifyRenderer', () => ({ notifyRenderer: vi.fn() }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

import { getDb } from '../../db/client'
import { todayLocalYmd } from '../../../src/lib/datetime'
import { pullOrdersFromFirestore, pushUnsyncedOrders } from '../orderSync'

describe('orderSync — seña devuelta', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']
  const now = '2026-12-23T12:00:00.000Z'
  const read = () => db.select().from(orders).where(eq(orders.id, 'p1')).get()

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    db.insert(stores).values({ id: 's', name: 'Local', createdAt: now }).run()
    db.insert(users).values({ id: 'u', name: 'Ana', storeId: 's', active: true, createdAt: now }).run()
    db.insert(shifts).values({ id: 't', storeId: 's', userId: 'u', shiftType: 'morning', startedAt: now, openingCash: 0 }).run()
    db.insert(orders).values({
      id: 'p1', storeId: 's', customerName: 'Marta', items: 'Asado', pickupDate: todayLocalYmd(), status: 'cancelled',
      depositAmount: 5000, depositMethod: 'cash', depositShiftId: 't', createdAt: now, createdBy: 'u', updatedAt: now,
    }).run()
  })

  function refund() {
    db.update(orders).set({
      depositShiftId: null, depositRefundedShiftId: 't', depositRefundedAt: now, depositRefundedByName: 'Ana',
      updatedAt: '2026-12-23T12:00:05.000Z', syncedAt: null,
    }).where(eq(orders.id, 'p1')).run()
  }

  it('si se devuelve mientras sube la cancelación, queda pendiente y sube después', async () => {
    setDoc.mockImplementationOnce(async () => { refund() })
    await pushUnsyncedOrders('x')
    expect(read()?.syncedAt).toBeNull()
    setDoc.mockResolvedValue(undefined)
    await pushUnsyncedOrders('x')
    expect(setDoc.mock.calls[1]![1]).toMatchObject({ depositShiftId: null, depositRefundedShiftId: 't', depositRefundedByName: 'Ana' })
    expect(read()?.syncedAt).not.toBeNull()
  })

  it('una copia vieja de la nube no revive la seña; una devuelta en otra PC sí llega', async () => {
    const remote = { id: 'p1', storeId: 's', customerName: 'Marta', items: 'Asado', pickupDate: todayLocalYmd(), status: 'pending', depositAmount: 5000, depositMethod: 'cash', depositShiftId: 't', createdAt: now, createdBy: 'u' }
    refund()
    getDocs.mockResolvedValue({ size: 1, docs: [{ id: 'p1', data: () => remote }] })
    await pullOrdersFromFirestore('x')
    expect(read()).toMatchObject({ depositShiftId: null, depositRefundedShiftId: 't', status: 'cancelled' })

    getDocs.mockResolvedValue({ size: 1, docs: [{ id: 'p1', data: () => ({ ...remote, status: 'cancelled', depositShiftId: null, depositRefundedShiftId: 't', depositRefundedAt: now, depositRefundedByName: 'Jaz' }) }] })
    await pullOrdersFromFirestore('x')
    expect(read()?.depositRefundedByName).toBe('Jaz')
  })
})
