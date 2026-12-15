/**
 * Tests del servicio de sincronización de cebo (ceboSync).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, ceboEntries } from '../../db/schema'
import { isNull, isNotNull } from 'drizzle-orm'

const { mockSetDoc, mockUpdateDoc, mockDoc, mockGetDocs } = vi.hoisted(() => ({
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockUpdateDoc: vi.fn().mockResolvedValue(undefined),
  mockDoc: vi.fn(),
  mockGetDocs: vi.fn().mockResolvedValue({ docs: [] }),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: (...args: unknown[]) => { mockDoc(...args); return { path: args.join('/') } },
  setDoc: mockSetDoc,
  updateDoc: mockUpdateDoc,
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: mockGetDocs,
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
import { pushUnsyncedCebo, pullCeboForStoreWeek, markCeboDeletedInFirestore } from '../ceboSync'

const TENANT = 'test-tenant'

describe('ceboSync', () => {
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

  describe('pushUnsyncedCebo', () => {
    it('pushea cebo con syncedAt=null e incluye kilos', async () => {
      const now = new Date().toISOString()
      db.insert(ceboEntries).values({
        id: 'cebo-pending',
        storeId: 'store-001',
        shiftId: 'shift-001',
        quantityKg: 12.5,
        bonesKg: 4.2,
        notes: 'Balde',
        createdBy: 'user-001',
        createdAt: now,
        syncedAt: null,
      }).run()
      db.insert(ceboEntries).values({
        id: 'cebo-synced',
        storeId: 'store-001',
        shiftId: 'shift-001',
        quantityKg: 1,
        notes: null,
        createdBy: 'user-001',
        createdAt: now,
        syncedAt: now,
      }).run()

      await pushUnsyncedCebo(TENANT)

      expect(mockSetDoc).toHaveBeenCalledTimes(1)
      expect(mockDoc).toHaveBeenCalledWith(
        expect.anything(),
        'licenses',
        TENANT,
        'ceboEntries',
        'cebo-pending',
      )
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          id: 'cebo-pending',
          quantityKg: 12.5,
          bonesKg: 4.2,
          notes: 'Balde',
          shiftId: 'shift-001',
          createdByName: 'Cajera Test',
          deleted: false,
        }),
        { merge: true },
      )

      const remaining = db.select().from(ceboEntries).where(isNull(ceboEntries.syncedAt)).all()
      expect(remaining).toHaveLength(0)
      const synced = db.select().from(ceboEntries).where(isNotNull(ceboEntries.syncedAt)).all()
      expect(synced).toHaveLength(2)
    })

    it('no pushea si Firebase no está disponible', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      db.insert(ceboEntries).values({
        id: 'cebo-1',
        storeId: 'store-001',
        shiftId: 'shift-001',
        quantityKg: 2,
        createdBy: 'user-001',
        createdAt: new Date().toISOString(),
        syncedAt: null,
      }).run()

      await pushUnsyncedCebo(TENANT)
      expect(mockSetDoc).not.toHaveBeenCalled()
    })
  })

  describe('pullCeboForStoreWeek', () => {
    const START = '2026-12-14T03:00:00.000Z'
    const END = '2026-12-21T03:00:00.000Z'

    function remote(id: string, data: Record<string, unknown>) {
      return {
        id,
        data: () => ({
          id,
          storeId: 'store-001',
          shiftId: 'shift-001',
          createdBy: 'user-001',
          createdAt: '2026-12-15T12:00:00.000Z',
          ...data,
        }),
      }
    }

    it('baja sebo con huesos, solo huesos y los viejos sin huesos', async () => {
      mockGetDocs.mockResolvedValueOnce({
        docs: [
          remote('con-huesos', { quantityKg: 10, bonesKg: 3.5 }),
          remote('solo-huesos', { quantityKg: 0, bonesKg: 8 }),
          remote('viejo', { quantityKg: 6 }),
          remote('vacio', { quantityKg: 0, bonesKg: 0 }),
          remote('borrado', { quantityKg: 2, deleted: true }),
        ],
      })

      const count = await pullCeboForStoreWeek(TENANT, 'store-001', START, END)

      expect(count).toBe(3)
      const byId = new Map(db.select().from(ceboEntries).all().map(row => [row.id, row]))
      expect(byId.get('con-huesos')).toMatchObject({ quantityKg: 10, bonesKg: 3.5 })
      expect(byId.get('solo-huesos')).toMatchObject({ quantityKg: 0, bonesKg: 8 })
      expect(byId.get('viejo')).toMatchObject({ quantityKg: 6, bonesKg: 0 })
      expect(byId.has('vacio')).toBe(false)
      expect(byId.has('borrado')).toBe(false)
    })

    it('una cajera que esta PC no conoce queda con su nombre', async () => {
      mockGetDocs.mockResolvedValueOnce({
        docs: [remote('de-otra-pc', { quantityKg: 3, createdBy: 'user-otra', createdByName: 'Marta' })],
      })

      await pullCeboForStoreWeek(TENANT, 'store-001', START, END)

      const marta = db.select().from(users).all().find(user => user.id === 'user-otra')
      expect(marta?.name).toBe('Marta')
    })

    it('no pisa una entrega local que todavía no subió', async () => {
      db.insert(ceboEntries).values({
        id: 'pendiente',
        storeId: 'store-001',
        shiftId: 'shift-001',
        quantityKg: 1,
        bonesKg: 2,
        createdBy: 'user-001',
        createdAt: '2026-12-15T12:00:00.000Z',
        syncedAt: null,
      }).run()
      mockGetDocs.mockResolvedValueOnce({ docs: [remote('pendiente', { quantityKg: 9, bonesKg: 9 })] })

      await pullCeboForStoreWeek(TENANT, 'store-001', START, END)

      expect(db.select().from(ceboEntries).all()[0]).toMatchObject({ quantityKg: 1, bonesKg: 2 })
    })
  })

  describe('markCeboDeletedInFirestore', () => {
    it('marca deleted:true en cada id', async () => {
      await markCeboDeletedInFirestore(TENANT, ['cebo-a', 'cebo-b'])
      expect(mockUpdateDoc).toHaveBeenCalledTimes(2)
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ deleted: true, deletedAt: expect.any(String) }),
      )
    })

    it('no-op con lista vacía', async () => {
      await markCeboDeletedInFirestore(TENANT, [])
      expect(mockUpdateDoc).not.toHaveBeenCalled()
    })
  })
})
