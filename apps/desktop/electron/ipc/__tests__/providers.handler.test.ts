import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, providers, providerDebtEvents, shifts, expenses, merchandiseIntakes, merchandiseIntakeLines, debtBalanceSnapshots } from '../../db/schema'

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
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-license', default_store_id: 'store-001' })),
}))

vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedProviders: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
  queueProviderDebtEventRemoteDeletes: vi.fn(),
  restoreProviderLedgerInFirestore: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/debtBalanceLive', () => ({
  getLiveProviderStoreBalances: vi.fn(() => []),
  getLiveDebtState: vi.fn(() => null),
  isDebtBalanceLiveOffline: vi.fn(() => false),
  isDebtBalanceLiveRunning: vi.fn(() => false),
}))

// GET_PROVIDERS_WITH_DEBT usa Firebase o fallback local; en tests usa fallback local.
vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
  getFirebaseApp: vi.fn(),
}))

vi.mock('../../licensing/providerCheckpointRead', () => ({
  readProviderAccountSlice: vi.fn(),
  readProviderCheckpointBalance: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  updateDoc: vi.fn(),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { readProviderAccountSlice, readProviderCheckpointBalance } from '../../licensing/providerCheckpointRead'
import { getLiveDebtState, isDebtBalanceLiveOffline, getLiveProviderStoreBalances, isDebtBalanceLiveRunning } from '../../licensing/debtBalanceLive'
import { registerProvidersHandlers } from '../providers.handler'
import { providerIdFromName } from '../providerUtils'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const ADMIN_SESSION = { userId: 'admin-001', storeId: 'store-001', role: 'admin' as const, shiftId: null }
const CASHIER_SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: null }

describe('providers.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db

    db.insert(stores).values({ id: 'store-001', name: 'Local A', createdAt: new Date().toISOString() }).run()
    db.insert(stores).values({ id: 'store-002', name: 'Local B', createdAt: new Date().toISOString() }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera Test', storeId: 'store-001', role: 'cashier', active: true, createdAt: new Date().toISOString() }).run()
    db.insert(users).values({ id: 'admin-001', name: 'Admin', storeId: 'store-001', role: 'cashier', active: true, createdAt: new Date().toISOString() }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)

    registerProvidersHandlers()
  })

  // -------------------------------------------------------------------------
  describe('LIST_PROVIDERS (ipc:list-providers)', () => {
    it('retorna lista vacía cuando no hay proveedores', () => {
      const handler = getHandler('ipc:list-providers')
      const result = handler(null, {}) as { ok: boolean; data: unknown[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(0)
    })

    it('lista los proveedores activos', () => {
      const id = providerIdFromName('oso')
      db.insert(providers).values({ id, name: 'Oso', nameKey: 'oso', createdAt: new Date().toISOString() }).run()

      const handler = getHandler('ipc:list-providers')
      const result = handler(null, {}) as { ok: boolean; data: Array<{ id: string; name: string }> }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(1)
      expect(result.data[0].name).toBe('Oso')
    })

    it('excluye archivados por defecto', () => {
      const id = providerIdFromName('archivado')
      db.insert(providers).values({
        id,
        name: 'Archivado',
        nameKey: 'archivado',
        createdAt: new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:list-providers')
      const result = handler(null, {}) as { ok: boolean; data: unknown[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(0)
    })

    it('incluye archivados cuando se pide', () => {
      const id = providerIdFromName('archivado')
      db.insert(providers).values({
        id,
        name: 'Archivado',
        nameKey: 'archivado',
        createdAt: new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:list-providers')
      const result = handler(null, { includeArchived: true }) as { ok: boolean; data: unknown[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(1)
    })

    it('rechaza si no hay sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:list-providers')
      const result = handler(null, {}) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })
  })

  describe('SET_PROVIDER_INTAKE_KIND (ipc:set-provider-intake-kind)', () => {
    it('cajera persiste el tipo en un proveedor nuevo', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:set-provider-intake-kind')
      const result = await (handler(null, {
        provider: 'Oso Maple',
        intakeKind: 'catalog',
      }) as Promise<{ ok: boolean; data: { id: string; intakeKind: string | null } }>)
      expect(result.ok).toBe(true)
      expect(result.data.intakeKind).toBe('catalog')
      const row = db.select().from(providers).all()[0]
      expect(row?.intakeKind).toBe('catalog')
    })

    it('cajera persiste insumos (sin mercadería de venta)', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:set-provider-intake-kind')
      const result = await (handler(null, {
        provider: 'Maxilimp',
        intakeKind: 'insumos',
        supplyConcept: 'Lavandina',
      }) as Promise<{ ok: boolean; data: { id: string; intakeKind: string | null; supplyConcept?: string | null } }>)
      expect(result.ok).toBe(true)
      expect(result.data.intakeKind).toBe('insumos')
      expect(result.data.supplyConcept).toBe('Lavandina')
    })

    it('rechaza payload sin tipo', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:set-provider-intake-kind')
      const result = await (handler(null, { provider: 'Oso' }) as Promise<{ ok: boolean; code?: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })
  })

  // -------------------------------------------------------------------------
  describe('CREATE_PROVIDER (ipc:create-provider)', () => {
    it('crea un proveedor nuevo con id determinístico', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:create-provider')
      const result = await (handler(null, { name: 'Proveedor Nuevo' }) as Promise<{ ok: boolean; data: { id: string; name: string } }>)
      expect(result.ok).toBe(true)
      expect(result.data.id).toBe(providerIdFromName('Proveedor Nuevo'))
      expect(result.data.name).toBe('Proveedor Nuevo')

      const row = db.select().from(providers).all()[0]
      expect(row.nameKey).toBe('proveedor nuevo')
    })

    it('dedup: crear el mismo proveedor dos veces retorna el existente sin duplicar', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:create-provider')
      await (handler(null, { name: 'Oso' }) as Promise<unknown>)
      await (handler(null, { name: 'oso' }) as Promise<unknown>)

      const all = db.select().from(providers).all()
      expect(all).toHaveLength(1)
    })

    it('reactiva un proveedor archivado al crear el mismo nombre', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const id = providerIdFromName('oso')
      db.insert(providers).values({
        id,
        name: 'Oso',
        nameKey: 'oso',
        createdAt: new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:create-provider')
      const result = await (handler(null, { name: 'Oso' }) as Promise<{ ok: boolean; data: { archivedAt?: string } }>)
      expect(result.ok).toBe(true)
      expect(result.data.archivedAt).toBeFalsy()
      expect(db.select().from(providers).all()[0]?.archivedAt).toBeNull()
    })

    it('dedup case-insensitive: "OSO" y "oso" son el mismo proveedor', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:create-provider')
      const r1 = await (handler(null, { name: 'OSO' }) as Promise<{ ok: boolean; data: { id: string } }>)
      const r2 = await (handler(null, { name: 'oso' }) as Promise<{ ok: boolean; data: { id: string } }>)
      expect(r1.data.id).toBe(r2.data.id)
    })

    it('rechaza payload inválido — nombre vacío', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:create-provider')
      const result = await (handler(null, { name: '' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })
  })

  // -------------------------------------------------------------------------
  describe('UPDATE_PROVIDER (ipc:update-provider)', () => {
    it('actualiza el nombre de pantalla (no la identidad nameKey/id)', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const id = providerIdFromName('oso')
      db.insert(providers).values({ id, name: 'Oso', nameKey: 'oso', createdAt: new Date().toISOString() }).run()

      const handler = getHandler('ipc:update-provider')
      const result = await (handler(null, { id, name: 'Oso Grande' }) as Promise<{ ok: boolean; data: { name: string } }>)
      expect(result.ok).toBe(true)
      expect(result.data.name).toBe('Oso Grande')

      const row = db.select().from(providers).all()[0]
      expect(row.id).toBe(id) // id no cambia
      expect(row.nameKey).toBe('oso') // nameKey tampoco
      expect(row.name).toBe('Oso Grande')
    })

    it('retorna NOT_FOUND si el id no existe', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:update-provider')
      const result = await (handler(null, { id: 'no-existe', name: 'X' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NOT_FOUND')
    })
  })

  // -------------------------------------------------------------------------
  describe('ARCHIVE_PROVIDER (ipc:archive-provider)', () => {
    it('archiva un proveedor existente', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const id = providerIdFromName('a archivar')
      db.insert(providers).values({ id, name: 'A Archivar', nameKey: 'a archivar', createdAt: new Date().toISOString() }).run()

      const handler = getHandler('ipc:archive-provider')
      const result = await (handler(null, { id }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)

      const row = db.select().from(providers).all()[0]
      expect(row.archivedAt).toBeTruthy()
    })

    it('retorna NOT_FOUND si el id no existe', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:archive-provider')
      const result = await (handler(null, { id: 'no-existe' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NOT_FOUND')
    })
  })

  it('la cajera no edita ni oculta proveedores: el proveedor queda igual', async () => {
    const id = providerIdFromName('oso')
    db.insert(providers).values({ id, name: 'Oso', nameKey: 'oso', createdAt: new Date().toISOString() }).run()
    expect(await getHandler('ipc:update-provider')(null, { id, name: 'Otro' })).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(await getHandler('ipc:archive-provider')(null, { id })).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(db.select().from(providers).all()[0]).toMatchObject({ name: 'Oso', archivedAt: null })
  })

  describe('UNARCHIVE_PROVIDER (ipc:unarchive-provider)', () => {
    it('restaura un proveedor archivado', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const id = providerIdFromName('a restaurar')
      db.insert(providers).values({
        id,
        name: 'A Restaurar',
        nameKey: 'a restaurar',
        createdAt: new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:unarchive-provider')
      const result = await (handler(null, { id }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)
      expect(db.select().from(providers).all()[0]?.archivedAt).toBeNull()
    })
  })

  describe('DELETE_PROVIDER (ipc:delete-provider)', () => {
    it('oculta el proveedor y conserva el historial de deuda', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const id = providerIdFromName('oso borrar')
      const now = new Date().toISOString()
      db.insert(providers).values({ id, name: 'Oso Borrar', nameKey: 'oso borrar', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-del-1',
        storeId: 'store-001',
        providerId: id,
        provider: 'Oso Borrar',
        type: 'debt',
        amount: 500000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:delete-provider')
      const result = await (handler(null, { id }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)

      const row = db.select().from(providers).all()[0]
      expect(row?.archivedAt).toBeTruthy()
      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.amount).toBe(500000)
    })

    it('cajera recibe FORBIDDEN', async () => {
      const handler = getHandler('ipc:delete-provider')
      const result = await (handler(null, { id: 'x' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
    })
  })

  // -------------------------------------------------------------------------
  describe('GET_PROVIDERS_WITH_DEBT (ipc:get-providers-with-debt)', () => {
    it('la cajera consulta la lista, pero no los eliminados', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:get-providers-with-debt')
      const result = await (handler(null) as Promise<{ ok: boolean; data: unknown[] }>)
      expect(result.ok).toBe(true)
      expect(result.data).toBeInstanceOf(Array)

      const archived = await (handler(null, { includeArchived: true }) as Promise<{ ok: boolean; code: string }>)
      expect(archived.ok).toBe(false)
      expect(archived.code).toBe('FORBIDDEN')
    })

    it('admin recibe lista (vacía si no hay eventos)', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:get-providers-with-debt')
      const result = await (handler(null) as Promise<{ ok: boolean; data: unknown[] }>)
      expect(result.ok).toBe(true)
      expect(result.data).toBeInstanceOf(Array)
    })

    it('incluye teléfono y notas del proveedor', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('frigorifico')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid,
        name: 'Frigorifico',
        nameKey: 'frigorifico',
        phone: '1145678901',
        notes: 'martes y viernes',
        createdAt: now,
      }).run()

      const handler = getHandler('ipc:get-providers-with-debt')
      const result = await (handler(null) as Promise<{
        ok: boolean
        data: Array<{ name: string; phone?: string; notes?: string }>
      }>)
      expect(result.ok).toBe(true)
      const row = result.data.find(p => p.name === 'Frigorifico')
      expect(row?.phone).toBe('1145678901')
      expect(row?.notes).toBe('martes y viernes')
    })

    it('el total es la suma de locales; un saldo a favor no se oculta como sin deuda', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('oso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-debt-sm',
        storeId: 'store-002',
        providerId: pid,
        provider: 'Oso',
        type: 'debt',
        amount: 500000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-pay-cam',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Oso',
        type: 'payment',
        amount: 475000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-providers-with-debt')
      const result = await (handler(null) as Promise<{
        ok: boolean
        data: Array<{ total: number; perStore: Array<{ storeId: string; balance: number }> }>
      }>)
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(1)
      expect(result.data[0].total).toBe(25000)
      const cam = result.data[0].perStore.find(s => s.storeId === 'store-001')
      const sm = result.data[0].perStore.find(s => s.storeId === 'store-002')
      expect(cam?.balance).toBe(-475000)
      expect(sm?.balance).toBe(500000)
    })

    it('excluye archivados salvo que se pida includeArchived', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('archivado debt')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid,
        name: 'Archivado Debt',
        nameKey: 'archivado debt',
        createdAt: now,
        archivedAt: now,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-arch',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Archivado Debt',
        type: 'debt',
        amount: 1000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-providers-with-debt')
      const hidden = await (handler(null) as Promise<{ ok: boolean; data: Array<{ id: string }> }>)
      expect(hidden.data.find(p => p.id === pid)).toBeUndefined()

      const shown = await (handler(null, { includeArchived: true }) as Promise<{
        ok: boolean
        data: Array<{ id: string; archivedAt?: string; total: number }>
      }>)
      const row = shown.data.find(p => p.id === pid)
      expect(row).toBeTruthy()
      expect(row?.archivedAt).toBeTruthy()
      expect(row?.total).toBe(1000)
    })
  })

  // -------------------------------------------------------------------------
  describe('GET_PROVIDER_DEBT_HISTORY (ipc:get-provider-debt-history)', () => {
    const SHIFT_ID = 'shift-001'
    const PROVIDER_ID = providerIdFromName('proveedor test')

    function insertTestData() {
      const now = new Date().toISOString()
      db.insert(shifts).values({
        id: SHIFT_ID,
        storeId: 'store-001',
        userId: 'user-001',
        shiftType: 'morning',
        startedAt: now,
        openingCash: 0,
      }).run()
      db.insert(providers).values({
        id: PROVIDER_ID,
        name: 'Proveedor Test',
        nameKey: 'proveedor test',
        createdAt: now,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-001',
        storeId: 'store-001',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Test',
        type: 'debt',
        amount: 5000,
        shiftId: SHIFT_ID,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-002',
        storeId: 'store-002',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Test',
        type: 'payment',
        amount: 2000,
        shiftId: SHIFT_ID,
        createdAt: new Date(Date.now() - 1000).toISOString(),
        createdBy: 'admin-001',
      }).run()
    }

    it('payload inválido retorna INVALID_PAYLOAD', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: '' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('la cajera ve el historial y el saldo, de los dos locales', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      insertTestData()

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: { events: Array<{ type: string; amount: number; storeId: string }> }
      }>)

      expect(result.ok).toBe(true)
      expect(result.data.events).toHaveLength(2)
      const balance = result.data.events.reduce(
        (sum, event) => sum + (event.type === 'debt' ? event.amount : -event.amount),
        0,
      )
      expect(balance).toBe(3000)
      expect(result.data.events.map(event => event.storeId).sort()).toEqual(['store-001', 'store-002'])
    })

    it('admin recibe historial con eventos del proveedor ordenados por fecha desc', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertTestData()

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: {
          openings: unknown[]
          events: Array<{
            id: string
            type: string
            amount: number
            storeName: string
            createdByName: string
            intakeId?: string | null
          }>
        }
      }>)

      expect(result.ok).toBe(true)
      expect(result.data.events).toHaveLength(2)
      expect(result.data.openings).toEqual([])
      // Primer elemento es el más reciente (evt-001 se insertó con Date.now())
      expect(result.data.events[0].id).toBe('evt-001')
      expect(result.data.events[0].type).toBe('debt')
      expect(result.data.events[0].amount).toBe(5000)
      expect(result.data.events[0].storeName).toBe('Local A')
      expect(result.data.events[0].createdByName).toBe('Cajera Test')

      expect(result.data.events[1].id).toBe('evt-002')
      expect(result.data.events[1].type).toBe('payment')
      expect(result.data.events[1].amount).toBe(2000)
      expect(result.data.events[1].storeName).toBe('Local B')
      expect(result.data.events[1].createdByName).toBe('Admin')
    })

    it('un movimiento con visita apunta al ingreso y un ajuste no', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertTestData()
      const now = new Date().toISOString()
      db.insert(expenses).values({
        id: 'exp-visita',
        storeId: 'store-001',
        shiftId: SHIFT_ID,
        amount: 5000,
        concept: 'Mercadería',
        createdBy: 'user-001',
        createdAt: now,
      }).run()
      db.update(providerDebtEvents).set({ expenseId: 'exp-visita' }).where(eq(providerDebtEvents.id, 'evt-001')).run()
      db.insert(merchandiseIntakes).values({
        id: 'visita-1',
        storeId: 'store-001',
        shiftId: SHIFT_ID,
        paymentKind: 'on_account',
        paidAmount: 0,
        debtAmount: 5000,
        providerId: PROVIDER_ID,
        providerName: 'Proveedor Test',
        expenseId: 'exp-visita',
        status: 'confirmed',
        createdBy: 'user-001',
        createdAt: now,
      }).run()

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: { events: Array<{ id: string; role?: string; intakeId?: string | null }> }
      }>)
      const cargo = result.data.events.find(event => event.role === 'cargo')
      const payment = result.data.events.find(event => event.id === 'evt-002')
      expect(result.data.events.some(event => event.id === 'evt-001')).toBe(false)
      expect(cargo).toMatchObject({ amount: 5000, intakeId: 'visita-1' })
      expect(result.data.events.some(event => event.role === 'abono' && event.id.startsWith('visit-paid'))).toBe(false)
      expect(payment?.intakeId ?? null).toBeNull()
    })

    it('el corte de Oso en Camarones llega como lista de openings', async () => {
      const camarones = 'a497ca07-3777-4855-be66-b6e47950886b'
      const oso = '6f736f'
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(readProviderAccountSlice).mockImplementation(async (_providerId, storeId) => {
        if (storeId === camarones) {
          return {
            openingBalance: 255978,
            hasCheckpoint: true,
            checkpointAt: null,
            events: [{
              id: 'f2da4f63-78dc-4ac2-96d7-9b5630fda6c3',
              type: 'payment' as const,
              amount: 255978,
              createdAt: '2026-11-25T19:19:45.844Z',
              createdBy: 'admin-001',
              expenseId: null,
              notes: 'Ajuste de admin (Admin Prueba): dejó el saldo en $ 0',
              correctsIntakeId: null,
              correctsOldDebt: false,
            }],
          }
        }
        return { openingBalance: 0, hasCheckpoint: false, checkpointAt: null, events: [] }
      })
      db.insert(stores).values({
        id: camarones,
        name: 'Camarones',
        createdAt: new Date().toISOString(),
      }).run()
      db.insert(providers).values({
        id: oso,
        name: 'Oso',
        nameKey: 'oso',
        createdAt: new Date().toISOString(),
      }).run()
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)

      try {
        const handler = getHandler('ipc:get-provider-debt-history')
        const result = await (handler(null, { providerId: oso }) as Promise<{
          ok: boolean
          data: {
            openings: Array<{ storeId: string; storeName: string; balance: number; hasCheckpoint: boolean }>
            events: Array<{ id: string; amount: number }>
          }
        }>)
        expect(result.ok).toBe(true)
        const seen: number[] = []
        for (const opening of result.data.openings) seen.push(opening.balance)
        expect(seen).toEqual([255978])
        expect(result.data.openings[0]).toMatchObject({
          storeId: camarones,
          storeName: 'Camarones',
          hasCheckpoint: true,
        })
        expect(result.data.events.map(event => event.id)).toEqual(['f2da4f63-78dc-4ac2-96d7-9b5630fda6c3'])
      } finally {
        vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      }
    })

    it('no hay sesión retorna NO_SESSION', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })

    function insertVisit(input: {
      id: string
      paid: number
      debt: number
      expenseId: string | null
      at: string
      concept: string
    }) {
      db.insert(merchandiseIntakes).values({
        id: input.id,
        storeId: 'store-001',
        shiftId: SHIFT_ID,
        paymentKind: input.paid > 0 ? 'paid_now' : 'on_account',
        paidAmount: input.paid,
        debtAmount: input.debt,
        providerId: PROVIDER_ID,
        providerName: 'Proveedor Test',
        expenseId: input.expenseId,
        status: 'confirmed',
        createdBy: 'user-001',
        createdAt: input.at,
      }).run()
      db.insert(merchandiseIntakeLines).values({
        id: `${input.id}-line`,
        intakeId: input.id,
        rubroId: 'rubro',
        rubroName: input.concept,
        template: 'weight',
        sortOrder: 0,
        count: 1,
        unitCost: 1,
        costTotal: input.paid + input.debt,
      }).run()
    }

    it('una visita pagada entera es cargo y abono, y el saldo queda igual', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const at = '2026-11-27T13:00:00.000Z'
      db.insert(shifts).values({
        id: SHIFT_ID, storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: at, openingCash: 0,
      }).run()
      db.insert(providers).values({
        id: PROVIDER_ID, name: 'Proveedor Test', nameKey: 'proveedor test', createdAt: at,
      }).run()
      insertVisit({ id: 'visita-pan', paid: 60_000, debt: 0, expenseId: 'exp-pan', at, concept: 'Pan rallado' })

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: { events: Array<{ id: string; role?: string; type: string; amount: number; concept?: string | null; intakeId?: string | null }> }
      }>)
      const cargo = result.data.events.find(event => event.role === 'cargo')
      const abono = result.data.events.find(event => event.id === 'visit-paid:visita-pan')
      expect(cargo).toMatchObject({ amount: 60_000, concept: 'Pan rallado', intakeId: 'visita-pan' })
      expect(abono).toMatchObject({ role: 'abono', amount: 60_000 })
      const balance = result.data.events.reduce(
        (sum, event) => sum + (event.type === 'debt' ? event.amount : -event.amount),
        0,
      )
      expect(balance).toBe(0)
    })

    it('una visita a cuenta es un cargo, sin abono', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const at = '2026-11-27T13:00:00.000Z'
      db.insert(shifts).values({
        id: SHIFT_ID, storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: at, openingCash: 0,
      }).run()
      db.insert(providers).values({
        id: PROVIDER_ID, name: 'Proveedor Test', nameKey: 'proveedor test', createdAt: at,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'deuda-visita',
        storeId: 'store-001',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Test',
        type: 'debt',
        amount: 100_000,
        expenseId: 'exp-cuenta',
        shiftId: SHIFT_ID,
        createdAt: at,
        createdBy: 'user-001',
      }).run()
      insertVisit({ id: 'visita-cuenta', paid: 0, debt: 100_000, expenseId: 'exp-cuenta', at, concept: 'Asado' })

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: { events: Array<{ id: string; role?: string; type: string; amount: number }> }
      }>)
      expect(result.data.events.filter(event => event.role === 'cargo')).toEqual([
        expect.objectContaining({ id: 'visit:visita-cuenta', amount: 100_000 }),
      ])
      expect(result.data.events.some(event => event.role === 'abono')).toBe(false)
      expect(result.data.events.some(event => event.id === 'deuda-visita')).toBe(false)
      const balance = result.data.events.reduce(
        (sum, event) => sum + (event.type === 'debt' ? event.amount : -event.amount),
        0,
      )
      expect(balance).toBe(100_000)
    })

    it('un pago de deuda vieja sigue siendo un abono, además del cargo de la visita', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const at = '2026-11-27T13:00:00.000Z'
      db.insert(shifts).values({
        id: SHIFT_ID, storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: at, openingCash: 0,
      }).run()
      db.insert(providers).values({
        id: PROVIDER_ID, name: 'Proveedor Test', nameKey: 'proveedor test', createdAt: at,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'deuda-visita',
        storeId: 'store-001',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Test',
        type: 'debt',
        amount: 80_000,
        expenseId: 'exp-visita',
        shiftId: SHIFT_ID,
        createdAt: at,
        createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'pago-viejo',
        storeId: 'store-001',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Test',
        type: 'payment',
        amount: 15_000,
        expenseId: 'exp-visita',
        shiftId: SHIFT_ID,
        createdAt: at,
        createdBy: 'user-001',
      }).run()
      insertVisit({ id: 'visita-mixta', paid: 20_000, debt: 80_000, expenseId: 'exp-visita', at, concept: 'Vacío' })

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{
        ok: boolean
        data: { events: Array<{ id: string; role?: string; type: string; amount: number }> }
      }>)
      expect(result.data.events.find(event => event.role === 'cargo')).toMatchObject({ amount: 100_000 })
      expect(result.data.events.find(event => event.id === 'visit-paid:visita-mixta')).toMatchObject({ amount: 20_000, role: 'abono' })
      expect(result.data.events.find(event => event.id === 'pago-viejo')).toMatchObject({ amount: 15_000, role: 'abono' })
      expect(result.data.events.some(event => event.id === 'deuda-visita')).toBe(false)
      const balance = result.data.events.reduce(
        (sum, event) => sum + (event.type === 'debt' ? event.amount : -event.amount),
        0,
      )
      expect(balance).toBe(65_000)
    })

    it('proveedor sin eventos retorna array vacío', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: PROVIDER_ID,
        name: 'Proveedor Test',
        nameKey: 'proveedor test',
        createdAt: now,
      }).run()

      const handler = getHandler('ipc:get-provider-debt-history')
      const result = await (handler(null, { providerId: PROVIDER_ID }) as Promise<{ ok: boolean; data: { events: unknown[] } }>)
      expect(result.ok).toBe(true)
      expect(result.data.events).toHaveLength(0)
    })
  })

  // -------------------------------------------------------------------------
  describe('SETTLE_PROVIDER_DEBT (ipc:settle-provider-debt)', () => {
    const PROVIDER_ID = providerIdFromName('proveedor settle')

    function insertProvider() {
      db.insert(providers).values({
        id: PROVIDER_ID,
        name: 'Proveedor Settle',
        nameKey: 'proveedor settle',
        createdAt: new Date().toISOString(),
      }).run()
    }

    it('payload inválido retorna INVALID_PAYLOAD', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:settle-provider-debt')
      const result = await (handler(null, { providerId: PROVIDER_ID, amount: -100 }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('cajera no puede saldar: la deuda queda igual', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      insertProvider()
      db.insert(providerDebtEvents).values({
        id: 'evt-settle-previa',
        storeId: 'store-001',
        providerId: PROVIDER_ID,
        provider: 'Proveedor Settle',
        type: 'debt',
        amount: 8000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:settle-provider-debt')
      const result = await (handler(null, { providerId: PROVIDER_ID, amount: 8000 }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.type).toBe('debt')
      expect(events[0]?.amount).toBe(8000)
    })

    it('sin sesión retorna NO_SESSION', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:settle-provider-debt')
      const result = await (handler(null, { providerId: PROVIDER_ID, amount: 5000 }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })

    it('admin con sesión inserta evento payment en SQLite y retorna eventId', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertProvider()

      const handler = getHandler('ipc:settle-provider-debt')
      const result = await (handler(null, { providerId: PROVIDER_ID, amount: 8000 }) as Promise<{
        ok: boolean
        data: { eventId: string }
      }>)

      expect(result.ok).toBe(true)
      expect(result.data.eventId).toBeTruthy()

      const allEvents = db.select().from(providerDebtEvents).all()
      expect(allEvents).toHaveLength(1)
      const evt = allEvents[0]
      expect(evt.type).toBe('payment')
      expect(evt.amount).toBe(8000)
      expect(evt.providerId).toBe(PROVIDER_ID)
      expect(evt.storeId).toBe('store-001')
      expect(evt.shiftId).toBeNull()
      expect(evt.syncedAt).toBeNull()
    })
  })

  describe('RECORD_PROVIDER_LEDGER (ipc:record-provider-ledger)', () => {
    it('rechaza payload malformado', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:record-provider-ledger')
      const result = await (handler(null, { providerId: '', storeId: 'store-001', type: 'debt', amount: 1 }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('cajera no puede registrar deuda ni ajustar el saldo', async () => {
      const pid = providerIdFromName('oso cajera')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso Cajera', nameKey: 'oso cajera', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-oso-previa',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Oso Cajera',
        type: 'debt',
        amount: 1500,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:record-provider-ledger')
      const debt = await (handler(null, {
        providerId: pid,
        storeId: 'store-001',
        type: 'debt',
        amount: 1000,
      }) as Promise<{ ok: boolean; code: string }>)
      const adjust = await (handler(null, {
        providerId: pid,
        storeId: 'store-001',
        type: 'payment',
        amount: 1500,
        notes: 'Ajuste de admin: dejó la deuda en $ 0',
      }) as Promise<{ ok: boolean; code: string }>)

      expect(debt).toMatchObject({ ok: false, code: 'FORBIDDEN' })
      expect(adjust).toMatchObject({ ok: false, code: 'FORBIDDEN' })
      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.amount).toBe(1500)
    })

    it('admin registra deuda manual sin caja', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('manual debt')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Manual Debt', nameKey: 'manual debt', createdAt: now }).run()

      const handler = getHandler('ipc:record-provider-ledger')
      const result = await (handler(null, {
        providerId: pid,
        storeId: 'store-001',
        type: 'debt',
        amount: 350000,
      }) as Promise<{ ok: boolean; data: { eventId: string } }>)
      expect(result.ok).toBe(true)
      const evt = db.select().from(providerDebtEvents).all()[0]
      expect(evt?.type).toBe('debt')
      expect(evt?.amount).toBe(350000)
      expect(evt?.expenseId).toBeNull()
    })

    it('guarda la nota de ajuste de admin', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('ajuste nota')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Ajuste Nota', nameKey: 'ajuste nota', createdAt: now }).run()

      const handler = getHandler('ipc:record-provider-ledger')
      const result = await (handler(null, {
        providerId: pid,
        storeId: 'store-001',
        type: 'payment',
        amount: 80000,
        notes: 'Ajuste de admin: dejó la deuda en $ 10.000',
      }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)
      expect(db.select().from(providerDebtEvents).all()[0]?.notes).toBe(
        'Ajuste de admin (Admin): dejó la deuda en $ 10.000',
      )
    })
  })

  describe('COMPENSATE_PROVIDER_STORES (ipc:compensate-provider-stores)', () => {
    it('cajera sin turno recibe FORBIDDEN', async () => {
      const handler = getHandler('ipc:compensate-provider-stores')
      const result = await (handler(null, { providerId: 'x' }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
    })

    it('cajera con turno puede compensar', async () => {
      const now = new Date().toISOString()
      db.insert(shifts).values({
        id: 'shift-comp',
        storeId: 'store-001',
        userId: 'user-001',
        shiftType: 'morning',
        startedAt: now,
        openingCash: 10000,
        source: 'desktop',
      }).run()
      vi.mocked(getActiveSession).mockReturnValue({
        ...CASHIER_SESSION,
        shiftId: 'shift-comp',
      } as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('compenso cajera')
      db.insert(providers).values({ id: pid, name: 'Compenso Cajera', nameKey: 'compenso cajera', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-cred-c',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Compenso Cajera',
        type: 'payment',
        amount: 50000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-debt-c',
        storeId: 'store-002',
        providerId: pid,
        provider: 'Compenso Cajera',
        type: 'debt',
        amount: 50000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:compensate-provider-stores')
      const result = await (handler(null, { providerId: pid }) as Promise<{ ok: boolean; data: { events: number } }>)
      expect(result.ok).toBe(true)
      expect(result.data.events).toBe(2)
    })

    it('aplica crédito de un local contra deuda de otro', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const pid = providerIdFromName('compenso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Compenso', nameKey: 'compenso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-cred',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Compenso',
        type: 'payment',
        amount: 50000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-debt',
        storeId: 'store-002',
        providerId: pid,
        provider: 'Compenso',
        type: 'debt',
        amount: 50000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:compensate-provider-stores')
      const result = await (handler(null, { providerId: pid }) as Promise<{ ok: boolean; data: { events: number } }>)
      expect(result.ok).toBe(true)
      expect(result.data.events).toBe(2)

      const debtHandler = getHandler('ipc:get-providers-with-debt')
      const debt = await (debtHandler(null) as Promise<{
        ok: boolean
        data: Array<{ total: number; perStore: Array<{ storeId: string; balance: number }> }>
      }>)
      expect(debt.data[0].total).toBe(0)
      expect(debt.data[0].perStore.every(s => s.balance === 0)).toBe(true)
    })
  })

  describe('PAY_PROVIDER_FROM_SHIFT (ipc:pay-provider-from-shift)', () => {
    it('sin turno retorna NO_SHIFT', async () => {
      vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:pay-provider-from-shift')
      const result = await (handler(null, {
        providerId: 'x',
        allocations: [{ storeId: 'store-001', amount: 1000 }],
      }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SHIFT')
    })

    it('un jefe desde su panel paga con la caja que tiene abierta; ajena o cerrada, no', async () => {
      const now = new Date().toISOString()
      const base = { storeId: 'store-002', userId: 'user-001', shiftType: 'morning' as const, startedAt: now, openingCash: 0, source: 'desktop' as const }
      db.insert(shifts).values([
        { ...base, id: 'propia' },
        { ...base, id: 'cerrada', closedAt: now },
      ]).run()
      const pid = providerIdFromName('panel')
      db.insert(providers).values({ id: pid, name: 'Panel', nameKey: 'panel', createdAt: now }).run()
      const handler = getHandler('ipc:pay-provider-from-shift')
      const pay = (shiftId: string) => handler(null, { providerId: pid, shiftId, allocations: [{ storeId: 'store-001', amount: 1000 }] }) as Promise<{ ok: boolean; code?: string }>
      const admin = { ...CASHIER_SESSION, role: 'admin', shiftId: null } as ReturnType<typeof getActiveSession>

      vi.mocked(getActiveSession).mockReturnValue(admin)
      expect((await pay('cerrada')).code).toBe('NO_SHIFT')
      vi.mocked(getActiveSession).mockReturnValue({ ...admin!, userId: 'otra' })
      expect((await pay('propia')).code).toBe('NO_SHIFT')
      expect(db.select().from(expenses).all()).toHaveLength(0)

      vi.mocked(getActiveSession).mockReturnValue(admin)
      expect((await pay('propia')).ok).toBe(true)
      expect(db.select().from(expenses).all()[0]).toMatchObject({ storeId: 'store-002', shiftId: 'propia', amount: 1000 })
    })

    it('rechaza payload sin allocations', async () => {
      vi.mocked(getActiveSession).mockReturnValue({
        ...CASHIER_SESSION,
        shiftId: 'shift-001',
      } as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:pay-provider-from-shift')
      const result = await (handler(null, { providerId: 'x', allocations: [] }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('crea gasto de caja y pagos por local', async () => {
      const now = new Date().toISOString()
      db.insert(shifts).values({
        id: 'shift-pay',
        storeId: 'store-001',
        userId: 'user-001',
        shiftType: 'morning',
        startedAt: now,
        openingCash: 10000,
        source: 'desktop',
      }).run()
      const pid = providerIdFromName('pago turno')
      db.insert(providers).values({ id: pid, name: 'Pago Turno', nameKey: 'pago turno', createdAt: now }).run()
      vi.mocked(getActiveSession).mockReturnValue({
        ...CASHIER_SESSION,
        shiftId: 'shift-pay',
      } as ReturnType<typeof getActiveSession>)

      const handler = getHandler('ipc:pay-provider-from-shift')
      const result = await (handler(null, {
        providerId: pid,
        allocations: [
          { storeId: 'store-001', amount: 50000 },
          { storeId: 'store-002', amount: 300000 },
        ],
      }) as Promise<{ ok: boolean; data: { expenseId: string } }>)
      expect(result.ok).toBe(true)

      const expenseRows = db.select().from(expenses).all()
      expect(expenseRows).toHaveLength(1)
      expect(expenseRows[0]?.amount).toBe(350000)
      expect(expenseRows[0]?.providerId).toBe(pid)

      const payEvents = db.select().from(providerDebtEvents).all()
      expect(payEvents).toHaveLength(2)
      expect(payEvents.every(e => e.type === 'payment')).toBe(true)
      expect(payEvents.reduce((s, e) => s + e.amount, 0)).toBe(350000)
    })
  })
  // -------------------------------------------------------------------------
  // Saldo sin confirmar (Camarones 12/12): con la nube sin contestar, lo que
  // mueve plata según el saldo no se hace; lo demás se ve con aviso.
  // -------------------------------------------------------------------------
  describe('saldo sin confirmar', () => {
    const OSO = providerIdFromName('oso')

    function goOffline(liveBalance: number | null = 0) {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue(
        liveBalance == null ? null : { balance: liveBalance, confirmed: false },
      )
    }

    function goOnline(cloudBalance: number) {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(false)
      vi.mocked(getLiveDebtState).mockReturnValue({ balance: cloudBalance, confirmed: true })
    }

    function insertOsoWithOldDebt() {
      const now = new Date().toISOString()
      db.insert(providers).values({ id: OSO, name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      // Historia vieja ya plegada en la nube: sumada da $1.780.914, la nube dice $0.
      db.insert(providerDebtEvents).values({
        id: 'evt-plegado', storeId: 'store-001', providerId: OSO, provider: 'Oso', type: 'debt',
        amount: 1_780_914, createdAt: '2026-10-22T12:00:00.000Z', createdBy: 'user-001',
        syncedAt: '2026-10-22T12:00:01.000Z',
      }).run()
    }

    beforeEach(() => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(false)
      vi.mocked(isDebtBalanceLiveRunning).mockReturnValue(false)
      vi.mocked(getLiveDebtState).mockReturnValue(null)
      vi.mocked(getLiveProviderStoreBalances).mockReturnValue([])
    })

    it('Saldar guarda el pago aunque falte internet, sin preguntarle a la nube', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      goOffline(0)
      const result = await (getHandler('ipc:settle-provider-debt')(null, { providerId: OSO, amount: 1_000_000 }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)
      const payment = db.select().from(providerDebtEvents).all().find(e => e.type === 'payment')
      expect(payment).toMatchObject({ amount: 1_000_000, syncedAt: null })
      expect(readProviderCheckpointBalance).not.toHaveBeenCalled()
    })

    it('pagar desde la caja guarda el pago aunque falte internet (la plata ya salió)', async () => {
      const now = new Date().toISOString()
      db.insert(shifts).values({
        id: 'shift-unc', storeId: 'store-001', userId: 'user-001', shiftType: 'morning',
        startedAt: now, openingCash: 10000, source: 'desktop',
      }).run()
      vi.mocked(getActiveSession).mockReturnValue({ ...CASHIER_SESSION, shiftId: 'shift-unc' } as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      goOffline(0)
      const result = await (getHandler('ipc:pay-provider-from-shift')(null, {
        providerId: OSO, allocations: [{ storeId: 'store-001', amount: 1_000_000 }],
      }) as Promise<{ ok: boolean }>)
      expect(result.ok).toBe(true)
      expect(db.select().from(expenses).all()).toEqual([expect.objectContaining({ amount: 1_000_000 })])
      expect(readProviderCheckpointBalance).not.toHaveBeenCalled()
    })

    it('compensar entre locales no se hace si algún saldo no está confirmado', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      goOffline(0)
      const result = await (getHandler('ipc:compensate-provider-stores')(null, { providerId: OSO }) as Promise<{ ok: boolean; code: string }>)
      expect(result.ok).toBe(false)
      expect(result.code).toBe('BALANCE_UNCONFIRMED')
      expect(db.select().from(providerDebtEvents).all()).toHaveLength(1)
    })

    describe('ADJUST_PROVIDER_DEBT (ipc:adjust-provider-debt)', () => {
      const adjust = (payload: unknown) =>
        getHandler('ipc:adjust-provider-debt')(null, payload) as Promise<{ ok: boolean; code?: string; data?: { eventId: string } }>

      it('rechaza payload malformado', async () => {
        vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
        const result = await adjust({ providerId: OSO, storeId: 'store-001', targetBalance: 'cero' })
        expect(result.code).toBe('INVALID_PAYLOAD')
      })

      it('la cajera no puede ajustar', async () => {
        insertOsoWithOldDebt()
        const result = await adjust({ providerId: OSO, storeId: 'store-001', targetBalance: 0 })
        expect(result.code).toBe('FORBIDDEN')
        expect(db.select().from(providerDebtEvents).all()).toHaveLength(1)
      })

      it('proveedor inexistente devuelve NOT_FOUND', async () => {
        vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
        const result = await adjust({ providerId: 'no-existe', storeId: 'store-001', targetBalance: 0 })
        expect(result.code).toBe('NOT_FOUND')
      })

      it('calcula la diferencia contra el saldo de la nube, no contra la suma local', async () => {
        vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
        insertOsoWithOldDebt()
        goOnline(100_000)
        const result = await adjust({ providerId: OSO, storeId: 'store-001', targetBalance: 60_000 })
        expect(result.ok).toBe(true)
        const created = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.id, result.data!.eventId)).get()
        expect(created).toMatchObject({ type: 'payment', amount: 40_000, storeId: 'store-001' })
        expect(created?.notes).toContain('dejó la deuda en $ 60.000')
      })

      it('no ajusta con el saldo sin confirmar', async () => {
        vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
        insertOsoWithOldDebt()
        goOffline(0)
        const result = await adjust({ providerId: OSO, storeId: 'store-001', targetBalance: 0 })
        expect(result.code).toBe('BALANCE_UNCONFIRMED')
        expect(db.select().from(providerDebtEvents).all()).toHaveLength(1)
      })

      it('si el saldo ya es ese valor no crea nada', async () => {
        vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
        insertOsoWithOldDebt()
        goOnline(0)
        const result = await adjust({ providerId: OSO, storeId: 'store-001', targetBalance: 0 })
        expect(result.code).toBe('NO_CHANGE')
        expect(db.select().from(providerDebtEvents).all()).toHaveLength(1)
      })
    })

    it('el historial sin conexión muestra lo local, marcado sin confirmar y con el último saldo guardado', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(true)
      db.insert(debtBalanceSnapshots).values({
        kind: 'provider', entityId: OSO, storeId: 'store-001', balance: 0, confirmedAt: '2026-12-11T20:00:00.000Z',
      }).run()
      const result = await (getHandler('ipc:get-provider-debt-history')(null, { providerId: OSO }) as Promise<{
        ok: boolean
        data: { confirmed: boolean; unconfirmedBalances?: Array<{ storeId: string; balance: number }> }
      }>)
      expect(result.ok).toBe(true)
      expect(result.data.confirmed).toBe(false)
      expect(result.data.unconfirmedBalances).toContainEqual({ storeId: 'store-001', balance: 0 })
      expect(readProviderAccountSlice).not.toHaveBeenCalled()
    })

    it('el historial con la nube sin contestar también queda sin confirmar', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(readProviderAccountSlice).mockRejectedValue(new Error('unavailable'))
      const result = await (getHandler('ipc:get-provider-debt-history')(null, { providerId: OSO }) as Promise<{
        ok: boolean
        data: { confirmed: boolean }
      }>)
      expect(result.ok).toBe(true)
      expect(result.data.confirmed).toBe(false)
    })

    it('la lista de deudas marca sin confirmar lo que no pudo confirmar, sin leer la nube', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      insertOsoWithOldDebt()
      goOffline(null)
      db.insert(debtBalanceSnapshots).values({
        kind: 'provider', entityId: OSO, storeId: 'store-001', balance: 25_000, confirmedAt: '2026-12-11T20:00:00.000Z',
      }).run()
      const result = await (getHandler('ipc:get-providers-with-debt')(null, {}) as Promise<{
        ok: boolean
        data: Array<{ id: string; totalDebt?: number; confirmed: boolean }>
      }>)
      expect(result.ok).toBe(true)
      const oso = result.data.find(row => row.id === OSO)
      expect(oso?.confirmed).toBe(false)
      expect(readProviderCheckpointBalance).not.toHaveBeenCalled()
    })
  })
})
