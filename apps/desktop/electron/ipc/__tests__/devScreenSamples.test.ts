/**
 * «Datos para probar pantallas» (panel dev): la carga pasa por los canales reales
 * de la app sobre una base en memoria y todo entra sin errores.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { groupStoreTransfers } from '@carniceria/shared'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { ceboEntries, employeeVales, merchandiseIntakes, products, providerDebtEvents, providers, shifts, storeTransfers, stores, users } from '../../db/schema'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))
vi.mock('../../businessConfig', () => ({ getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-tenant' })) }))
vi.mock('../../licensing/firebase', () => ({ isFirebaseAvailable: vi.fn(() => false), getFirebaseApp: vi.fn(() => { throw new Error('sin nube') }) }))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { IPC } from '../channels'
import { registerProductsHandlers } from '../products.handler'
import { registerCatalogAdminHandlers } from '../catalogAdmin.handler'
import { registerMerchIntakeHandlers } from '../merchIntake.handler'
import { registerProvidersHandlers } from '../providers.handler'
import { registerCeboHandlers } from '../cebo.handler'
import { registerStoreTransferHandlers } from '../storeTransfer.handler'
import { registerEmployeesHandlers } from '../employees.handler'
import { registerValesHandlers } from '../vales.handler'
import { seedDevScreens, type DevScreensApi } from '../../../src/lib/devScreenSamples'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown
function handler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Canal sin registrar: ${channel}`)
  return call[1] as HandlerFn
}

const CHANNEL: Record<keyof DevScreensApi, string> = {
  getProducts: IPC.GET_PRODUCTS,
  getStores: IPC.GET_STORES,
  createStore: IPC.CREATE_STORE,
  confirmMerchVisit: IPC.CONFIRM_MERCH_VISIT,
  settleProviderDebt: IPC.SETTLE_PROVIDER_DEBT,
  listProviders: IPC.LIST_PROVIDERS,
  registerCebo: IPC.REGISTER_CEBO,
  createStoreTransfer: IPC.CREATE_STORE_TRANSFER,
  confirmStoreTransfer: IPC.CONFIRM_STORE_TRANSFER,
  cancelStoreTransfer: IPC.CANCEL_STORE_TRANSFER,
  listEmployees: IPC.LIST_EMPLOYEES,
  createEmployee: IPC.CREATE_EMPLOYEE,
  registerVale: IPC.REGISTER_VALE,
}

const api = new Proxy({}, {
  get: (_t, name: string) => async (payload?: unknown) => handler(CHANNEL[name as keyof DevScreensApi])(null, payload),
}) as DevScreensApi

const now = '2026-12-21T15:00:00.000Z'

describe('datos de prueba para pantallas', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    db.insert(stores).values([
      { id: 'store-001', name: 'Local 1', createdAt: now },
      { id: 'store-002', name: 'Local 2', createdAt: now },
    ]).run()
    db.insert(users).values({ id: 'user-001', name: 'Jefa', storeId: 'store-001', createdAt: now }).run()
    db.insert(shifts).values({ id: 'turno-1', storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop', openedLocally: true }).run()
    db.insert(products).values([
      { id: 'p-asado', pluNumber: 1, name: 'Asado', category: 'beef_cut', unit: 'kg', createdAt: now },
      { id: 'p-pollo', pluNumber: 100, name: 'Pollo', category: 'poultry', unit: 'kg', createdAt: now },
      { id: 'p-maple', pluNumber: 250, name: 'Maple', category: 'other', unit: 'unit', createdAt: now },
    ] as never).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue({ userId: 'user-001', storeId: 'store-001', role: 'admin', shiftId: 'turno-1', displayName: 'Jefa' } as ReturnType<typeof getActiveSession>)
    registerProductsHandlers()
    registerCatalogAdminHandlers()
    registerMerchIntakeHandlers()
    registerProvidersHandlers()
    registerCeboHandlers()
    registerStoreTransferHandlers()
    registerEmployeesHandlers()
    registerValesHandlers()
  })

  it('carga mercadería con deuda, sebo, envíos y vales sin saltear nada', async () => {
    const report = await seedDevScreens(api, 'store-001', new Date(now))
    expect(report.skipped).toEqual([])
    expect(db.select().from(merchandiseIntakes).all()).toHaveLength(10)
    expect(db.select().from(providers).all()).toHaveLength(7)
    expect(db.select().from(providerDebtEvents).all().length).toBeGreaterThan(0)
    expect(db.select().from(ceboEntries).all()).toHaveLength(18)
    const transfers = db.select().from(storeTransfers).all()
    expect(groupStoreTransfers(transfers)).toHaveLength(12)
    // Cada envío va con un producto del catálogo; el que se llama igual, con el suyo.
    expect(new Set(transfers.map(row => row.productId))).toEqual(new Set(['p-asado', 'p-pollo', 'p-maple']))
    expect(transfers.filter(row => row.productName === 'Pollo').every(row => row.productId === 'p-pollo' && row.pluNumber === 100)).toBe(true)
    expect(db.select().from(employeeVales).all()).toHaveLength(24)
  })
})
