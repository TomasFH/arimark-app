/**
 * Tests de syncCatalogWithFirestore: merge por producto (altas/precios/bajas)
 * y no pisar el catálogo local con un snapshot incompleto.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, products, productPrices, storeProducts, catalogAuditEvents, stockEntries } from '../../db/schema'

const { mockGetDoc, mockPublishCatalog, mockOnSnapshot, mockNotifyRenderer } = vi.hoisted(() => ({
  mockGetDoc: vi.fn(),
  mockPublishCatalog: vi.fn().mockResolvedValue(undefined),
  mockOnSnapshot: vi.fn().mockReturnValue(vi.fn()),
  mockNotifyRenderer: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: (...args: unknown[]) => {
    const parts = args.filter((a): a is string => typeof a === 'string')
    return { path: parts.join('/') }
  },
  getDoc: mockGetDoc,
  onSnapshot: mockOnSnapshot,
}))

vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(() => ({})),
  isFirebaseAvailable: vi.fn(() => true),
}))

vi.mock('../catalogPublish', async importOriginal => {
  const actual = await importOriginal<typeof import('../catalogPublish')>()
  return {
    ...actual,
    publishCatalog: mockPublishCatalog,
    publishCatalogForAllStores: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('../notifyRenderer', () => ({
  notifyRenderer: mockNotifyRenderer,
}))

vi.mock('../../activeSession', () => ({
  getActiveSession: vi.fn(() => ({
    userId: 'user-001',
    storeId: 'store-001',
    role: 'cashier',
    shiftId: null,
  })),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

vi.mock('uuid', () => {
  let n = 0
  return { v4: () => `uuid-${++n}` }
})

import { getDb } from '../../db/client'
import { isFirebaseAvailable } from '../firebase'
import {
  syncCatalogWithFirestore,
  syncAllStoreCatalogs,
  pullCatalogFromFirestore,
  startCatalogSyncListener,
  stopCatalogSyncListener,
} from '../catalogSync'
import { parseRemoteCutLinks, readRemoteBaseProductId, remoteBaseProductIdSchema } from '../cutLinkMerge'
import { buildPublishedCatalog } from '../catalogPublish'
import {
  CATALOG_SEED_USER_ID,
  CATALOG_SEED_VALID_FROM,
  ensureCatalogSeedUser,
  ensureMasterCatalogProducts,
  productIdForPlu,
  seedCatalogOntoStore,
} from '../../db/seedStoreCatalog'
import { restoreFactoryCutLinks } from '../../db/cutLinks'
import path from 'node:path'

/** La lista de fábrica que viaja en el instalador. */
const FACTORY_CATALOG = path.resolve(__dirname, '../../../scripts/catalog-2026-08.json')

const TENANT = 'test-tenant'
const STORE = 'store-001'

function remoteSnap(
  productsList: unknown[],
  updatedAt: string,
  deletedProductIds: string[] = [],
  extra: Record<string, unknown> = {},
) {
  return {
    exists: () => true,
    data: () => ({ products: productsList, updatedAt, deletedProductIds, ...extra }),
  }
}

function missingSnap() {
  return { exists: () => false, data: () => undefined }
}

describe('catalogSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    stopCatalogSyncListener()
    vi.clearAllMocks()
    mockPublishCatalog.mockResolvedValue(undefined)
    mockOnSnapshot.mockReturnValue(vi.fn())
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    mockGetDoc.mockResolvedValue(missingSnap())

    const instance = await createInMemoryDb()
    db = instance.db
    const now = '2026-01-01T00:00:00.000Z'

    db.insert(stores).values({ id: STORE, name: 'Local A', createdAt: now }).run()
    db.insert(users).values({
      id: 'user-001',
      name: 'Cajera',
      storeId: STORE,
      role: 'cashier',
      active: true,
      createdAt: now,
    }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  })

  function addPrice(productId: string, storeId = STORE, id = `price-${productId}`, validFrom = '2026-01-01T00:00:00.000Z', price = 1000): void {
    db.insert(productPrices).values({
      id,
      productId,
      storeId,
      price,
      validFrom,
      validTo: null,
      createdBy: 'user-001',
    }).run()
  }

  it('SQLite vacío → pull del snapshot remoto', async () => {
    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-remoto',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
      },
    ], '2026-08-01T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(mockPublishCatalog).not.toHaveBeenCalled()
    const rows = db.select().from(products).all()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe('prod-remoto')
    expect(rows[0]?.name).toBe('Asado')
  })

  it('une producto solo-local con producto solo-remoto y publica', async () => {
    db.insert(products).values({
      id: 'prod-local',
      name: 'Vacío',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 2,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-local')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-remoto',
        pluNumber: 999,
        name: 'Prueba 999',
        category: 'other',
        unit: 'kg',
        price: 99999,
        updatedAt: '2026-08-15T09:00:00.000Z',
      },
    ], '2026-08-15T09:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    const ids = db.select({ id: products.id }).from(products).all().map(r => r.id)
    expect(ids).toContain('prod-local')
    expect(ids).toContain('prod-remoto')
    const remoto = db.select().from(products).all().find(r => r.id === 'prod-remoto')
    expect(remoto?.pluNumber).toBe(999)
    expect(remoto?.active).toBe(true)
  })

  it('respeta el precio local más nuevo y aplica el producto remoto extra', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-15T12:00:00.000Z',
    }).run()
    addPrice('prod-a', STORE, 'price-a', '2026-08-15T12:00:00.000Z', 50000)

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado viejo',
        category: 'beef_cut',
        unit: 'kg',
        price: 10000,
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      {
        productId: 'prod-c',
        pluNumber: 3,
        name: 'Pollo',
        category: 'poultry',
        unit: 'kg',
        price: 9000,
        updatedAt: '2026-08-15T09:00:00.000Z',
      },
    ], '2026-08-15T09:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    const asado = db.select().from(products).all().find(r => r.id === 'prod-a')
    expect(asado?.name).toBe('Asado')
    const precio = db.select().from(productPrices).all().find(r => r.productId === 'prod-a' && r.validTo == null)
    expect(precio?.price).toBe(50000)
    const ids = db.select({ id: products.id }).from(products).all().map(r => r.id)
    expect(ids).toContain('prod-c')
  })

  it('aplica baja remota y conserva el producto local que no está en deleted', async () => {
    db.insert(products).values([
      { id: 'prod-a', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'prod-b', name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 2, active: true, createdAt: '2026-01-01T00:00:00.000Z' },
    ]).run()
    addPrice('prod-a')
    addPrice('prod-b')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
        updatedAt: '2026-08-15T00:00:00.000Z',
      },
    ], '2026-08-15T00:00:00.000Z', ['prod-b']))

    await syncCatalogWithFirestore(TENANT, STORE)

    const b = db.select().from(products).all().find(r => r.id === 'prod-b')
    expect(b?.active).toBe(false)
    expect(b?.pluNumber).toBeNull()
    const a = db.select().from(products).all().find(r => r.id === 'prod-a')
    expect(a?.active).toBe(true)
  })

  it('no reactiva un producto borrado localmente aunque Firestore todavía lo liste', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: null,
      active: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    db.insert(products).values({
      id: 'prod-b',
      name: 'Vacío',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 2,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-b')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
        updatedAt: '2026-08-15T00:00:00.000Z',
      },
    ], '2026-08-15T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const a = db.select().from(products).all().find(r => r.id === 'prod-a')
    expect(a?.active).toBe(false)
    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
  })

  it('local con productos y Firestore ausente → publish', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')
    mockGetDoc.mockResolvedValue(missingSnap())

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
  })

  it('syncAllStoreCatalogs recorre cada local activo', async () => {
    db.insert(stores).values({
      id: 'store-002',
      name: 'Local B',
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')

    await syncAllStoreCatalogs(TENANT)

    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    expect(mockPublishCatalog).not.toHaveBeenCalledWith(TENANT, 'store-002')
  })

  it('trae precio de un producto local sin precio si Firestore lo tiene', async () => {
    db.insert(products).values([
      { id: 'prod-a', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'prod-b', name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 2, active: true, createdAt: '2026-08-14T00:00:00.000Z' },
    ]).run()
    addPrice('prod-a')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
      },
      {
        productId: 'prod-b',
        pluNumber: 2,
        name: 'Vacío',
        category: 'beef_cut',
        unit: 'kg',
        price: 23000,
      },
    ], '2026-08-15T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    const priceB = db.select().from(productPrices).all().find(r => r.productId === 'prod-b' && r.validTo == null)
    expect(priceB?.price).toBe(23000)
  })

  it('login con el mismo catálogo que Firestore no publica (no genera versión)', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a', STORE, 'price-a', '2026-01-01T00:00:00.000Z', 18000)

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
      },
    ], '2026-08-15T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)
    expect(mockPublishCatalog).not.toHaveBeenCalled()
  })

  it('no pisa el nombre local con un snapshot de lote (updatedAt = sello del documento)', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Probando 999',
      category: 'other',
      unit: 'kg',
      pluNumber: 999,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-16T02:00:00.000Z',
    }).run()
    addPrice('prod-a', STORE, 'price-a', '2026-08-16T02:00:00.000Z', 999)

    const docStamp = '2026-08-16T03:00:00.000Z'
    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 999,
        name: 'Probando 999 2',
        category: 'other',
        unit: 'kg',
        price: 99999,
        updatedAt: docStamp,
      },
    ], docStamp))

    await syncCatalogWithFirestore(TENANT, STORE)

    const row = db.select().from(products).all().find(r => r.id === 'prod-a')
    expect(row?.name).toBe('Probando 999')
    const precio = db.select().from(productPrices).all().find(r => r.productId === 'prod-a' && r.validTo == null)
    expect(precio?.price).toBe(999)
  })

  it('aplica el nombre remoto si el ítem tiene updatedAt propio más nuevo que el local', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Probando 999 2',
      category: 'other',
      unit: 'kg',
      pluNumber: 999,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 999,
        name: 'Probando 999',
        category: 'other',
        unit: 'kg',
        price: 999,
        updatedAt: '2026-08-16T02:00:00.000Z',
        priceUpdatedAt: '2026-08-16T02:00:00.000Z',
      },
    ], '2026-08-16T03:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const row = db.select().from(products).all().find(r => r.id === 'prod-a')
    expect(row?.name).toBe('Probando 999')
    const precio = db.select().from(productPrices).all().find(r => r.productId === 'prod-a' && r.validTo == null)
    expect(precio?.price).toBe(999)
  })

  it('omite sync si Firebase no está disponible', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    await syncCatalogWithFirestore(TENANT, STORE)
    expect(mockGetDoc).not.toHaveBeenCalled()
    expect(mockPublishCatalog).not.toHaveBeenCalled()
  })

  it('pull libera PLU ocupado por otro productId (UNIQUE plu_number)', async () => {
    db.insert(products).values({
      id: 'prod-local-viejo',
      name: 'Asado viejo',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-remoto',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
      },
    ], '2026-08-01T00:00:00.000Z'))

    await pullCatalogFromFirestore(TENANT, STORE)

    const rows = db.select().from(products).all()
    const remoto = rows.find(r => r.id === 'prod-remoto')
    const viejo = rows.find(r => r.id === 'prod-local-viejo')
    expect(remoto?.pluNumber).toBe(1)
    expect(viejo?.pluNumber).toBeNull()
    // Otro nombre: queda activo, sin PLU, con un aviso para los jefes en su auditoría.
    expect(viejo?.active).toBe(true)
    const audit = db.select().from(catalogAuditEvents).all().filter(e => e.productId === 'prod-local-viejo')
    expect(audit).toHaveLength(1)
    expect(audit[0]?.action).toBe('update_identity')
    expect(audit[0]?.summary).toContain('Quedó sin PLU')
  })

  it('una PC sin «Otros» lo recibe con $0 en el local', async () => {
    db.insert(products).values({
      id: 'prod-a', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')
    const otros = productIdForPlu(999)
    mockGetDoc.mockResolvedValue(remoteSnap([
      { productId: 'prod-a', pluNumber: 1, name: 'Asado', category: 'beef_cut', unit: 'kg', price: 1000 },
      {
        productId: otros, pluNumber: 999, name: 'Otros', category: 'other', unit: 'unit', price: 0,
        updatedAt: '2026-10-08T19:27:28.494Z', priceUpdatedAt: CATALOG_SEED_VALID_FROM,
      },
    ], '2026-12-11T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    expect(db.select().from(products).all().find(r => r.id === otros)).toMatchObject({ pluNumber: 999, active: true })
    const price = db.select().from(productPrices).all().find(r => r.productId === otros && r.validTo == null)
    expect(price?.price).toBe(0)
    expect(price?.storeId).toBe(STORE)
  })

  describe('mismo PLU con otro id', () => {
    const FACTORY_PAPA = productIdForPlu(504)

    function addPapa(id: string, pluNumber: number | null): void {
      db.insert(products).values({
        id, name: 'Papa carita', category: 'other', unit: 'unit', pluNumber, active: true,
        createdAt: '2026-10-02T18:28:15.417Z',
      }).run()
    }

    function addStock(productId: string): void {
      db.insert(stockEntries).values({
        id: `stock-${productId}`, storeId: STORE, productId, netWeight: 10, entryDate: '2026-10-22T13:00:00.000Z',
        createdBy: 'user-001',
      }).run()
    }

    const remotePapa = (productId: string) => ({
      productId, pluNumber: 504, name: 'Papa carita', category: 'other', unit: 'unit', price: 4500,
      updatedAt: '2026-11-23T10:00:00.000Z',
    })

    it('mismo nombre: el de acá se une en el que llega y su mercadería pasa a ese', async () => {
      addPapa('papa-vieja', 504)
      addStock('papa-vieja')
      mockGetDoc.mockResolvedValue(remoteSnap([remotePapa(FACTORY_PAPA)], '2026-11-23T10:00:00.000Z'))

      await pullCatalogFromFirestore(TENANT, STORE)

      const rows = db.select().from(products).all()
      expect(rows.find(r => r.id === FACTORY_PAPA)).toMatchObject({ pluNumber: 504, active: true })
      expect(rows.find(r => r.id === 'papa-vieja')).toMatchObject({ pluNumber: null, active: false })
      expect(db.select().from(stockEntries).get()?.productId).toBe(FACTORY_PAPA)
      const audit = db.select().from(catalogAuditEvents).all().filter(e => e.productId === 'papa-vieja')
      expect(audit.map(e => e.action)).toEqual(['retire_global'])
    })

    it('si el de acá es el de la lista de fábrica, queda el de acá y la copia no se guarda', async () => {
      addPapa(FACTORY_PAPA, 504)
      addPrice(FACTORY_PAPA)
      mockGetDoc.mockResolvedValue(remoteSnap([remotePapa('papa-copia')], '2026-11-23T10:00:00.000Z'))

      await syncCatalogWithFirestore(TENANT, STORE)

      const rows = db.select().from(products).all()
      expect(rows.find(r => r.id === FACTORY_PAPA)).toMatchObject({ pluNumber: 504, active: true })
      expect(rows.find(r => r.id === 'papa-copia')).toBeUndefined()
      // La nube tenía la copia: se publica la de acá para que las otras PCs se unan.
      expect(mockPublishCatalog).toHaveBeenCalled()
    })

    it('una baja que llega de otra PC pasa la mercadería al del mismo nombre con PLU', async () => {
      addPapa('papa-vieja', null)
      addStock('papa-vieja')
      addPapa(FACTORY_PAPA, 504)
      addPrice(FACTORY_PAPA)
      mockGetDoc.mockResolvedValue(remoteSnap(
        [{ ...remotePapa(FACTORY_PAPA), price: 1000, updatedAt: '2026-01-01T00:00:00.000Z' }],
        '2026-12-01T00:00:00.000Z',
        ['papa-vieja'],
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(db.select().from(products).all().find(r => r.id === 'papa-vieja')?.active).toBe(false)
      expect(db.select().from(stockEntries).get()?.productId).toBe(FACTORY_PAPA)
    })
  })

  it('aplica available=false remoto en store_products del local', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Carbón',
      category: 'other',
      unit: 'unit',
      pluNumber: 600,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 600,
        name: 'Carbón',
        category: 'other',
        unit: 'unit',
        price: 1500,
        updatedAt: '2026-08-16T00:00:00.000Z',
        available: false,
      },
    ], '2026-08-16T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const row = db.select().from(storeProducts).all().find(r => r.productId === 'prod-a' && r.storeId === STORE)
    expect(row?.available).toBe(false)
  })

  it('aplica available=true remoto y vuelve a mostrar el producto oculto', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Carbón',
      category: 'other',
      unit: 'unit',
      pluNumber: 600,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a')
    db.insert(storeProducts).values({ storeId: STORE, productId: 'prod-a', available: false }).run()

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'prod-a',
        pluNumber: 600,
        name: 'Carbón',
        category: 'other',
        unit: 'unit',
        price: 1500,
        updatedAt: '2026-08-16T00:00:00.000Z',
        available: true,
      },
    ], '2026-08-16T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const row = db.select().from(storeProducts).all().find(r => r.productId === 'prod-a' && r.storeId === STORE)
    expect(row?.available).toBe(true)
  })

  it('trae auditoría y precios con el autor original, no el usuario de esta PC', async () => {
    mockGetDoc.mockResolvedValue(remoteSnap(
      [{
        productId: 'prod-555',
        pluNumber: 555,
        name: 'Prueba 1',
        category: 'beef_cut',
        unit: 'kg',
        price: 55556,
        updatedAt: '2026-09-02T03:40:00.000Z',
        priceUpdatedAt: '2026-09-02T03:40:00.000Z',
        available: true,
      }],
      '2026-09-02T03:40:00.000Z',
      [],
      {
        auditEvents: [
          {
            id: 'audit-alta',
            productId: 'prod-555',
            storeId: null,
            action: 'create',
            actorUserId: 'admin-uid',
            actorName: 'Admin Prueba',
            summary: 'Alta: Prueba 1 (555)',
            createdAt: '2026-09-02T03:37:00.000Z',
          },
          {
            id: 'audit-ficha',
            productId: 'prod-555',
            storeId: null,
            action: 'update_identity',
            actorUserId: 'cashier-uid',
            actorName: 'Cajera Uno',
            summary: 'Nombre: Prueba 1 → Prueba 1b',
            createdAt: '2026-09-02T03:41:00.000Z',
          },
        ],
        priceHistory: [
          {
            id: 'price-orig',
            productId: 'prod-555',
            price: 55555,
            validFrom: '2026-09-02T03:37:00.000Z',
            validTo: '2026-09-02T03:40:00.000Z',
            createdBy: 'admin-uid',
            createdByName: 'Admin Prueba',
          },
          {
            id: 'price-new',
            productId: 'prod-555',
            price: 55556,
            validFrom: '2026-09-02T03:40:00.000Z',
            validTo: null,
            createdBy: 'cashier-uid',
            createdByName: 'Cajera Uno',
          },
        ],
      },
    ))

    await syncCatalogWithFirestore(TENANT, STORE)

    const audits = db.select().from(catalogAuditEvents).all()
    expect(audits).toHaveLength(2)
    expect(audits.find(a => a.action === 'create')?.actorUserId).toBe('admin-uid')
    expect(audits.find(a => a.action === 'update_identity')?.actorUserId).toBe('cashier-uid')

    const prices = db.select().from(productPrices).all().filter(p => p.productId === 'prod-555')
    expect(prices).toHaveLength(2)
    expect(prices.find(p => p.validTo == null)?.createdBy).toBe('cashier-uid')
    expect(prices.find(p => p.validTo == null)?.price).toBe(55556)
    expect(prices.every(p => p.createdBy !== 'user-001')).toBe(true)

    const adminStub = db.select().from(users).all().find(u => u.id === 'admin-uid')
    expect(adminStub?.name).toBe('Admin Prueba')
  })

  it('mergea auditoría remota sobre un producto que esta PC ya tenía', async () => {
    db.insert(products).values({
      id: 'prod-555',
      name: 'Prueba 1',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 555,
      active: true,
      createdAt: '2026-09-02T03:37:00.000Z',
      updatedAt: '2026-09-02T03:37:00.000Z',
    }).run()
    addPrice('prod-555', STORE, 'price-local', '2026-09-02T03:37:00.000Z', 55555)

    mockGetDoc.mockResolvedValue(remoteSnap(
      [{
        productId: 'prod-555',
        pluNumber: 555,
        name: 'Prueba 1',
        category: 'beef_cut',
        unit: 'kg',
        price: 55556,
        updatedAt: '2026-09-02T03:37:00.000Z',
        priceUpdatedAt: '2026-09-02T03:40:00.000Z',
        available: true,
      }],
      '2026-09-02T03:40:00.000Z',
      [],
      {
        auditEvents: [{
          id: 'audit-alta',
          productId: 'prod-555',
          storeId: null,
          action: 'create',
          actorUserId: 'admin-uid',
          actorName: 'Admin Prueba',
          summary: 'Alta: Prueba 1 (555)',
          createdAt: '2026-09-02T03:37:00.000Z',
        }],
        priceHistory: [{
          id: 'price-cashier',
          productId: 'prod-555',
          price: 55556,
          validFrom: '2026-09-02T03:40:00.000Z',
          validTo: null,
          createdBy: 'cashier-uid',
          createdByName: 'Cajera Uno',
        }],
      },
    ))

    await syncCatalogWithFirestore(TENANT, STORE)

    const audits = db.select().from(catalogAuditEvents).all()
    expect(audits.some(a => a.summary === 'Alta: Prueba 1 (555)' && a.actorUserId === 'admin-uid')).toBe(true)

    const current = db.select().from(productPrices).all().find(p => p.productId === 'prod-555' && p.validTo == null)
    expect(current?.price).toBe(55556)
    expect(current?.createdBy).toBe('cashier-uid')
  })

  it('un precio remoto de un producto inexistente no aborta el merge del catálogo', async () => {
    db.insert(products).values({
      id: 'prod-555',
      name: 'Prueba 1',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 555,
      active: true,
      createdAt: '2026-09-02T03:37:00.000Z',
      updatedAt: '2026-09-02T03:37:00.000Z',
    }).run()
    addPrice('prod-555', STORE, 'price-local', '2026-09-02T03:37:00.000Z', 1000)

    mockGetDoc.mockResolvedValue(remoteSnap(
      [{
        productId: 'prod-555',
        pluNumber: 556,
        name: 'Prueba 1b',
        category: 'beef_cut',
        unit: 'kg',
        price: 2000,
        updatedAt: '2026-09-02T04:05:00.000Z',
        priceUpdatedAt: '2026-09-02T04:05:00.000Z',
        available: true,
      }],
      '2026-09-02T04:00:00.000Z',
      [],
      {
        priceHistory: [
          {
            id: 'price-ghost',
            productId: 'prod-ghost-never-here',
            price: 1,
            validFrom: '2026-09-02T04:00:00.000Z',
            validTo: null,
            createdBy: 'cashier-uid',
            createdByName: 'Cajera Uno',
          },
          {
            id: 'price-ok',
            productId: 'prod-555',
            price: 2000,
            validFrom: '2026-09-02T04:00:00.000Z',
            validTo: null,
            createdBy: 'cashier-uid',
            createdByName: 'Cajera Uno',
          },
        ],
      },
    ))

    await expect(syncCatalogWithFirestore(TENANT, STORE)).resolves.toBeUndefined()

    const prod = db.select().from(products).all().find(p => p.id === 'prod-555')
    expect(prod?.pluNumber).toBe(556)
    expect(prod?.name).toBe('Prueba 1b')
    const current = db.select().from(productPrices).all().find(p => p.productId === 'prod-555' && p.validTo == null)
    expect(current?.price).toBe(2000)
    expect(db.select().from(productPrices).all().some(p => p.productId === 'prod-ghost-never-here')).toBe(false)
  })

  it('un restore pisa precios locales más nuevos (Editar precios + Versiones)', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    }).run()
    addPrice('prod-a', STORE, 'price-bulk', '2026-09-02T04:00:00.000Z', 50000)

    mockGetDoc.mockResolvedValue(remoteSnap(
      [{
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
        updatedAt: '2026-08-01T00:00:00.000Z',
        priceUpdatedAt: '2026-08-01T00:00:00.000Z',
      }],
      '2026-09-02T04:05:00.000Z',
      [],
      { restoredAt: '2026-09-02T04:05:00.000Z', priceHistory: [] },
    ))

    await syncCatalogWithFirestore(TENANT, STORE)

    const current = db.select().from(productPrices).all().find(p => p.productId === 'prod-a' && p.validTo == null)
    expect(current?.price).toBe(18000)
  })

  describe('PC nueva con la lista de fábrica', () => {
    function addListSeed(productId: string, price: number): void {
      db.insert(users).values({
        id: CATALOG_SEED_USER_ID,
        name: 'Sistema (catálogo)',
        storeId: null,
        role: 'cashier',
        active: true,
        createdAt: '2026-12-08T18:00:00.000Z',
      }).onConflictDoNothing().run()
      db.insert(productPrices).values({
        id: `seed-${productId}`,
        productId,
        storeId: STORE,
        price,
        validFrom: CATALOG_SEED_VALID_FROM,
        validTo: null,
        createdBy: CATALOG_SEED_USER_ID,
      }).run()
    }

    function addMaple(): void {
      db.insert(products).values({
        id: 'prod-maple',
        name: 'Maple',
        category: 'other',
        unit: 'unit',
        pluNumber: 260,
        active: true,
        createdAt: '2026-12-08T18:00:00.000Z',
      }).run()
    }

    const mapleRemote = {
      productId: 'prod-maple',
      pluNumber: 260,
      name: 'Maple',
      category: 'other',
      unit: 'unit',
      price: 6000,
    }

    it('el precio real de la nube le gana a la lista y no se vuelve a publicar', async () => {
      addMaple()
      addListSeed('prod-maple', 5500)
      mockGetDoc.mockResolvedValue(remoteSnap([mapleRemote], '2026-12-04T21:19:23.406Z', [], {
        priceHistory: [{
          id: 'price-maple-real',
          productId: 'prod-maple',
          price: 6000,
          validFrom: '2026-11-23T14:12:40.218Z',
          validTo: null,
          createdBy: 'admin-uid',
          createdByName: 'Admin Prueba',
        }],
      }))

      await syncCatalogWithFirestore(TENANT, STORE)

      const open = db.select().from(productPrices).all()
        .filter(p => p.productId === 'prod-maple' && p.validTo == null)
      expect(open).toHaveLength(1)
      expect(open[0]?.price).toBe(6000)
      expect(open[0]?.createdBy).toBe('admin-uid')
      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('si el historial no trae el producto, toma el precio del ítem remoto en vez del de lista', async () => {
      addMaple()
      addListSeed('prod-maple', 5500)
      mockGetDoc.mockResolvedValue(remoteSnap([mapleRemote], '2026-12-04T21:19:23.406Z', [], {
        priceHistory: [{
          id: 'price-otro',
          productId: 'prod-otro-inexistente',
          price: 1,
          validFrom: '2026-11-23T14:12:40.218Z',
          validTo: null,
          createdBy: 'admin-uid',
          createdByName: 'Admin Prueba',
        }],
      }))

      await syncCatalogWithFirestore(TENANT, STORE)

      const open = db.select().from(productPrices).all()
        .filter(p => p.productId === 'prod-maple' && p.validTo == null)
      expect(open).toHaveLength(1)
      expect(open[0]?.price).toBe(6000)
      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('un snapshot viejo sin historial tampoco deja el precio de lista', async () => {
      addMaple()
      addListSeed('prod-maple', 5500)
      // Sello de lote: sin priceUpdatedAt propio, antes no le ganaba al precio local.
      mockGetDoc.mockResolvedValue(remoteSnap(
        [{ ...mapleRemote, updatedAt: '2026-12-04T21:19:23.406Z' }],
        '2026-12-04T21:19:23.406Z',
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      const open = db.select().from(productPrices).all()
        .filter(p => p.productId === 'prod-maple' && p.validTo == null)
      expect(open).toHaveLength(1)
      expect(open[0]?.price).toBe(6000)
    })

    it('un precio puesto por una persona no se toca aunque la nube traiga otro sin historial', async () => {
      addMaple()
      addPrice('prod-maple', STORE, 'price-maple-local', '2026-12-09T15:31:00.000Z', 6200)
      mockGetDoc.mockResolvedValue(remoteSnap(
        [{ ...mapleRemote, updatedAt: '2026-12-04T21:19:23.406Z' }],
        '2026-12-04T21:19:23.406Z',
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      const open = db.select().from(productPrices).all()
        .filter(p => p.productId === 'prod-maple' && p.validTo == null)
      expect(open[0]?.price).toBe(6200)
    })
  })

  describe('envase del proveedor y bajas entre PCs', () => {
    function addAceite(updatedAt: string, pack: { label: string | null; contents: number | null } = { label: null, contents: null }): void {
      db.insert(products).values({
        id: 'prod-aceite',
        name: 'Aceite',
        category: 'other',
        unit: 'unit',
        pluNumber: 555,
        active: true,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt,
        purchasePackLabel: pack.label,
        purchasePackContents: pack.contents,
      }).run()
      addPrice('prod-aceite', STORE, 'price-aceite', '2026-10-01T00:00:00.000Z', 10000)
    }

    function aceiteRemote(updatedAt: string, label: string | null, contents: number | null) {
      return {
        productId: 'prod-aceite',
        pluNumber: 555,
        name: 'Aceite',
        category: 'other',
        unit: 'unit',
        price: 10000,
        updatedAt,
        priceUpdatedAt: '2026-10-01T00:00:00.000Z',
        purchasePackLabel: label,
        purchasePackContents: contents,
      }
    }

    function aceiteRow() {
      return db.select().from(products).all().find(r => r.id === 'prod-aceite')
    }

    it('aplica el envase cuando la ficha de la nube es más nueva y no vuelve a publicar', async () => {
      addAceite('2026-10-01T00:00:00.000Z')
      mockGetDoc.mockResolvedValue(remoteSnap(
        [aceiteRemote('2026-12-01T00:00:00.000Z', 'Caja', 12)],
        '2026-12-05T00:00:00.000Z',
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(aceiteRow()?.purchasePackLabel).toBe('Caja')
      expect(aceiteRow()?.purchasePackContents).toBe(12)
      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('borra el envase si en la otra PC lo sacaron', async () => {
      addAceite('2026-10-01T00:00:00.000Z', { label: 'Caja', contents: 12 })
      mockGetDoc.mockResolvedValue(remoteSnap(
        [aceiteRemote('2026-12-01T00:00:00.000Z', null, null)],
        '2026-12-05T00:00:00.000Z',
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(aceiteRow()?.purchasePackLabel).toBeNull()
      expect(aceiteRow()?.purchasePackContents).toBeNull()
    })

    it('con la misma ficha completa el envase que falta, sin pisar uno que ya está', async () => {
      addAceite('2026-12-01T00:00:00.000Z')
      db.insert(products).values({
        id: 'prod-carbon',
        name: 'Carbón chico',
        category: 'other',
        unit: 'unit',
        pluNumber: 551,
        active: true,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        purchasePackLabel: 'Bolsa',
        purchasePackContents: 10,
      }).run()
      addPrice('prod-carbon', STORE, 'price-carbon', '2026-10-01T00:00:00.000Z', 4000)
      mockGetDoc.mockResolvedValue(remoteSnap([
        aceiteRemote('2026-12-01T00:00:00.000Z', 'Caja', 12),
        {
          productId: 'prod-carbon',
          pluNumber: 551,
          name: 'Carbón chico',
          category: 'other',
          unit: 'unit',
          price: 4000,
          updatedAt: '2026-12-01T00:00:00.000Z',
          priceUpdatedAt: '2026-10-01T00:00:00.000Z',
          purchasePackLabel: 'Pallet',
          purchasePackContents: 50,
        },
      ], '2026-12-05T00:00:00.000Z'))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(aceiteRow()?.purchasePackLabel).toBe('Caja')
      expect(aceiteRow()?.purchasePackContents).toBe(12)
      const carbon = db.select().from(products).all().find(r => r.id === 'prod-carbon')
      expect(carbon?.purchasePackLabel).toBe('Bolsa')
      expect(carbon?.purchasePackContents).toBe(10)
    })

    it('un snapshot viejo sin campos de envase no borra el envase local', async () => {
      addAceite('2026-10-01T00:00:00.000Z', { label: 'Caja', contents: 12 })
      const { purchasePackLabel: _l, purchasePackContents: _c, ...sinEnvase } = aceiteRemote('2026-12-01T00:00:00.000Z', null, null)
      mockGetDoc.mockResolvedValue(remoteSnap([sinEnvase], '2026-12-05T00:00:00.000Z'))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(aceiteRow()?.purchasePackLabel).toBe('Caja')
      expect(aceiteRow()?.purchasePackContents).toBe(12)
    })

    it('bajas que solo conoce la nube no hacen resubir el catálogo', async () => {
      addAceite('2026-12-01T00:00:00.000Z')
      db.insert(products).values({
        id: 'prod-baja-local',
        name: 'Producto viejo',
        category: 'other',
        unit: 'unit',
        pluNumber: null,
        active: false,
        createdAt: '2026-10-01T00:00:00.000Z',
      }).run()
      mockGetDoc.mockResolvedValue(remoteSnap(
        [aceiteRemote('2026-12-01T00:00:00.000Z', null, null)],
        '2026-12-05T00:00:00.000Z',
        ['prod-baja-otra-pc', 'prod-baja-local'],
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('una baja nueva de esta PC sí se publica', async () => {
      addAceite('2026-12-01T00:00:00.000Z')
      db.insert(products).values({
        id: 'prod-baja-local',
        name: 'Producto viejo',
        category: 'other',
        unit: 'unit',
        pluNumber: null,
        active: false,
        createdAt: '2026-10-01T00:00:00.000Z',
      }).run()
      mockGetDoc.mockResolvedValue(remoteSnap(
        [aceiteRemote('2026-12-01T00:00:00.000Z', null, null)],
        '2026-12-05T00:00:00.000Z',
        ['prod-baja-otra-pc'],
      ))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    })
  })

  describe('startCatalogSyncListener', () => {
    function snapshotHandler(): (snap: unknown) => Promise<unknown> {
      const call = mockOnSnapshot.mock.calls[0]
      if (!call) throw new Error('onSnapshot no registrado')
      return call[1] as (snap: unknown) => Promise<unknown>
    }

    async function emitSnap(
      productsList: unknown[],
      updatedAt: string,
      deletedProductIds: string[] = [],
    ): Promise<void> {
      await snapshotHandler()(remoteSnap(productsList, updatedAt, deletedProductIds))
    }

    afterEach(() => {
      stopCatalogSyncListener()
    })

    it('registra onSnapshot en licenses/{tenant}/catalog/{storeId}', () => {
      startCatalogSyncListener(TENANT)
      expect(mockOnSnapshot).toHaveBeenCalledTimes(1)
      expect(mockOnSnapshot.mock.calls[0]?.[0]).toEqual({
        path: `licenses/${TENANT}/catalog/${STORE}`,
      })
    })

    it('inserta un producto nuevo desconocido en SQLite', async () => {
      startCatalogSyncListener(TENANT)
      await emitSnap([{
        productId: 'prod-nuevo',
        pluNumber: 7,
        name: 'Matambre',
        category: 'beef_cut',
        unit: 'kg',
        price: 22000,
        updatedAt: '2026-08-20T00:00:00.000Z',
      }], '2026-08-20T00:00:00.000Z')

      const row = db.select().from(products).all().find(r => r.id === 'prod-nuevo')
      expect(row?.name).toBe('Matambre')
      expect(row?.pluNumber).toBe(7)
      expect(row?.active).toBe(true)
    })

    it('snapshot incompleto no borra el producto local y republica el union', async () => {
      db.insert(products).values({
        id: 'prod-local',
        name: 'Vacío',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 2,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      }).run()
      addPrice('prod-local')

      startCatalogSyncListener(TENANT)
      await emitSnap([{
        productId: 'prod-remoto',
        pluNumber: 9,
        name: 'Pollo',
        category: 'poultry',
        unit: 'kg',
        price: 9000,
        updatedAt: '2026-08-20T00:00:00.000Z',
      }], '2026-08-20T00:00:00.000Z')

      const local = db.select().from(products).all().find(r => r.id === 'prod-local')
      expect(local?.active).toBe(true)
      expect(local?.name).toBe('Vacío')
      expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    })

    it('snapshot eco (mismos ids/precios, local ≥ remoto) no llama publishCatalog', async () => {
      db.insert(products).values({
        id: 'prod-a',
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-08-20T12:00:00.000Z',
      }).run()
      addPrice('prod-a', STORE, 'price-a', '2026-08-20T12:00:00.000Z', 18000)

      startCatalogSyncListener(TENANT)
      await emitSnap([{
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 18000,
        updatedAt: '2026-08-20T12:00:00.000Z',
        priceUpdatedAt: '2026-08-20T12:00:00.000Z',
      }], '2026-08-20T12:00:00.000Z')

      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('no pisa identidad local más nueva (products.updatedAt > remoto)', async () => {
      db.insert(products).values({
        id: 'prod-a',
        name: 'Asado local',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-08-28T00:00:00.000Z',
      }).run()
      addPrice('prod-a', STORE, 'price-a', '2026-08-28T00:00:00.000Z', 50000)

      startCatalogSyncListener(TENANT)
      await emitSnap([{
        productId: 'prod-a',
        pluNumber: 1,
        name: 'Asado viejo',
        category: 'beef_cut',
        unit: 'kg',
        price: 10000,
        updatedAt: '2026-08-01T00:00:00.000Z',
        priceUpdatedAt: '2026-08-01T00:00:00.000Z',
      }], '2026-08-01T00:00:00.000Z')

      const row = db.select().from(products).all().find(r => r.id === 'prod-a')
      expect(row?.name).toBe('Asado local')
      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })

    it('aplica precio remoto más nuevo y conserva el local más nuevo', async () => {
      db.insert(products).values([
        {
          id: 'prod-remote-wins',
          name: 'Asado',
          category: 'beef_cut',
          unit: 'kg',
          pluNumber: 1,
          active: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
        },
        {
          id: 'prod-local-wins',
          name: 'Vacío',
          category: 'beef_cut',
          unit: 'kg',
          pluNumber: 2,
          active: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-08-20T00:00:00.000Z',
        },
      ]).run()
      addPrice('prod-remote-wins', STORE, 'price-r', '2026-08-01T00:00:00.000Z', 10000)
      addPrice('prod-local-wins', STORE, 'price-l', '2026-08-20T00:00:00.000Z', 40000)

      startCatalogSyncListener(TENANT)
      await emitSnap([
        {
          productId: 'prod-remote-wins',
          pluNumber: 1,
          name: 'Asado',
          category: 'beef_cut',
          unit: 'kg',
          price: 18000,
          updatedAt: '2026-08-01T00:00:00.000Z',
          priceUpdatedAt: '2026-08-25T00:00:00.000Z',
        },
        {
          productId: 'prod-local-wins',
          pluNumber: 2,
          name: 'Vacío',
          category: 'beef_cut',
          unit: 'kg',
          price: 9000,
          updatedAt: '2026-08-20T00:00:00.000Z',
          priceUpdatedAt: '2026-08-01T00:00:00.000Z',
        },
      ], '2026-08-25T00:00:00.000Z')

      const precioRemoto = db.select().from(productPrices).all()
        .find(r => r.productId === 'prod-remote-wins' && r.validTo == null)
      const precioLocal = db.select().from(productPrices).all()
        .find(r => r.productId === 'prod-local-wins' && r.validTo == null)
      expect(precioRemoto?.price).toBe(18000)
      expect(precioLocal?.price).toBe(40000)
    })

    it('deletedProductIds desactiva el producto local y libera el PLU', async () => {
      db.insert(products).values({
        id: 'prod-b',
        name: 'Vacío',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 2,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      }).run()
      addPrice('prod-b')

      startCatalogSyncListener(TENANT)
      await emitSnap([], '2026-08-20T00:00:00.000Z', ['prod-b'])

      const b = db.select().from(products).all().find(r => r.id === 'prod-b')
      expect(b?.active).toBe(false)
      expect(b?.pluNumber).toBeNull()
    })

    it('stopCatalogSyncListener llama unsubscribe y el segundo start no duplica', () => {
      const unsub = vi.fn()
      mockOnSnapshot.mockReturnValue(unsub)

      startCatalogSyncListener(TENANT)
      startCatalogSyncListener(TENANT)
      expect(mockOnSnapshot).toHaveBeenCalledTimes(1)

      stopCatalogSyncListener()
      expect(unsub).toHaveBeenCalledTimes(1)

      mockOnSnapshot.mockClear()
      mockOnSnapshot.mockReturnValue(vi.fn())
      startCatalogSyncListener(TENANT)
      expect(mockOnSnapshot).toHaveBeenCalledTimes(1)
    })

    it('isFirebaseAvailable() === false no registra listener', () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(false)
      startCatalogSyncListener(TENANT)
      expect(mockOnSnapshot).not.toHaveBeenCalled()
    })

    it('tras merge con applied > 0 llama notifyRenderer', async () => {
      startCatalogSyncListener(TENANT)
      await emitSnap([{
        productId: 'prod-aviso',
        pluNumber: 11,
        name: 'Bondiola',
        category: 'pork',
        unit: 'kg',
        price: 15000,
        updatedAt: '2026-08-20T00:00:00.000Z',
      }], '2026-08-20T00:00:00.000Z')

      expect(mockNotifyRenderer).toHaveBeenCalledWith('ipc:catalog-sync-updated', { storeId: STORE })
    })

    describe('vínculo oferta → corte', () => {
      function seedAsadoPair(linked: boolean): void {
        db.insert(products).values([
          {
            id: 'base',
            name: 'Asado',
            category: 'beef_cut',
            unit: 'kg',
            pluNumber: 1,
            active: true,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'offer',
            name: 'Asado x2kg',
            category: 'beef_cut',
            unit: 'kg',
            pluNumber: 301,
            baseProductId: linked ? 'base' : null,
            active: true,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ]).run()
        addPrice('base')
        addPrice('offer')
      }

      /** Mismos nombres y precios que esta PC: solo cambia el vínculo. */
      function asadoPairRemote(offerBase: string | null): unknown[] {
        return [
          { productId: 'base', pluNumber: 1, name: 'Asado', category: 'beef_cut', unit: 'kg', price: 1000, baseProductId: null },
          { productId: 'offer', pluNumber: 301, name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', price: 1000, baseProductId: offerBase },
        ]
      }

      it('un catálogo con el vínculo vacío no borra el de esta PC ni republica', async () => {
        seedAsadoPair(true)
        startCatalogSyncListener(TENANT)
        await emitSnap(asadoPairRemote(null), '2026-11-23T12:00:00.000Z')

        expect(db.select().from(products).all().find(row => row.id === 'offer')?.baseProductId).toBe('base')
        expect(mockPublishCatalog).not.toHaveBeenCalled()
        expect(mockNotifyRenderer).not.toHaveBeenCalled()
      })

      it('avisa a la pantalla cuando llega un vínculo', async () => {
        seedAsadoPair(false)
        startCatalogSyncListener(TENANT)
        await emitSnap(asadoPairRemote('base'), '2026-12-11T12:00:00.000Z')

        expect(db.select().from(products).all().find(row => row.id === 'offer')?.baseProductId).toBe('base')
        expect(mockNotifyRenderer).toHaveBeenCalledWith('ipc:catalog-sync-updated', { storeId: STORE })
        expect(mockPublishCatalog).not.toHaveBeenCalled()
      })
    })
  })

  it('acepta un enlace de corte y rechaza un payload malformado', () => {
    expect(remoteBaseProductIdSchema.safeParse('prod-asado').success).toBe(true)
    expect(remoteBaseProductIdSchema.safeParse(null).success).toBe(true)
    expect(readRemoteBaseProductId({ baseProductId: '  prod-asado  ' })).toBe('prod-asado')
    expect(readRemoteBaseProductId({ name: 'Asado' })).toBeUndefined()

    expect(remoteBaseProductIdSchema.safeParse(301).success).toBe(false)
    expect(remoteBaseProductIdSchema.safeParse('').success).toBe(false)
    expect(readRemoteBaseProductId({ productId: 'offer', baseProductId: 301 })).toBeUndefined()

    expect(parseRemoteCutLinks([
      { productId: 'offer', baseProductId: 'base' },
      { productId: 'base', baseProductId: null },
      { productId: 'old' },
      { productId: 'bad', baseProductId: 1 },
      { baseProductId: 'base' },
      null,
    ])).toEqual([{ productId: 'offer', baseProductId: 'base' }])
    expect(parseRemoteCutLinks(undefined)).toEqual([])
  })

  it('persiste el enlace aunque la oferta llegue antes que el corte', async () => {
    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'offer',
        pluNumber: 301,
        name: 'Asado x2kg',
        category: 'beef_cut',
        unit: 'kg',
        price: 15000,
        baseProductId: 'base',
      },
      {
        productId: 'base',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 20000,
        baseProductId: null,
      },
    ], '2026-08-01T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const rows = db.select().from(products).all()
    expect(rows.find(row => row.id === 'offer')?.baseProductId).toBe('base')
    expect(rows.find(row => row.id === 'base')?.baseProductId).toBeNull()
  })

  it('no pisa un enlace local si el snapshot viejo no trae el campo', async () => {
    db.insert(products).values([
      {
        id: 'base',
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'offer',
        name: 'Asado x2kg',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 301,
        baseProductId: 'base',
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]).run()
    addPrice('offer')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'offer',
        pluNumber: 301,
        name: 'Asado oferta',
        category: 'beef_cut',
        unit: 'kg',
        price: 15000,
        updatedAt: '2026-08-20T01:00:00.000Z',
      },
    ], '2026-08-20T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const offer = db.select().from(products).all().find(row => row.id === 'offer')
    expect(offer?.name).toBe('Asado oferta')
    expect(offer?.baseProductId).toBe('base')
  })

  it('aplica el enlace remoto aunque la ficha local sea más nueva', async () => {
    db.insert(products).values([
      {
        id: 'base',
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'offer',
        name: 'Nombre local',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 301,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
      },
    ]).run()
    addPrice('offer')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'offer',
        pluNumber: 301,
        name: 'Nombre remoto',
        category: 'beef_cut',
        unit: 'kg',
        price: 15000,
        updatedAt: '2026-08-01T00:00:00.000Z',
        baseProductId: 'base',
      },
    ], '2026-08-01T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const offer = db.select().from(products).all().find(row => row.id === 'offer')
    expect(offer?.name).toBe('Nombre local')
    expect(offer?.baseProductId).toBe('base')
  })

  it('no guarda una cadena ni un baseProductId que no es texto', async () => {
    db.insert(products).values([
      {
        id: 'loose',
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'mid',
        name: 'Asado x2kg',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 301,
        baseProductId: 'loose',
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'offer',
        name: 'Otra oferta',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 302,
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]).run()
    addPrice('offer')

    mockGetDoc.mockResolvedValue(remoteSnap([
      {
        productId: 'offer',
        pluNumber: 302,
        name: 'Otra oferta',
        category: 'beef_cut',
        unit: 'kg',
        price: 15000,
        updatedAt: '2026-08-01T00:00:00.000Z',
        baseProductId: 'mid',
      },
      {
        productId: 'loose',
        pluNumber: 1,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        price: 20000,
        baseProductId: 1,
      },
    ], '2026-08-01T00:00:00.000Z'))

    await syncCatalogWithFirestore(TENANT, STORE)

    const rows = db.select().from(products).all()
    expect(rows.find(row => row.id === 'offer')?.baseProductId).toBeNull()
    expect(rows.find(row => row.id === 'mid')?.baseProductId).toBe('loose')
    expect(rows.find(row => row.id === 'loose')?.baseProductId).toBeNull()
  })

  describe('vínculos oferta → corte en una PC instalada de cero', () => {
    /** Base recién migrada + lista de fábrica + local sembrado, como al abrir la app la primera vez. */
    function freshInstall(): void {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      seedCatalogOntoStore({ storeId: STORE, createdByUserId: ensureCatalogSeedUser() })
    }

    /** [PLU de la oferta, PLU del corte] de cada vínculo activo. */
    function linkedPlus(): Array<[number | null, number | null]> {
      const rows = db.select().from(products).all()
      const pluById = new Map(rows.map(row => [row.id, row.pluNumber]))
      return rows
        .filter(row => row.active && row.baseProductId != null)
        .map(row => [row.pluNumber, pluById.get(row.baseProductId as string) ?? null])
    }

    it('la migración sola no deja vínculos; al abrir se reponen y una nube con vínculos vacíos no los borra', async () => {
      freshInstall()
      expect(linkedPlus()).toHaveLength(0)

      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG }).linked).toBe(35)
      // La nube como quedó el 23/11: todos los productos con el vínculo vacío.
      const cloud = buildPublishedCatalog(STORE).products.map(p => ({ ...p, baseProductId: null }))
      mockGetDoc.mockResolvedValue(remoteSnap(cloud, '2026-11-23T12:00:00.000Z'))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(linkedPlus()).toHaveLength(35)
      expect(linkedPlus()).toContainEqual([301, 1])
      expect(linkedPlus()).toContainEqual([411, 151])
      // Lo único distinto de la nube son los vínculos: esta PC los vuelve a subir.
      expect(mockPublishCatalog).toHaveBeenCalledWith(TENANT, STORE, { archive: false })
    })

    it('sin vínculos propios, toma los de la nube y no republica', async () => {
      freshInstall()
      const cloud = buildPublishedCatalog(STORE).products.map(p =>
        p.pluNumber === 301 ? { ...p, baseProductId: productIdForPlu(1) } : p)
      mockGetDoc.mockResolvedValue(remoteSnap(cloud, '2026-12-11T12:00:00.000Z'))

      await syncCatalogWithFirestore(TENANT, STORE)

      expect(linkedPlus()).toEqual([[301, 1]])
      expect(mockPublishCatalog).not.toHaveBeenCalled()
    })
  })
})
