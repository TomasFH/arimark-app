/**
 * Tests del servicio de sincronización de proveedores (providerSync).
 *
 * Cubre:
 *   - pushUnsyncedProviders: solo pushea filas con syncedAt=null, marca syncedAt tras push
 *   - pushUnsyncedDebtEvents: ídem para eventos de deuda
 *   - startProviderSyncListener: onSnapshot upsertea providers en cache local
 *
 * Firebase/Firestore se mockea completamente; no se necesita conexión real.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, providers, providerDebtEvents, providerDebtEventRemoteDeletes, shifts } from '../../db/schema'
import { eq, isNull, isNotNull } from 'drizzle-orm'

// ---------------------------------------------------------------------------
// Mocks de Firebase
// ---------------------------------------------------------------------------

const { mockSetDoc, mockGetDoc, mockUpdateDoc, mockOnSnapshot, mockCollection, mockDoc, mockRunTransaction } = vi.hoisted(() => ({
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  // Por defecto el evento no está en la nube.
  mockGetDoc: vi.fn(),
  mockRunTransaction: vi.fn(),
  mockUpdateDoc: vi.fn().mockResolvedValue(undefined),
  mockOnSnapshot: vi.fn(),
  mockCollection: vi.fn(),
  mockDoc: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: (...args: unknown[]) => { mockCollection(...args); return {} },
  doc: (...args: unknown[]) => { mockDoc(...args); return {} },
  setDoc: mockSetDoc,
  getDoc: mockGetDoc,
  updateDoc: mockUpdateDoc,
  onSnapshot: mockOnSnapshot,
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  runTransaction: mockRunTransaction,
}))

function remoteMissing() {
  return { exists: () => false, data: () => undefined }
}

function remoteDoc(data: Record<string, unknown>) {
  return { exists: () => true, data: () => data }
}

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
import { providerIdFromName } from '../../ipc/providerUtils'

// Importar las funciones a testear después de los mocks
import {
  applyRemoteProviderDebtEvent,
  pushUnsyncedProviders,
  pushUnsyncedDebtEvents,
  queueProviderDebtEventRemoteDeletes,
  startProviderSyncListener,
  stopProviderSyncListener,
} from '../providerSync'

const LICENSE = 'test-license-key'

describe('providerSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    mockGetDoc.mockResolvedValue(remoteMissing())
    mockRunTransaction.mockImplementation(async (_db: unknown, fn: (tx: { get: () => Promise<unknown>; set: () => void }) => Promise<unknown>) =>
      fn({ get: async () => remoteMissing(), set: vi.fn() }))
    stopProviderSyncListener()
    const instance = await createInMemoryDb()
    db = instance.db

    db.insert(stores).values({ id: 'store-001', name: 'Local A', createdAt: new Date().toISOString() }).run()
    db.insert(users).values({
      id: 'user-001',
      name: 'Cajera Test',
      storeId: 'store-001',
      role: 'cashier',
      active: true,
      createdAt: new Date().toISOString(),
    }).run()

    // El turno es necesario para el FK de provider_debt_events
    db.insert(shifts).values({
      id: 'shift-001',
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: new Date().toISOString(),
      openingCash: 0,
      source: 'desktop',
    }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  })

  // -------------------------------------------------------------------------
  describe('pushUnsyncedProviders', () => {
    it('pushea providers con syncedAt=null y los marca con timestamp', async () => {
      const id1 = providerIdFromName('oso')
      const id2 = providerIdFromName('conejo')
      const now = new Date().toISOString()

      db.insert(providers).values({ id: id1, name: 'Oso', nameKey: 'oso', createdAt: now, syncedAt: null }).run()
      db.insert(providers).values({ id: id2, name: 'Conejo', nameKey: 'conejo', createdAt: now, syncedAt: null }).run()

      await pushUnsyncedProviders(LICENSE)

      // setDoc llamado una vez por provider pendiente
      expect(mockSetDoc).toHaveBeenCalledTimes(2)

      // Ambos deben tener syncedAt != null tras el push
      const remaining = db.select().from(providers).where(isNull(providers.syncedAt)).all()
      expect(remaining).toHaveLength(0)

      const synced = db.select().from(providers).where(isNotNull(providers.syncedAt)).all()
      expect(synced).toHaveLength(2)
    })

    it('no pushea providers que ya tienen syncedAt', async () => {
      const id = providerIdFromName('ya sincronizado')
      db.insert(providers).values({
        id,
        name: 'Ya Sincronizado',
        nameKey: 'ya sincronizado',
        createdAt: new Date().toISOString(),
        syncedAt: new Date().toISOString(), // ya sincronizado
      }).run()

      await pushUnsyncedProviders(LICENSE)

      expect(mockSetDoc).not.toHaveBeenCalled()
    })

    it('no hace nada cuando no hay providers pendientes', async () => {
      await pushUnsyncedProviders(LICENSE)
      expect(mockSetDoc).not.toHaveBeenCalled()
    })

    it('si setDoc falla en uno, continúa con los demás', async () => {
      const id1 = providerIdFromName('falla')
      const id2 = providerIdFromName('ok')
      const now = new Date().toISOString()

      db.insert(providers).values({ id: id1, name: 'Falla', nameKey: 'falla', createdAt: now, syncedAt: null }).run()
      db.insert(providers).values({ id: id2, name: 'Ok', nameKey: 'ok', createdAt: now, syncedAt: null }).run()

      // El primero falla, el segundo tiene éxito
      mockSetDoc
        .mockRejectedValueOnce(new Error('Firestore unavailable'))
        .mockResolvedValueOnce(undefined)

      await pushUnsyncedProviders(LICENSE)

      // Solo el segundo debería estar marcado como sincronizado
      const synced = db.select().from(providers).where(isNotNull(providers.syncedAt)).all()
      expect(synced).toHaveLength(1)
      expect(synced[0]?.nameKey).toBe('ok')
    })
  })

  // -------------------------------------------------------------------------
  describe('pushUnsyncedDebtEvents', () => {
    it('pushea eventos de deuda con syncedAt=null y los marca', async () => {
      const pid = providerIdFromName('proveedor x')
      const now = new Date().toISOString()

      db.insert(providers).values({ id: pid, name: 'Proveedor X', nameKey: 'proveedor x', createdAt: now, syncedAt: now }).run()

      db.insert(providerDebtEvents).values({
        id: 'evt-001',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Proveedor X',
        type: 'debt',
        amount: 15000,
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: null,
      }).run()

      await pushUnsyncedDebtEvents(LICENSE)

      expect(mockSetDoc).toHaveBeenCalledTimes(1)

      const remaining = db.select().from(providerDebtEvents).where(isNull(providerDebtEvents.syncedAt)).all()
      expect(remaining).toHaveLength(0)
    })

    it('no pushea eventos que ya tienen syncedAt', async () => {
      const now = new Date().toISOString()
      db.insert(providerDebtEvents).values({
        id: 'evt-ya-sync',
        storeId: 'store-001',
        provider: 'Proveedor Z',
        type: 'payment',
        amount: 5000,
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: now,
      }).run()

      await pushUnsyncedDebtEvents(LICENSE)
      expect(mockSetDoc).not.toHaveBeenCalled()
    })

    function insertPendingDebt(id: string): string {
      const pid = providerIdFromName('oso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: now, syncedAt: now })
        .onConflictDoNothing().run()
      db.insert(providerDebtEvents).values({
        id, storeId: 'store-001', providerId: pid, provider: 'Oso', type: 'debt',
        amount: 2_412_206, shiftId: 'shift-001', createdAt: '2026-12-01T11:23:00.000Z',
        createdBy: 'user-001', syncedAt: null,
      }).run()
      return pid
    }

    it('subida tardía: un evento nuevo sube con su hora de llegada', async () => {
      insertPendingDebt('evt-tarde')
      await pushUnsyncedDebtEvents(LICENSE)
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'evt-tarde', createdAt: '2026-12-01T11:23:00.000Z', createdAtServer: 'SERVER_TS' }),
      )
      // Avisa al trabajo de cortes que el par tiene movimientos.
      expect(mockRunTransaction).toHaveBeenCalledTimes(1)
    })

    it('subida repetida: si el evento ya está en la nube no lo toca y lo da por subido', async () => {
      insertPendingDebt('evt-repetido')
      mockGetDoc.mockResolvedValue(remoteDoc({ id: 'evt-repetido', amount: 2_412_206, createdAtServer: { seconds: 100, nanoseconds: 0 } }))

      await pushUnsyncedDebtEvents(LICENSE)

      expect(mockSetDoc).not.toHaveBeenCalled()
      expect(mockUpdateDoc).not.toHaveBeenCalled()
      expect(mockRunTransaction).not.toHaveBeenCalled()
      const row = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.id, 'evt-repetido')).get()
      expect(row?.syncedAt).not.toBeNull()
    })

    it('a un evento viejo sin hora de llegada solo le pone la hora', async () => {
      insertPendingDebt('evt-viejo')
      mockGetDoc.mockResolvedValue(remoteDoc({ id: 'evt-viejo', amount: 2_412_206 }))

      await pushUnsyncedDebtEvents(LICENSE)

      expect(mockSetDoc).not.toHaveBeenCalled()
      expect(mockUpdateDoc).toHaveBeenCalledWith(expect.anything(), { createdAtServer: 'SERVER_TS' })
    })

    it('si no se puede leer la nube, no sube a ciegas y queda para reintentar', async () => {
      insertPendingDebt('evt-sin-red')
      mockGetDoc.mockRejectedValue(new Error('offline'))

      await pushUnsyncedDebtEvents(LICENSE)

      expect(mockSetDoc).not.toHaveBeenCalled()
      const row = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.id, 'evt-sin-red')).get()
      expect(row?.syncedAt).toBeNull()
    })
  })

  // -------------------------------------------------------------------------
  describe('borrados pendientes en la nube', () => {
    function queue(...ids: string[]) {
      db.transaction(tx => queueProviderDebtEventRemoteDeletes(
        tx as unknown as Parameters<typeof queueProviderDebtEventRemoteDeletes>[0],
        ids,
      ))
    }

    it('anota cada evento una sola vez', () => {
      queue('evt-a', 'evt-b')
      queue('evt-a')
      expect(db.select().from(providerDebtEventRemoteDeletes).all().map(row => row.eventId).sort())
        .toEqual(['evt-a', 'evt-b'])
    })

    it('la próxima subida lo marca borrado en la nube y lo saca de la lista', async () => {
      queue('evt-a')
      await pushUnsyncedDebtEvents(LICENSE)
      expect(mockUpdateDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ deleted: true }))
      expect(db.select().from(providerDebtEventRemoteDeletes).all()).toHaveLength(0)
    })

    it('si la nube no contesta queda anotado para reintentar', async () => {
      queue('evt-a')
      mockUpdateDoc.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'unavailable' }))
      await pushUnsyncedDebtEvents(LICENSE)
      expect(db.select().from(providerDebtEventRemoteDeletes).all()).toHaveLength(1)
      await pushUnsyncedDebtEvents(LICENSE)
      expect(db.select().from(providerDebtEventRemoteDeletes).all()).toHaveLength(0)
    })

    it('si el evento no estaba en la nube no insiste', async () => {
      queue('evt-a')
      mockUpdateDoc.mockRejectedValueOnce(Object.assign(new Error('not found'), { code: 'not-found' }))
      await pushUnsyncedDebtEvents(LICENSE)
      expect(db.select().from(providerDebtEventRemoteDeletes).all()).toHaveLength(0)
    })

    it('un evento borrado acá que todavía figura en la nube no vuelve a aparecer', () => {
      const pid = providerIdFromName('oso borrado')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso Borrado', nameKey: 'oso borrado', createdAt: now }).run()
      queue('evt-borrado')
      applyRemoteProviderDebtEvent({
        id: 'evt-borrado', providerId: pid, storeId: 'store-001', type: 'debt', amount: 1000, date: now,
      }, 'evt-borrado')
      expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
    })
  })

  // -------------------------------------------------------------------------
  describe('startProviderSyncListener / stopProviderSyncListener', () => {
    it('registra un listener onSnapshot', () => {
      const mockUnsub = vi.fn()
      mockOnSnapshot.mockReturnValue(mockUnsub)

      startProviderSyncListener(LICENSE)

      expect(mockOnSnapshot).toHaveBeenCalledTimes(1)
    })

    it('stopProviderSyncListener cancela el listener', () => {
      const mockUnsub = vi.fn()
      mockOnSnapshot.mockReturnValue(mockUnsub)

      startProviderSyncListener(LICENSE)
      stopProviderSyncListener()

      expect(mockUnsub).toHaveBeenCalledTimes(1)
    })

    it('el callback de onSnapshot upsertea providers en la cache local', () => {
      const callbacks: Array<(snapshot: unknown) => void> = []
      mockOnSnapshot.mockImplementation((_col: unknown, cb: (s: unknown) => void) => {
        callbacks.push(cb)
        return vi.fn()
      })

      startProviderSyncListener(LICENSE)
      const capturedCallback = callbacks[0]!

      const pid = providerIdFromName('nuevo desde firestore')
      const now = new Date().toISOString()

      // Simular un snapshot con un proveedor nuevo
      capturedCallback({
        docChanges: () => [
          {
            type: 'added',
            doc: {
              data: () => ({
                id: pid,
                name: 'Nuevo Desde Firestore',
                nameKey: 'nuevo desde firestore',
                phone: null,
                notes: null,
                archivedAt: null,
                createdAt: now,
                createdBy: null,
                updatedAt: null,
                updatedBy: null,
              }),
            },
          },
        ],
      })

      const cached = db.select().from(providers).all()
      expect(cached).toHaveLength(1)
      expect(cached[0]?.name).toBe('Nuevo Desde Firestore')
      // syncedAt se setea porque vino de Firestore — no necesita re-push
      expect(cached[0]?.syncedAt).toBeTruthy()
    })

    it('el callback de onSnapshot actualiza un proveedor existente (upsert)', () => {
      const pid = providerIdFromName('actualizable')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid,
        name: 'Actualizable',
        nameKey: 'actualizable',
        createdAt: now,
        syncedAt: null,
      }).run()

      const callbacks: Array<(snapshot: unknown) => void> = []
      mockOnSnapshot.mockImplementation((_col: unknown, cb: (s: unknown) => void) => {
        callbacks.push(cb)
        return vi.fn()
      })

      startProviderSyncListener(LICENSE)
      const capturedCallback = callbacks[0]!

      capturedCallback({
        docChanges: () => [
          {
            type: 'modified',
            doc: {
              data: () => ({
                id: pid,
                name: 'Actualizable Editado',
                nameKey: 'actualizable',
                phone: '1234-5678',
                notes: null,
                archivedAt: null,
                createdAt: now,
                createdBy: null,
                updatedAt: new Date().toISOString(),
                updatedBy: null,
              }),
            },
          },
        ],
      })

      const cached = db.select().from(providers).all()
      expect(cached).toHaveLength(1)
      expect(cached[0]?.name).toBe('Actualizable Editado')
      expect(cached[0]?.phone).toBe('1234-5678')
      expect(cached[0]?.syncedAt).toBeTruthy()
    })

    it('ignora cambios de tipo "removed"', () => {
      const callbacks: Array<(snapshot: unknown) => void> = []
      mockOnSnapshot.mockImplementation((_col: unknown, cb: (s: unknown) => void) => {
        callbacks.push(cb)
        return vi.fn()
      })

      startProviderSyncListener(LICENSE)
      const capturedCallback = callbacks[0]!

      capturedCallback({
        docChanges: () => [
          {
            type: 'removed',
            doc: { data: () => ({ id: 'x', name: 'X', nameKey: 'x', createdAt: new Date().toISOString() }) },
          },
        ],
      })

      // No debe haberse insertado nada
      const cached = db.select().from(providers).all()
      expect(cached).toHaveLength(0)
    })

    it('acepta un proveedor móvil sin nameKey ni createdAt', () => {
      const callbacks: Array<(snapshot: unknown) => void> = []
      mockOnSnapshot.mockImplementation((_col: unknown, cb: (s: unknown) => void) => {
        callbacks.push(cb)
        return vi.fn()
      })
      startProviderSyncListener(LICENSE)
      const capturedCallback = callbacks[0]!

      capturedCallback({
        docChanges: () => [
          {
            type: 'added',
            doc: {
              id: 'prov-mobile',
              data: () => ({ id: 'prov-mobile', name: 'Desde Celu' }),
            },
          },
        ],
      })

      const cached = db.select().from(providers).all()
      expect(cached).toHaveLength(1)
      expect(cached[0]?.name).toBe('Desde Celu')
      expect(cached[0]?.nameKey).toBe('desde celu')
    })

    it('upsertea eventos de deuda remotos', () => {
      const pid = providerIdFromName('oso sync')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid, name: 'Oso Sync', nameKey: 'oso sync', createdAt: now,
      }).run()

      applyRemoteProviderDebtEvent({
        id: 'evt-1',
        providerId: pid,
        storeId: 'store-001',
        type: 'payment',
        amount: 400000,
        date: now,
      }, 'evt-1')

      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.amount).toBe(400000)
      expect(events[0]?.type).toBe('payment')
      expect(events[0]?.createdAt).toBe(now)
    })

    it('la corrección de una visita viaja con la visita que corrige, en las dos direcciones', async () => {
      const pid = providerIdFromName('oso fix')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso Fix', nameKey: 'oso fix', createdAt: now, syncedAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-fix', storeId: 'store-001', providerId: pid, provider: 'Oso Fix', type: 'payment',
        amount: 50_000, shiftId: 'shift-001', createdAt: now, createdBy: 'user-001',
        notes: 'Corrección de la visita: peso', correctsIntakeId: 'visita-1', syncedAt: null,
      }).run()

      await pushUnsyncedDebtEvents(LICENSE)
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'evt-fix', correctsIntakeId: 'visita-1' }),
      )

      applyRemoteProviderDebtEvent({
        id: 'evt-remote-fix', providerId: pid, provider: 'Oso Fix', storeId: 'store-001',
        type: 'debt', amount: 10_000, correctsIntakeId: 'visita-2', createdAt: now,
      }, 'evt-remote-fix')
      applyRemoteProviderDebtEvent({
        id: 'evt-remote-plain', providerId: pid, provider: 'Oso Fix', storeId: 'store-001',
        type: 'debt', amount: 10_000, createdAt: now,
      }, 'evt-remote-plain')
      applyRemoteProviderDebtEvent({
        id: 'evt-remote-old', providerId: pid, provider: 'Oso Fix', storeId: 'store-001',
        type: 'payment', amount: 5_000, correctsIntakeId: 'visita-2', correctsOldDebt: true, createdAt: now,
      }, 'evt-remote-old')
      const rows = db.select().from(providerDebtEvents).all()
      expect(rows.find(row => row.id === 'evt-remote-fix')?.correctsIntakeId).toBe('visita-2')
      expect(rows.find(row => row.id === 'evt-remote-plain')?.correctsIntakeId).toBeNull()
      expect(rows.find(row => row.id === 'evt-remote-old')?.correctsOldDebt).toBe(true)

      // Un documento sin esos campos (celu) no borra la marca que ya se sabía.
      applyRemoteProviderDebtEvent({
        id: 'evt-remote-fix', providerId: pid, provider: 'Oso Fix', storeId: 'store-001',
        type: 'debt', amount: 10_000, createdAt: now,
      }, 'evt-remote-fix')
      expect(db.select().from(providerDebtEvents).all().find(row => row.id === 'evt-remote-fix')?.correctsIntakeId)
        .toBe('visita-2')
    })

    it('guarda el expenseId del pago aunque el gasto no esté en esta PC', () => {
      const pid = providerIdFromName('oso remoto')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid, name: 'Oso Remoto', nameKey: 'oso remoto', createdAt: now,
      }).run()

      applyRemoteProviderDebtEvent({
        id: 'evt-oso',
        providerId: pid,
        provider: 'Oso Remoto',
        storeId: 'store-001',
        type: 'payment',
        amount: 25_000,
        expenseId: 'gasto-que-no-esta',
        createdAt: now,
      }, 'evt-oso')

      expect(db.select().from(providerDebtEvents).all()[0]?.expenseId).toBe('gasto-que-no-esta')

      db.update(providerDebtEvents).set({ expenseId: null }).where(eq(providerDebtEvents.id, 'evt-oso')).run()
      applyRemoteProviderDebtEvent({
        id: 'evt-oso',
        providerId: pid,
        provider: 'Oso Remoto',
        storeId: 'store-001',
        type: 'payment',
        amount: 25_000,
        expenseId: 'gasto-que-no-esta',
        createdAt: now,
      }, 'evt-oso')

      expect(db.select().from(providerDebtEvents).all()[0]?.expenseId).toBe('gasto-que-no-esta')
    })

    it('borra el evento local cuando Firestore lo marca deleted', () => {
      const pid = providerIdFromName('oso deleted')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso Deleted', nameKey: 'oso deleted', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-gone',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Oso Deleted',
        type: 'debt',
        amount: 1000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      applyRemoteProviderDebtEvent({
        id: 'evt-gone',
        providerId: pid,
        storeId: 'store-001',
        type: 'debt',
        amount: 1000,
        deleted: true,
      }, 'evt-gone')

      expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
    })
  })
})
