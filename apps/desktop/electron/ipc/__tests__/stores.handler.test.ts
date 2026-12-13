import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts } from '../../db/schema'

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
  updateActiveStore: vi.fn(),
  setActiveSession: vi.fn(),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-key', default_store_id: STORE_ID })),
}))

vi.mock('../../licensing/catalogSync', () => ({
  syncCatalogWithFirestore: vi.fn().mockResolvedValue(undefined),
  syncAllStoreCatalogs: vi.fn().mockResolvedValue(undefined),
  startCatalogSyncListener: vi.fn(),
  stopCatalogSyncListener: vi.fn(),
  ensureCatalogSynced: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/mobileSync', () => ({
  startMobileSyncListener: vi.fn(),
  stopMobileSyncListener: vi.fn(),
}))

vi.mock('../../licensing/providerSync', () => ({
  startProviderSyncListener: vi.fn(),
  pushUnsyncedProviders: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/storeSync', () => ({
  startStoreSyncListener: vi.fn(),
  pushUnsyncedStores: vi.fn().mockResolvedValue(undefined),
  pullStoresFromFirestore: vi.fn().mockResolvedValue(undefined),
  ensureStoresSynced: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/catalogPublish', () => ({
  publishCatalog: vi.fn().mockResolvedValue(undefined),
  scheduleCatalogPublish: vi.fn(),
}))

vi.mock('../../licensing/employeeSync', () => ({
  pushUnsyncedEmployeeOps: vi.fn().mockResolvedValue(undefined),
  ensureEmployeesSynced: vi.fn().mockResolvedValue(undefined),
}))


vi.mock('../../licensing/orderSync', () => ({
  ensureOrdersSynced: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedOrders: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/customerDebtSync', () => ({
  ensureCustomerDebtsSynced: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedCustomerDebtOps: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/specialCustomerSync', () => ({
  ensureSpecialCustomersSynced: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedSpecialCustomerOps: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/merchRubroSync', () => ({
  ensureMerchRubrosSynced: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/debtBalanceLive', () => ({
  startDebtBalanceLiveSync: vi.fn(),
}))

vi.mock('../../licensing/storeHeartbeat', () => ({
  startStoreHeartbeat: vi.fn(),
}))

vi.mock('../../offlineSessionWatch', () => ({
  addOfflineUpgradeHandler: vi.fn(() => true),
}))

import { ipcMain } from 'electron'
import { startDebtBalanceLiveSync } from '../../licensing/debtBalanceLive'
import { addOfflineUpgradeHandler } from '../../offlineSessionWatch'
import { startStoreHeartbeat } from '../../licensing/storeHeartbeat'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { ensureStoresSynced } from '../../licensing/storeSync'
import { registerStoresHandlers } from '../stores.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown | Promise<unknown>

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const STORE_ID  = '00000000-0000-0000-0000-000000000010'
const STORE2_ID = '00000000-0000-0000-0000-000000000011'
const USER_ID   = '00000000-0000-0000-0000-000000000020'
const SHIFT_ID  = '00000000-0000-0000-0000-000000000030'
const ADMIN_SESSION   = { userId: USER_ID, storeId: STORE_ID, role: 'admin',   shiftId: null }
const CASHIER_SESSION = { userId: USER_ID, storeId: STORE_ID, role: 'cashier', shiftId: SHIFT_ID }

describe('stores.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const result = await createInMemoryDb()
    db = result.db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as unknown as ReturnType<typeof getActiveSession>)
    registerStoresHandlers()

    const now = new Date().toISOString()
    db.insert(stores).values({ id: STORE_ID, name: 'Local 1', address: 'Calle 1', createdAt: now }).run()
    db.insert(users).values({ id: USER_ID, storeId: STORE_ID, name: 'Admin', active: true, createdAt: now }).run()
    db.insert(shifts).values({ id: SHIFT_ID, storeId: STORE_ID, userId: USER_ID, shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop' }).run()
  })

  // --------------------------------------------------------------------------
  // SELECT_STORE
  // --------------------------------------------------------------------------
  describe('SELECT_STORE', () => {
    it('selecciona un local existente y actualiza la sesión (admin)', async () => {
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: STORE_ID }) as { ok: boolean; data: { storeId: string; role: string } }
      expect(res.ok).toBe(true)
      expect(res.data.storeId).toBe(STORE_ID)
      expect(res.data.role).toBe('admin')
      // La PC del jefe no cuenta como conexión del local.
      expect(startStoreHeartbeat).not.toHaveBeenCalled()
    })

    it('selecciona un local y hace upsert del usuario cajera', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', address: 'Calle 2', createdAt: now }).run()
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: STORE2_ID }) as { ok: boolean; data: { storeId: string; role: string; displayName?: string } }
      expect(res.ok).toBe(true)
      expect(res.data.storeId).toBe(STORE2_ID)
      expect(res.data.role).toBe('cashier')
      expect(res.data.displayName).toBe('Admin')
    })

    it('rechaza storeId inexistente', async () => {
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: '00000000-0000-0000-0000-000000000099' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NOT_FOUND')
    })

    it('rechaza un local archivado', async () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now, archivedAt: now }).run()
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: STORE2_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('STORE_ARCHIVED')
    })

    it('rechaza payload inválido (storeId vacío)', async () => {
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: '' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza si no hay sesión', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NO_SESSION')
    })

    it('sesión offline omite sync Firestore y propaga offlineSession', async () => {
      vi.mocked(getActiveSession).mockReturnValue({
        ...CASHIER_SESSION,
        offlineSession: true,
        displayName: 'Cajera',
      } as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:select-store')
      const res = await handler(null, { storeId: STORE_ID }) as { ok: boolean; data: { offlineSession?: boolean } }
      expect(res.ok).toBe(true)
      expect(res.data.offlineSession).toBe(true)
      expect(ensureStoresSynced).not.toHaveBeenCalled()
      expect(startDebtBalanceLiveSync).not.toHaveBeenCalled()
    })

    it('la cajera con internet arranca el saldo de deudas en vivo, con los fiados de su local', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const res = await getHandler('ipc:select-store')(null, { storeId: STORE_ID }) as { ok: boolean }
      expect(res.ok).toBe(true)
      expect(startDebtBalanceLiveSync).toHaveBeenCalledWith('test-key', { customerStoreId: STORE_ID })
      expect(startStoreHeartbeat).toHaveBeenCalledWith('test-key', STORE_ID)
      expect(addOfflineUpgradeHandler).not.toHaveBeenCalled()
    })

    it('la cajera que entró sin internet arranca todo cuando vuelve la conexión (12/12)', async () => {
      vi.mocked(getActiveSession).mockReturnValue({
        ...CASHIER_SESSION,
        offlineSession: true,
      } as unknown as ReturnType<typeof getActiveSession>)
      const res = await getHandler('ipc:select-store')(null, { storeId: STORE_ID }) as { ok: boolean }
      expect(res.ok).toBe(true)
      expect(startDebtBalanceLiveSync).not.toHaveBeenCalled()
      expect(addOfflineUpgradeHandler).toHaveBeenCalledTimes(1)

      const onUpgrade = vi.mocked(addOfflineUpgradeHandler).mock.calls[0]?.[0]
      onUpgrade?.()
      await vi.waitFor(() => {
        expect(startDebtBalanceLiveSync).toHaveBeenCalledWith('test-key', { customerStoreId: STORE_ID })
      })
      expect(ensureStoresSynced).toHaveBeenCalled()
    })
  })

  // --------------------------------------------------------------------------
  // CREATE_STORE
  // --------------------------------------------------------------------------
  describe('CREATE_STORE', () => {
    it('crea un nuevo local como admin', () => {
      const handler = getHandler('ipc:create-store')
      const res = handler(null, { name: 'Nuevo Local', address: 'Av. Test 123' }) as { ok: boolean; data: { id: string; name: string } }
      expect(res.ok).toBe(true)
      expect(res.data.name).toBe('Nuevo Local')
      expect(res.data.id).toBeDefined()
    })

    it('rechaza nombre duplicado entre activos', () => {
      const handler = getHandler('ipc:create-store')
      const res = handler(null, { name: 'Local 1' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza si no es admin', () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:create-store')
      const res = handler(null, { name: 'Local Cajera' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })

    it('rechaza payload inválido', () => {
      const handler = getHandler('ipc:create-store')
      const res = handler(null, { name: '' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })
  })

  // --------------------------------------------------------------------------
  // UPDATE_STORE
  // --------------------------------------------------------------------------
  describe('UPDATE_STORE', () => {
    it('actualiza nombre y dirección de un local', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, { id: STORE_ID, name: 'Local Renombrado', address: 'Nueva dirección 456' }) as { ok: boolean; data: { name: string; address: string } }
      expect(res.ok).toBe(true)
      expect(res.data.name).toBe('Local Renombrado')
      expect(res.data.address).toBe('Nueva dirección 456')
    })

    it('limpia la dirección si se pasa string vacío', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, { id: STORE_ID, address: '' }) as { ok: boolean; data: { address: string | null } }
      expect(res.ok).toBe(true)
      expect(res.data.address).toBeNull()
    })

    it('rechaza nombre duplicado de otro local activo', () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now }).run()
      const handler = getHandler('ipc:update-store')
      const res = handler(null, { id: STORE_ID, name: 'Local 2' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza si no es admin', () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:update-store')
      const res = handler(null, { id: STORE_ID, name: 'Intento cajera' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })

    it('rechaza local inexistente', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, { id: '00000000-0000-0000-0000-000000000099', name: 'X' }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('NOT_FOUND')
    })

    it('rechaza turnos de mañana y tarde que se pisan', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, {
        id: STORE_ID,
        morningStart: '08:00',
        morningEnd: '20:30',
        afternoonStart: '16:00',
        afternoonEnd: '20:30',
      }) as { ok: boolean; error: string }
      expect(res.ok).toBe(false)
      expect(res.error).toMatch(/pisan/)
    })

    it('acepta un turno corrido sin tarde', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, {
        id: STORE_ID,
        morningStart: '08:00',
        morningEnd: '20:30',
        afternoonStart: null,
        afternoonEnd: null,
      }) as { ok: boolean }
      expect(res.ok).toBe(true)
    })

    it('no borra horarios al renombrar el local', () => {
      const handler = getHandler('ipc:update-store')
      handler(null, {
        id: STORE_ID,
        morningStart: '08:00',
        morningEnd: '14:00',
        afternoonStart: '16:00',
        afternoonEnd: '20:30',
      })
      const res = handler(null, { id: STORE_ID, name: 'Local Renombrado' }) as {
        ok: boolean
        data: { name: string; morningStart: string | null }
      }
      expect(res.ok).toBe(true)
      expect(res.data.name).toBe('Local Renombrado')
      expect(res.data.morningStart).toBe('08:00')
    })

    it('guarda horarios distintos por día y rechaza un domingo a la tarde cerrado', () => {
      const handler = getHandler('ipc:update-store')
      const res = handler(null, {
        id: STORE_ID,
        hoursSchedule: [
          {
            days: [1, 2, 3, 4, 5, 6],
            morningStart: '08:00',
            morningEnd: '14:00',
            afternoonStart: '16:00',
            afternoonEnd: '20:30',
          },
          {
            days: [0],
            morningStart: '08:00',
            morningEnd: '14:00',
            afternoonStart: null,
            afternoonEnd: null,
          },
        ],
      }) as { ok: boolean; data: { hoursSchedule: { days: number[] }[] | null } }
      expect(res.ok).toBe(true)
      expect(res.data.hoursSchedule).toHaveLength(2)
    })
  })

  // --------------------------------------------------------------------------
  // DELETE_STORE
  // --------------------------------------------------------------------------
  describe('DELETE_STORE', () => {
    it('elimina un local vacío cuando hay más de uno activo', () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now }).run()
      const handler = getHandler('ipc:delete-store')
      const res = handler(null, { id: STORE2_ID }) as { ok: boolean }
      expect(res.ok).toBe(true)
    })

    it('devuelve STORE_HAS_DATA si el local tiene turnos', () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now }).run()
      const handler = getHandler('ipc:delete-store')
      // STORE_ID tiene el SHIFT_ID de beforeEach
      const res = handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('STORE_HAS_DATA')
    })

    it('rechaza eliminar el único local activo', () => {
      const handler = getHandler('ipc:delete-store')
      const res = handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza si no es admin', () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:delete-store')
      const res = handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })
  })

  // --------------------------------------------------------------------------
  // ARCHIVE_STORE / UNARCHIVE_STORE
  // --------------------------------------------------------------------------
  describe('ARCHIVE_STORE', () => {
    it('archiva un local activo cuando hay más de uno', async () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now }).run()
      const handler = getHandler('ipc:archive-store')
      const res = await handler(null, { id: STORE2_ID }) as { ok: boolean; data: { archivedAt: string } }
      expect(res.ok).toBe(true)
      expect(res.data.archivedAt).toBeTruthy()
    })

    it('rechaza archivar el único local activo', async () => {
      const handler = getHandler('ipc:archive-store')
      const res = await handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza archivar un local ya archivado', async () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now, archivedAt: now }).run()
      const handler = getHandler('ipc:archive-store')
      const res = await handler(null, { id: STORE2_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })

    it('rechaza si no es admin', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as unknown as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:archive-store')
      const res = await handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('FORBIDDEN')
    })
  })

  describe('UNARCHIVE_STORE', () => {
    it('desarchiva un local archivado', async () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: STORE2_ID, name: 'Local 2', createdAt: now, archivedAt: now }).run()
      const handler = getHandler('ipc:unarchive-store')
      const res = await handler(null, { id: STORE2_ID }) as { ok: boolean; data: { archivedAt: null } }
      expect(res.ok).toBe(true)
      expect(res.data.archivedAt).toBeNull()
    })

    it('rechaza desarchivar un local ya activo', async () => {
      const handler = getHandler('ipc:unarchive-store')
      const res = await handler(null, { id: STORE_ID }) as { ok: boolean; code: string }
      expect(res.ok).toBe(false)
      expect(res.code).toBe('CONFLICT')
    })
  })
})
