/**
 * Tests de publicación de catálogo: omite vacío, archiva snapshot previo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, products, productPrices, storeProducts, catalogAuditEvents } from '../../db/schema'

const { mockGetDoc, mockSetDoc, mockGetDocs, mockDeleteDoc } = vi.hoisted(() => ({
  mockGetDoc: vi.fn(),
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockGetDocs: vi.fn(),
  mockDeleteDoc: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: (...args: unknown[]) => ({ path: args.join('/'), id: String(args[args.length - 1]) }),
  collection: (...args: unknown[]) => ({ path: args.join('/') }),
  setDoc: mockSetDoc,
  getDoc: mockGetDoc,
  getDocs: mockGetDocs,
  query: (...args: unknown[]) => args[0],
  orderBy: vi.fn(),
  deleteDoc: mockDeleteDoc,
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
import { CATALOG_SEED_VALID_FROM } from '../../db/seedStoreCatalog'
import { publishCatalog, restoreCatalogRevision, scheduleCatalogPublish, CATALOG_PUBLISH_DEBOUNCE_MS, clearScheduledCatalogPublishes } from '../catalogPublish'

const TENANT = 'test-tenant'
const STORE = 'store-001'

describe('catalogPublish', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    mockSetDoc.mockResolvedValue(undefined)
    mockGetDocs.mockResolvedValue({ docs: [] })
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => undefined })
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)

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

  afterEach(() => {
    clearScheduledCatalogPublishes()
    vi.useRealTimers()
  })

  it('omite publicación si no hay productos con PLU y precio', async () => {
    await publishCatalog(TENANT, STORE)
    expect(mockSetDoc).not.toHaveBeenCalled()
  })

  it('publica y archiva el snapshot anterior', async () => {
    const now = new Date().toISOString()
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: now,
    }).run()
    db.insert(productPrices).values({
      id: 'price-a',
      productId: 'prod-a',
      storeId: STORE,
      price: 18000,
      validFrom: '2020-01-01T00:00:00.000Z',
      validTo: null,
      createdBy: 'user-001',
    }).run()

    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        products: [{ productId: 'old', pluNumber: 1, name: 'Viejo', category: 'beef_cut', unit: 'kg', price: 1 }],
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    })

    await publishCatalog(TENANT, STORE)

    expect(mockSetDoc).toHaveBeenCalled()
    const payloads = mockSetDoc.mock.calls.map(c => c[1] as { productCount?: number; products?: unknown[] })
    expect(payloads.some(p => p.productCount === 1)).toBe(true)
    expect(payloads.some(p => Array.isArray(p.products) && p.products.length === 1 && 'updatedAt' in p && !('archivedAt' in p))).toBe(true)
  })

  describe('«Otros» (PLU 999)', () => {
    const OTROS = '00000000-0000-0000-0002-000000000999'

    beforeEach(() => {
      db.insert(products).values([
        { id: 'prod-a', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: '2026-01-01T00:00:00.000Z' },
        { id: OTROS, name: 'Otros', category: 'other', unit: 'unit', pluNumber: 999, active: true, createdAt: '2026-10-08T19:27:28.494Z' },
      ]).run()
    })

    function publishedProducts() {
      return mockSetDoc.mock.calls
        .map(c => c[1] as { products?: Array<{ productId: string; price: number; priceUpdatedAt: string }>; archivedAt?: string })
        .find(p => Array.isArray(p.products) && !('archivedAt' in p))?.products ?? []
    }

    it('va con $0 en un local donde no tiene precio, con la fecha de la lista de fábrica', async () => {
      db.insert(productPrices).values({
        id: 'price-a', productId: 'prod-a', storeId: STORE, price: 18000,
        validFrom: '2026-08-10T00:00:00.000Z', validTo: null, createdBy: 'user-001',
      }).run()

      await publishCatalog(TENANT, STORE)

      const otros = publishedProducts().find(p => p.productId === OTROS)
      expect(otros).toMatchObject({ price: 0, priceUpdatedAt: CATALOG_SEED_VALID_FROM })
    })

    it('con precio en el local, va con ese precio', async () => {
      db.insert(productPrices).values([
        { id: 'price-a', productId: 'prod-a', storeId: STORE, price: 18000, validFrom: '2026-08-10T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
        { id: 'price-otros', productId: OTROS, storeId: STORE, price: 500, validFrom: '2026-10-08T19:30:00.000Z', validTo: null, createdBy: 'user-001' },
      ]).run()

      await publishCatalog(TENANT, STORE)

      expect(publishedProducts().find(p => p.productId === OTROS)).toMatchObject({ price: 500 })
    })

    it('un local sin ningún precio no publica un catálogo con «Otros» solo', async () => {
      await publishCatalog(TENANT, STORE)
      expect(mockSetDoc).not.toHaveBeenCalled()
    })
  })

  it('publica updatedAt de ficha y priceUpdatedAt por ítem, no el sello del documento', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-16T02:00:00.000Z',
    }).run()
    db.insert(productPrices).values({
      id: 'price-a',
      productId: 'prod-a',
      storeId: STORE,
      price: 18000,
      validFrom: '2026-08-10T00:00:00.000Z',
      validTo: null,
      createdBy: 'user-001',
    }).run()

    await publishCatalog(TENANT, STORE)

    const catalogPayload = mockSetDoc.mock.calls
      .map(c => c[1] as { products?: Array<{ updatedAt?: string; priceUpdatedAt?: string }>; updatedAt?: string; archivedAt?: string })
      .find(p => Array.isArray(p.products) && !('archivedAt' in p))
    expect(catalogPayload).toBeDefined()
    expect(catalogPayload!.products![0]?.updatedAt).toBe('2026-08-16T02:00:00.000Z')
    expect(catalogPayload!.products![0]?.priceUpdatedAt).toBe('2026-08-10T00:00:00.000Z')
    expect(catalogPayload!.updatedAt).not.toBe('2026-08-16T02:00:00.000Z')
  })

  it('publica available=false si el producto está oculto en ese local', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Carbón',
      category: 'other',
      unit: 'unit',
      pluNumber: 600,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }).run()
    db.insert(productPrices).values({
      id: 'price-a',
      productId: 'prod-a',
      storeId: STORE,
      price: 1500,
      validFrom: '2026-01-01T00:00:00.000Z',
      validTo: null,
      createdBy: 'user-001',
    }).run()
    db.insert(storeProducts).values({ storeId: STORE, productId: 'prod-a', available: false }).run()

    await publishCatalog(TENANT, STORE)

    const catalogPayload = mockSetDoc.mock.calls
      .map(c => c[1] as { products?: Array<{ available?: boolean }>; archivedAt?: string })
      .find(p => Array.isArray(p.products) && !('archivedAt' in p))
    expect(catalogPayload?.products?.[0]?.available).toBe(false)
  })

  it('publica el enlace al corte suelto', async () => {
    const now = '2026-01-01T00:00:00.000Z'
    db.insert(products).values([
      {
        id: 'asado',
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: now,
      },
      {
        id: 'pack',
        name: 'Asado x2kg',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 301,
        baseProductId: 'asado',
        active: true,
        createdAt: now,
      },
    ]).run()
    for (const productId of ['asado', 'pack']) {
      db.insert(productPrices).values({
        id: `price-${productId}`,
        productId,
        storeId: STORE,
        price: productId === 'asado' ? 20000 : 15000,
        validFrom: '2020-01-01T00:00:00.000Z',
        validTo: null,
        createdBy: 'user-001',
      }).run()
    }

    await publishCatalog(TENANT, STORE)

    const catalogPayload = mockSetDoc.mock.calls
      .map(c => c[1] as { products?: Array<{ productId: string; baseProductId?: string }>; archivedAt?: string })
      .find(p => Array.isArray(p.products) && !('archivedAt' in p))
    // Sin vínculo, el campo no viaja: la 0.7.11 borraba su vínculo al recibirlo vacío.
    expect(catalogPayload?.products?.find(row => row.productId === 'asado')).not.toHaveProperty('baseProductId')
    expect(catalogPayload?.products?.find(row => row.productId === 'pack')?.baseProductId).toBe('asado')
  })

  it('incluye auditoría y historial de precios con el nombre de quien cambió', async () => {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Prueba 1',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 555,
      active: true,
      createdAt: '2026-09-02T03:37:00.000Z',
      updatedAt: '2026-09-02T03:37:00.000Z',
    }).run()
    db.insert(productPrices).values([
      {
        id: 'price-old',
        productId: 'prod-a',
        storeId: STORE,
        price: 55555,
        validFrom: '2026-09-02T03:37:00.000Z',
        validTo: '2026-09-02T03:40:00.000Z',
        createdBy: 'user-001',
      },
      {
        id: 'price-new',
        productId: 'prod-a',
        storeId: STORE,
        price: 55556,
        validFrom: '2026-09-02T03:40:00.000Z',
        validTo: null,
        createdBy: 'user-001',
      },
    ]).run()
    db.insert(catalogAuditEvents).values({
      id: 'audit-1',
      productId: 'prod-a',
      storeId: null,
      action: 'create',
      actorUserId: 'user-001',
      summary: 'Alta: Prueba 1 (555)',
      createdAt: '2026-09-02T03:37:00.000Z',
    }).run()

    await publishCatalog(TENANT, STORE)

    const catalogPayload = mockSetDoc.mock.calls
      .map(c => c[1] as {
        products?: unknown[]
        archivedAt?: string
        auditEvents?: Array<{ summary: string; actorName: string }>
        priceHistory?: Array<{ id: string; createdByName: string; price: number }>
      })
      .find(p => Array.isArray(p.products) && !('archivedAt' in p))

    expect(catalogPayload?.auditEvents).toEqual([
      expect.objectContaining({ summary: 'Alta: Prueba 1 (555)', actorName: 'Cajera' }),
    ])
    expect(catalogPayload?.priceHistory).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'price-new', price: 55556, createdByName: 'Cajera' }),
      expect.objectContaining({ id: 'price-old', price: 55555, createdByName: 'Cajera' }),
    ]))
  })

  it('al restaurar pisa timestamps, marca restoredAt y no copia el historial viejo', async () => {
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          products: [{
            productId: 'prod-a',
            pluNumber: 1,
            name: 'Asado',
            category: 'beef_cut',
            unit: 'kg',
            price: 18000,
            updatedAt: '2026-08-01T00:00:00.000Z',
            priceUpdatedAt: '2026-08-01T00:00:00.000Z',
          }],
          deletedProductIds: [],
          priceHistory: [{ id: 'old-hist', productId: 'prod-a', price: 18000 }],
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          products: [{ productId: 'prod-a', pluNumber: 1, name: 'Asado', category: 'beef_cut', unit: 'kg', price: 99999 }],
          updatedAt: '2026-09-02T00:00:00.000Z',
        }),
      })

    const result = await restoreCatalogRevision(TENANT, STORE, 'rev-1')
    expect(result.productCount).toBe(1)

    const live = mockSetDoc.mock.calls
      .map(c => c[1] as {
        products?: Array<{ price: number; priceUpdatedAt?: string }>
        restoredAt?: string
        priceHistory?: unknown[]
        archivedAt?: string
      })
      .find(p => Array.isArray(p.products) && !('archivedAt' in p) && p.restoredAt)

    expect(live?.products?.[0]?.price).toBe(18000)
    expect(live?.restoredAt).toBeTruthy()
    expect(live?.priceHistory).toEqual([])
    expect(live?.products?.[0]?.priceUpdatedAt).toBe(live?.restoredAt)
  })

  function seedPricedProduct() {
    db.insert(products).values({
      id: 'prod-a',
      name: 'Asado',
      category: 'beef_cut',
      unit: 'kg',
      pluNumber: 1,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }).run()
    db.insert(productPrices).values({
      id: 'price-a',
      productId: 'prod-a',
      storeId: STORE,
      price: 18000,
      validFrom: '2026-01-01T00:00:00.000Z',
      validTo: null,
      createdBy: 'user-001',
    }).run()
  }

  it('no publica ni archiva si el catálogo remoto ya tiene los mismos precios', async () => {
    seedPricedProduct()
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        products: [{
          productId: 'prod-a',
          pluNumber: 1,
          name: 'Asado',
          category: 'beef_cut',
          unit: 'kg',
          price: 18000,
          available: true,
        }],
        deletedProductIds: [],
      }),
    })

    await publishCatalog(TENANT, STORE)
    expect(mockSetDoc).not.toHaveBeenCalled()
  })

  it('tres schedule seguidos publican una sola vez después del debounce', async () => {
    vi.useFakeTimers()
    seedPricedProduct()
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => undefined })

    scheduleCatalogPublish(TENANT, STORE)
    scheduleCatalogPublish(TENANT, STORE)
    scheduleCatalogPublish(TENANT, STORE)
    expect(mockSetDoc).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(CATALOG_PUBLISH_DEBOUNCE_MS)
    for (let i = 0; i < 8; i++) await Promise.resolve()
    vi.useRealTimers()

    const liveWrites = mockSetDoc.mock.calls
      .map(c => c[1] as { products?: unknown[]; archivedAt?: string })
      .filter(p => Array.isArray(p.products) && !('archivedAt' in p))
    expect(liveWrites).toHaveLength(1)
  })

  it('con archive:false actualiza el catálogo vivo y no crea revisión', async () => {
    seedPricedProduct()
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        products: [{ productId: 'old', pluNumber: 1, name: 'Viejo', category: 'beef_cut', unit: 'kg', price: 1 }],
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    })

    await publishCatalog(TENANT, STORE, { archive: false })

    const payloads = mockSetDoc.mock.calls.map(c => c[1] as {
      productCount?: number
      products?: unknown[]
      archivedAt?: string
    })
    expect(payloads.some(p => typeof p.productCount === 'number')).toBe(false)
    expect(payloads.some(p => Array.isArray(p.products) && !('archivedAt' in p))).toBe(true)
  })

  describe('bajas que ya estaban en la nube', () => {
    function seedOne(): void {
      db.insert(products).values([
        { id: 'prod-aceite', name: 'Aceite', category: 'other', unit: 'unit', pluNumber: 555, active: true, createdAt: '2026-10-01T00:00:00.000Z' },
        { id: 'prod-baja-local', name: 'Viejo', category: 'other', unit: 'unit', pluNumber: null, active: false, createdAt: '2026-10-01T00:00:00.000Z' },
        { id: 'prod-reactivado', name: 'Vuelve', category: 'other', unit: 'unit', pluNumber: 556, active: true, createdAt: '2026-10-01T00:00:00.000Z' },
      ]).run()
      db.insert(productPrices).values([
        { id: 'price-aceite', productId: 'prod-aceite', storeId: STORE, price: 10000, validFrom: '2026-10-01T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
        { id: 'price-vuelve', productId: 'prod-reactivado', storeId: STORE, price: 2000, validFrom: '2026-10-01T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
      ]).run()
    }

    function publishedDeleted(): string[] | undefined {
      const payload = mockSetDoc.mock.calls
        .map(c => c[1] as { deletedProductIds?: string[]; archivedAt?: string })
        .find(p => Array.isArray(p.deletedProductIds) && !('archivedAt' in p))
      return payload?.deletedProductIds
    }

    it('publica las bajas de esta PC y conserva las de la nube, salvo las que acá están activas', async () => {
      seedOne()
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({
          products: [{ productId: 'prod-aceite', pluNumber: 555, name: 'Aceite', category: 'other', unit: 'unit', price: 9000 }],
          deletedProductIds: ['prod-baja-otra-pc', 'prod-reactivado'],
          updatedAt: '2026-12-01T00:00:00.000Z',
        }),
      })

      await publishCatalog(TENANT, STORE, { archive: false })

      expect(publishedDeleted()).toEqual(['prod-baja-local', 'prod-baja-otra-pc'])
    })
  })

  describe('copia atrasada de un local', () => {
    function seedStaleCopy(): void {
      db.insert(products).values([
        { id: 'prod-maple', name: 'Maple', category: 'other', unit: 'unit', pluNumber: 260, active: true, createdAt: '2026-10-01T00:00:00.000Z' },
        { id: 'prod-nuevo', name: 'Nuevo', category: 'other', unit: 'unit', pluNumber: 900, active: true, createdAt: '2026-12-09T00:00:00.000Z' },
      ]).run()
      db.insert(productPrices).values([
        { id: 'price-maple-viejo', productId: 'prod-maple', storeId: STORE, price: 5500, validFrom: '2026-10-08T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
        { id: 'price-nuevo', productId: 'prod-nuevo', storeId: STORE, price: 100, validFrom: '2026-12-09T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
      ]).run()
    }

    const cloudHistory = [
      { id: 'price-maple-viejo', productId: 'prod-maple', price: 5500, validFrom: '2026-10-08T00:00:00.000Z', validTo: '2026-11-23T14:12:40.218Z', createdBy: 'user-001', createdByName: 'Cajera' },
      { id: 'price-maple-nube', productId: 'prod-maple', price: 6000, validFrom: '2026-11-23T14:12:40.218Z', validTo: null, createdBy: 'admin-uid', createdByName: 'Admin Prueba' },
    ]

    function publishedProducts(): Array<{ productId: string; price: number }> {
      const payload = mockSetDoc.mock.calls
        .map(c => c[1] as { products?: Array<{ productId: string; price: number }>; archivedAt?: string })
        .find(p => Array.isArray(p.products) && !('archivedAt' in p))
      return payload?.products ?? []
    }

    it('suma el precio más nuevo de la nube antes de publicar y no sube el viejo', async () => {
      seedStaleCopy()
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({
          products: [{ productId: 'prod-maple', pluNumber: 260, name: 'Maple', category: 'other', unit: 'unit', price: 6000 }],
          updatedAt: '2026-11-23T14:12:40.218Z',
          priceHistory: cloudHistory,
        }),
      })

      await publishCatalog(TENANT, STORE, { archive: false })

      const published = publishedProducts()
      expect(published.find(p => p.productId === 'prod-maple')?.price).toBe(6000)
      expect(published.find(p => p.productId === 'prod-nuevo')?.price).toBe(100)
      const open = db.select().from(productPrices).all()
        .filter(p => p.productId === 'prod-maple' && p.validTo == null)
      expect(open).toHaveLength(1)
      expect(open[0]?.price).toBe(6000)
    })

    it('un restore en la nube no se mezcla: se respeta la copia local', async () => {
      seedStaleCopy()
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({
          products: [{ productId: 'prod-maple', pluNumber: 260, name: 'Maple', category: 'other', unit: 'unit', price: 6000 }],
          updatedAt: '2026-11-23T14:12:40.218Z',
          restoredAt: '2026-11-23T14:12:40.218Z',
          priceHistory: cloudHistory,
        }),
      })

      await publishCatalog(TENANT, STORE, { archive: false })

      expect(publishedProducts().find(p => p.productId === 'prod-maple')?.price).toBe(5500)
    })
  })

  describe('vínculos oferta → corte', () => {
    function seedAsadoPair(linked: boolean): void {
      db.insert(products).values([
        { id: 'asado', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: '2026-10-01T00:00:00.000Z' },
        { id: 'pack', name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', pluNumber: 301, baseProductId: linked ? 'asado' : null, active: true, createdAt: '2026-10-01T00:00:00.000Z' },
      ]).run()
      db.insert(productPrices).values([
        { id: 'price-asado', productId: 'asado', storeId: STORE, price: 20000, validFrom: '2026-10-08T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
        { id: 'price-pack', productId: 'pack', storeId: STORE, price: 15000, validFrom: '2026-10-08T00:00:00.000Z', validTo: null, createdBy: 'user-001' },
      ]).run()
    }

    function cloudWithPackBase(baseProductId: string | null) {
      return {
        exists: () => true,
        data: () => ({
          products: [
            { productId: 'asado', pluNumber: 1, name: 'Asado', category: 'beef_cut', unit: 'kg', price: 20000, baseProductId: null },
            { productId: 'pack', pluNumber: 301, name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', price: 15000, baseProductId },
          ],
          updatedAt: '2026-11-23T14:12:40.218Z',
        }),
      }
    }

    function publishedBase(productId: string): string | undefined {
      const payload = mockSetDoc.mock.calls
        .map(c => c[1] as { products?: Array<{ productId: string; baseProductId?: string }>; archivedAt?: string })
        .find(p => Array.isArray(p.products) && !('archivedAt' in p))
      return payload?.products?.find(p => p.productId === productId)?.baseProductId
    }

    it('una PC sin vínculos no se los borra a la nube: los toma antes de publicar', async () => {
      seedAsadoPair(false)
      // Un cambio de esta PC que sí hay que subir: el asado subió de precio.
      db.update(productPrices).set({ price: 22000 }).where(eq(productPrices.id, 'price-asado')).run()
      mockGetDoc.mockResolvedValue(cloudWithPackBase('asado'))

      await publishCatalog(TENANT, STORE, { archive: false })

      expect(publishedBase('pack')).toBe('asado')
      expect(db.select().from(products).all().find(p => p.id === 'pack')?.baseProductId).toBe('asado')
    })

    it('si solo le faltaban los vínculos, los toma y no vuelve a publicar', async () => {
      seedAsadoPair(false)
      mockGetDoc.mockResolvedValue(cloudWithPackBase('asado'))

      await publishCatalog(TENANT, STORE, { archive: false })

      expect(mockSetDoc).not.toHaveBeenCalled()
      expect(db.select().from(products).all().find(p => p.id === 'pack')?.baseProductId).toBe('asado')
    })

    it('una PC con vínculos los vuelve a subir sobre una nube que los tiene vacíos', async () => {
      seedAsadoPair(true)
      mockGetDoc.mockResolvedValue(cloudWithPackBase(null))

      await publishCatalog(TENANT, STORE, { archive: false })

      expect(publishedBase('pack')).toBe('asado')
      expect(publishedBase('asado')).toBeUndefined()
    })
  })
})
