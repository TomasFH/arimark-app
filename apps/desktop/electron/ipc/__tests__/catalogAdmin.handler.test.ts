import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, products, productPrices, storeProducts, catalogAuditEvents } from '../../db/schema'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))

vi.mock('../../licensing/catalogPublish', () => ({
  publishCatalog: vi.fn().mockResolvedValue(undefined),
  publishCatalogForAllStores: vi.fn().mockResolvedValue(undefined),
  scheduleCatalogPublish: vi.fn(),
  scheduleCatalogPublishForAllStores: vi.fn(),
  listCatalogRevisions: vi.fn().mockResolvedValue([]),
  restoreCatalogRevision: vi.fn().mockResolvedValue({ productCount: 1 }),
}))

vi.mock('../../licensing/catalogSync', () => ({
  pullCatalogFromFirestore: vi.fn().mockResolvedValue(undefined),
  syncCatalogWithFirestore: vi.fn().mockResolvedValue(undefined),
  syncAllStoreCatalogs: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn().mockReturnValue({ tenant_id: 'TEST-KEY' }),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import {
  publishCatalog,
  scheduleCatalogPublish,
  scheduleCatalogPublishForAllStores,
  listCatalogRevisions,
  restoreCatalogRevision,
} from '../../licensing/catalogPublish'
import { registerCatalogAdminHandlers } from '../catalogAdmin.handler'
import { pullCatalogFromFirestore } from '../../licensing/catalogSync'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const STORE_A = '00000000-0000-0000-0000-000000000001'
const STORE_B = '00000000-0000-0000-0000-000000000002'
const PRODUCT_ID = '11111111-1111-1111-1111-111111111111'
const USER_ID = 'aaaa0000-0000-0000-0000-000000000000'
const ADMIN_ID = 'bbbb0000-0000-0000-0000-000000000000'
const OTHER_PRODUCT_ID = '22222222-2222-2222-2222-222222222222'

const CASHIER_SESSION = {
  userId: USER_ID,
  storeId: STORE_A,
  role: 'cashier' as const,
  shiftId: 'shift-001',
}

const ADMIN_SESSION = {
  userId: ADMIN_ID,
  storeId: STORE_A,
  role: 'admin' as const,
  shiftId: null,
}

describe('catalogAdmin.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    const now = '2026-01-15T12:00:00.000Z'

    db.insert(stores).values([
      { id: STORE_A, name: 'Local A', createdAt: now },
      { id: STORE_B, name: 'Local B', createdAt: now },
    ]).run()
    db.insert(users).values([
      {
        id: USER_ID,
        name: 'Cajera Test',
        storeId: STORE_A,
        role: 'cashier',
        active: true,
        createdAt: now,
      },
      {
        id: ADMIN_ID,
        name: 'Admin Test',
        storeId: STORE_A,
        role: 'cashier',
        active: true,
        createdAt: now,
      },
    ]).run()
    db.insert(products).values([
      {
        id: PRODUCT_ID,
        name: 'Asado',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 1,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: OTHER_PRODUCT_ID,
        name: 'Sin PLU',
        category: 'other',
        unit: 'unit',
        pluNumber: null,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ]).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(CASHIER_SESSION as ReturnType<typeof getActiveSession>)
    registerCatalogAdminHandlers()
  })

  // ---- GET_STORES ----
  describe('GET_STORES', () => {
    it('retorna lista de locales', () => {
      const result = getHandler('ipc:get-stores')({}) as { ok: boolean; data: { id: string }[] }
      expect(result.ok).toBe(true)
      expect(result.data.map(s => s.id).sort()).toEqual([STORE_A, STORE_B].sort())
    })

    it('retorna DB_ERROR si falla', () => {
      vi.mocked(getDb).mockImplementation(() => { throw new Error('db fail') })
      const result = getHandler('ipc:get-stores')({}) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_ERROR')
    })
  })

  // ---- GET_ALL_PRODUCTS ----
  describe('GET_ALL_PRODUCTS', () => {
    it('retorna productos con precio y disponibilidad', () => {
      db.insert(productPrices).values({
        id: 'price-1',
        productId: PRODUCT_ID,
        storeId: STORE_A,
        price: 18000,
        validFrom: '2026-01-01T00:00:00.000Z',
        validTo: null,
        createdBy: USER_ID,
      }).run()

      const result = getHandler('ipc:get-all-products')({}, STORE_A) as {
        ok: boolean
        data: { id: string; price: number | null; available: boolean }[]
      }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(2)
      const asado = result.data.find(p => p.id === PRODUCT_ID)
      expect(asado?.price).toBe(18000)
      expect(asado?.available).toBe(true)
      expect(asado).toMatchObject({ baseProductId: null })
    })

    it('devuelve el enlace al corte suelto', () => {
      db.insert(products).values({
        id: 'offer-301',
        name: 'Asado x2kg',
        category: 'beef_cut',
        unit: 'kg',
        pluNumber: 301,
        baseProductId: PRODUCT_ID,
        active: true,
        createdAt: '2026-01-15T12:00:00.000Z',
      }).run()

      const result = getHandler('ipc:get-all-products')({}, STORE_A) as {
        ok: boolean
        data: Array<{ id: string; baseProductId: string | null }>
      }
      expect(result.ok).toBe(true)
      expect(result.data.find(row => row.id === 'offer-301')?.baseProductId).toBe(PRODUCT_ID)
      expect(result.data.find(row => row.id === PRODUCT_ID)?.baseProductId).toBeNull()
    })

    it('rechaza storeId inválido', () => {
      const result = getHandler('ipc:get-all-products')({}, '') as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('cajera no puede listar el catálogo de otro local', () => {
      const result = getHandler('ipc:get-all-products')({}, STORE_B) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
    })

    it('retorna DB_ERROR si falla', () => {
      vi.mocked(getDb).mockImplementation(() => { throw new Error('db fail') })
      const result = getHandler('ipc:get-all-products')({}, STORE_A) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_ERROR')
    })
  })

  // ---- CREATE_PRODUCT ----
  describe('CREATE_PRODUCT', () => {
    it('cajera crea un producto válido, deja disponible en su local, audita create y publica', async () => {
      const result = getHandler('ipc:create-product')({}, {
        name: 'Paleta', category: 'pork', unit: 'kg', pluNumber: 150,
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      expect(result.data.id).toBeTruthy()

      const sp = db.select().from(storeProducts).where(eq(storeProducts.productId, result.data.id)).get()
      expect(sp?.storeId).toBe(STORE_A)
      expect(sp?.available).toBe(true)

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits).toHaveLength(1)
      expect(audits[0]?.action).toBe('create')
      expect(audits[0]?.productId).toBe(result.data.id)
      expect(audits[0]?.storeId).toBeNull()
      expect(audits[0]?.summary).toMatch(/Alta: Paleta/)

      await Promise.resolve()
      expect(scheduleCatalogPublishForAllStores).toHaveBeenCalledWith('TEST-KEY', { archive: false })
    })

    it('rechaza payload malformado (nombre vacío)', () => {
      const result = getHandler('ipc:create-product')({}, {
        name: '', category: 'beef_cut', unit: 'kg', pluNumber: null,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('bolsas con unidad kg se guarda como unidad y no pisa el pack', () => {
      const result = getHandler('ipc:create-product')({}, {
        name: 'Bolsa camiseta',
        category: 'bags',
        unit: 'kg',
        pluNumber: 40,
        purchasePackLabel: 'Paquete',
        purchasePackContents: 50,
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, result.data.id)).get()
      expect(row?.category).toBe('bags')
      expect(row?.unit).toBe('unit')
      expect(row?.purchasePackLabel).toBe('Paquete')
      expect(row?.purchasePackContents).toBe(50)
    })

    it('bolsas con unidad unit se guarda como unidad', () => {
      const result = getHandler('ipc:create-product')({}, {
        name: 'Bolsa residuo',
        category: 'bags',
        unit: 'unit',
        pluNumber: null,
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, result.data.id)).get()
      expect(row?.category).toBe('bags')
      expect(row?.unit).toBe('unit')
    })

    it('rechaza PLU duplicado', () => {
      const result = getHandler('ipc:create-product')({}, {
        name: 'Producto X', category: 'other', unit: 'unit', pluNumber: 1,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('PLU_CONFLICT')
    })

    it('retorna UNAUTHORIZED si no hay sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:create-product')({}, {
        name: 'Paleta', category: 'pork', unit: 'kg', pluNumber: 150,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('UNAUTHORIZED')
    })
  })

  // ---- UPDATE_PRODUCT ----
  describe('UPDATE_PRODUCT', () => {
    it('cajera actualiza el nombre, cambia updatedAt y audita update_identity', async () => {
      db.update(products).set({ updatedAt: '2026-01-01T00:00:00.000Z' }).where(eq(products.id, PRODUCT_ID)).run()

      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, name: 'Nuevo nombre',
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.name).toBe('Nuevo nombre')
      expect(row?.updatedAt).not.toBe('2026-01-01T00:00:00.000Z')
      expect(row?.active).toBe(true)

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits).toHaveLength(1)
      expect(audits[0]?.action).toBe('update_identity')
      expect(audits[0]?.summary).toMatch(/Nombre: Asado → Nuevo nombre/)

      await Promise.resolve()
      expect(scheduleCatalogPublishForAllStores).toHaveBeenCalledWith('TEST-KEY', { archive: false })
    })

    it('rechaza payload malformado (id vacío)', () => {
      const result = getHandler('ipc:update-product')({}, { id: '', name: 'X' }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('al pasar un producto a bolsas corrige kg a unidad', () => {
      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, category: 'bags',
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.category).toBe('bags')
      expect(row?.unit).toBe('unit')

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits).toHaveLength(1)
      expect(audits[0]?.summary).toMatch(/Categoría: vacuno → bolsas/)
      expect(audits[0]?.summary).toMatch(/Unidad: kg → unidad/)
    })

    it('si el producto sigue en bolsas, un kg pedido no se persiste', () => {
      db.update(products).set({ category: 'bags', unit: 'unit' }).where(eq(products.id, PRODUCT_ID)).run()

      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, unit: 'kg',
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.category).toBe('bags')
      expect(row?.unit).toBe('unit')
    })

    it('al salir de bolsas permite volver a kg', () => {
      db.update(products).set({ category: 'bags', unit: 'unit' }).where(eq(products.id, PRODUCT_ID)).run()

      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, category: 'other', unit: 'kg',
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.category).toBe('other')
      expect(row?.unit).toBe('kg')
    })

    it('retorna NOT_FOUND si el producto no existe', () => {
      const result = getHandler('ipc:update-product')({}, {
        id: '99999999-9999-9999-9999-999999999999', name: 'X',
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NOT_FOUND')
    })

    it('cajera no puede retirar globalmente (active: false) y el producto sigue activo', () => {
      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, active: false,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.active).toBe(true)
      expect(row?.pluNumber).toBe(1)
      expect(db.select().from(catalogAuditEvents).all()).toHaveLength(0)
    })

    it('admin retira el producto, libera el PLU y audita retire_global', () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const result = getHandler('ipc:update-product')({}, {
        id: PRODUCT_ID, active: false,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(row?.active).toBe(false)
      expect(row?.pluNumber).toBeNull()

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits).toHaveLength(1)
      expect(audits[0]?.action).toBe('retire_global')
      expect(audits[0]?.storeId).toBeNull()
    })
  })

  // ---- SET_PRODUCT_PRICE ----
  describe('SET_PRODUCT_PRICE', () => {
    it('cajera cambia el precio de su local', async () => {
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, price: 20000,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const prices = db.select().from(productPrices).all()
      expect(prices).toHaveLength(1)
      expect(prices[0]?.price).toBe(20000)
      expect(prices[0]?.storeId).toBe(STORE_A)
      expect(prices[0]?.createdBy).toBe(USER_ID)

      await Promise.resolve()
      expect(scheduleCatalogPublish).toHaveBeenCalledWith('TEST-KEY', STORE_A, { archive: true })
    })

    it('cajera no puede cambiar precio de otro local y no escribe', async () => {
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_B, price: 20000,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
      expect(db.select().from(productPrices).all()).toHaveLength(0)
      expect(publishCatalog).not.toHaveBeenCalled()
    })

    it('admin puede cambiar precio de cualquier local', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_B, price: 15000,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)
      const prices = db.select().from(productPrices).all()
      expect(prices[0]?.storeId).toBe(STORE_B)
      expect(prices[0]?.createdBy).toBe(ADMIN_ID)
    })

    it('rechaza payload malformado (productId vacío)', async () => {
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: '', storeId: STORE_A, price: 100,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('retorna UNAUTHORIZED si no hay sesión', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, price: 20000,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('UNAUTHORIZED')
    })

    it('retorna DB_ERROR si falla', async () => {
      vi.mocked(getDb).mockImplementation(() => { throw new Error('db fail') })
      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, price: 20000,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_ERROR')
    })

    it('guarda $0 como precio vigente y lo distingue de sin precio', async () => {
      db.insert(productPrices).values({
        id: 'price-prev',
        productId: PRODUCT_ID,
        storeId: STORE_A,
        price: 18000,
        validFrom: '2026-01-01T00:00:00.000Z',
        validTo: null,
        createdBy: USER_ID,
      }).run()

      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, price: 0,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const prices = db.select().from(productPrices).all()
      const closed = prices.find(p => p.id === 'price-prev')
      const open = prices.find(p => p.validTo == null)
      expect(closed?.validTo).not.toBeNull()
      expect(open?.price).toBe(0)

      const listed = getHandler('ipc:get-all-products')({}, STORE_A) as {
        ok: boolean
        data: { id: string; price: number | null }[]
      }
      expect(listed.data.find(p => p.id === PRODUCT_ID)?.price).toBe(0)
    })

    it('null cierra el precio vigente y deja el producto sin precio', async () => {
      db.insert(productPrices).values({
        id: 'price-prev',
        productId: PRODUCT_ID,
        storeId: STORE_A,
        price: 18000,
        validFrom: '2026-01-01T00:00:00.000Z',
        validTo: null,
        createdBy: USER_ID,
      }).run()

      const result = await getHandler('ipc:set-product-price')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, price: null,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const prices = db.select().from(productPrices).all()
      expect(prices).toHaveLength(1)
      expect(prices[0]?.validTo).not.toBeNull()

      const listed = getHandler('ipc:get-all-products')({}, STORE_A) as {
        ok: boolean
        data: { id: string; price: number | null }[]
      }
      expect(listed.data.find(p => p.id === PRODUCT_ID)?.price).toBeNull()
    })
  })

  describe('SET_PRODUCT_PRICES', () => {
    it('cajera cambia varios precios de su local en una transacción y agenda un solo publish', async () => {
      const result = await getHandler('ipc:set-product-prices')({}, {
        storeId: STORE_A,
        items: [
          { productId: PRODUCT_ID, price: 20000 },
          { productId: OTHER_PRODUCT_ID, price: 1500 },
        ],
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const prices = db.select().from(productPrices).all()
      expect(prices).toHaveLength(2)
      expect(prices.find(p => p.productId === PRODUCT_ID)?.price).toBe(20000)
      expect(prices.find(p => p.productId === OTHER_PRODUCT_ID)?.price).toBe(1500)

      await Promise.resolve()
      expect(scheduleCatalogPublish).toHaveBeenCalledTimes(1)
      expect(scheduleCatalogPublish).toHaveBeenCalledWith('TEST-KEY', STORE_A, { archive: true })
    })

    it('cajera no puede cambiar precios de otro local', async () => {
      const result = await getHandler('ipc:set-product-prices')({}, {
        storeId: STORE_B,
        items: [{ productId: PRODUCT_ID, price: 20000 }],
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
      expect(db.select().from(productPrices).all()).toHaveLength(0)
    })

    it('rechaza payload malformado (items vacío)', async () => {
      const result = await getHandler('ipc:set-product-prices')({}, {
        storeId: STORE_A,
        items: [],
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })
  })

  // ---- APPLY_PLU_MOVES ----
  describe('APPLY_PLU_MOVES', () => {
    const VACIO_ID = '33333333-3333-3333-3333-333333333333'
    const RETIRED_ID = '44444444-4444-4444-4444-444444444444'

    beforeEach(() => {
      const now = '2026-01-15T12:00:00.000Z'
      db.insert(products).values([
        { id: VACIO_ID, name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 4, active: true, createdAt: now, updatedAt: now },
        { id: RETIRED_ID, name: 'Retirado', category: 'beef_cut', unit: 'kg', pluNumber: null, active: false, createdAt: now, updatedAt: now },
      ]).run()
    })

    function pluOf(id: string): number | null {
      return db.select({ plu: products.pluNumber }).from(products).where(eq(products.id, id)).get()?.plu ?? null
    }

    it('cajera intercambia dos números en una sola tanda y se publica una vez para todos los locales', async () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [
          { productId: PRODUCT_ID, pluNumber: 4 },
          { productId: VACIO_ID, pluNumber: 1 },
        ],
      }) as { ok: boolean; data: { changed: number } }
      expect(result).toEqual({ ok: true, data: { changed: 2 } })
      expect(pluOf(PRODUCT_ID)).toBe(4)
      expect(pluOf(VACIO_ID)).toBe(1)

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits.map(a => [a.productId, a.action, a.summary, a.actorUserId]).sort()).toEqual([
        [PRODUCT_ID, 'update_identity', 'PLU: 1 → 4', USER_ID],
        [VACIO_ID, 'update_identity', 'PLU: 4 → 1', USER_ID],
      ].sort())

      await Promise.resolve()
      expect(scheduleCatalogPublishForAllStores).toHaveBeenCalledTimes(1)
      expect(scheduleCatalogPublishForAllStores).toHaveBeenCalledWith('TEST-KEY', { archive: false })
    })

    it('mueve a un número libre y le da número a un producto que no tenía', () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [
          { productId: PRODUCT_ID, pluNumber: 30 },
          { productId: OTHER_PRODUCT_ID, pluNumber: 1 },
        ],
      }) as { ok: boolean }
      expect(result.ok).toBe(true)
      expect(pluOf(PRODUCT_ID)).toBe(30)
      expect(pluOf(OTHER_PRODUCT_ID)).toBe(1)
    })

    it('rechaza un cambio que deja un número repetido y no guarda nada', () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [{ productId: PRODUCT_ID, pluNumber: 4 }],
      }) as { ok: boolean; code: string; error: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('PLU_CONFLICT')
      expect(result.error).toContain('"Vacío"')
      expect(pluOf(PRODUCT_ID)).toBe(1)
      expect(db.select().from(catalogAuditEvents).all()).toHaveLength(0)
      expect(scheduleCatalogPublishForAllStores).not.toHaveBeenCalled()
    })

    it('rechaza productos retirados del catálogo', () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [{ productId: RETIRED_ID, pluNumber: 50 }],
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NOT_FOUND')
      expect(pluOf(RETIRED_ID)).toBeNull()
    })

    it('libera el número de un producto retirado que lo tenía guardado', () => {
      db.update(products).set({ pluNumber: 77 }).where(eq(products.id, RETIRED_ID)).run()
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [{ productId: PRODUCT_ID, pluNumber: 77 }],
      }) as { ok: boolean }
      expect(result.ok).toBe(true)
      expect(pluOf(PRODUCT_ID)).toBe(77)
      expect(pluOf(RETIRED_ID)).toBeNull()
    })

    it('no hace nada si el número final es el mismo', async () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [{ productId: PRODUCT_ID, pluNumber: 1 }],
      })
      expect(result).toEqual({ ok: true, data: { changed: 0 } })
      await Promise.resolve()
      expect(scheduleCatalogPublishForAllStores).not.toHaveBeenCalled()
    })

    it('rechaza payload malformado', () => {
      const handler = getHandler('ipc:apply-plu-moves')
      for (const payload of [
        { moves: [] },
        { moves: [{ productId: PRODUCT_ID, pluNumber: 0 }] },
        { moves: [{ productId: PRODUCT_ID, pluNumber: 1000 }] },
        { moves: [{ productId: PRODUCT_ID, pluNumber: null }] },
        { moves: [{ productId: '', pluNumber: 5 }] },
        null,
      ]) {
        const result = handler({}, payload) as { ok: boolean; code: string }
        expect(result.code).toBe('VALIDATION_ERROR')
      }
    })

    it('rechaza el mismo producto dos veces en la tanda', () => {
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [
          { productId: PRODUCT_ID, pluNumber: 30 },
          { productId: PRODUCT_ID, pluNumber: 31 },
        ],
      }) as { ok: boolean; code: string }
      expect(result.code).toBe('VALIDATION_ERROR')
      expect(pluOf(PRODUCT_ID)).toBe(1)
    })

    it('rechaza sin sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:apply-plu-moves')({}, {
        moves: [{ productId: PRODUCT_ID, pluNumber: 30 }],
      }) as { ok: boolean; code: string }
      expect(result.code).toBe('UNAUTHORIZED')
      expect(pluOf(PRODUCT_ID)).toBe(1)
    })
  })

  // ---- SET_PRODUCT_AVAILABILITY ----
  describe('SET_PRODUCT_AVAILABILITY', () => {
    it('cajera oculta en su local (available false), el producto sigue activo y audita hide_store', () => {
      const result = getHandler('ipc:set-product-availability')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, available: false,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const sp = db.select().from(storeProducts).where(eq(storeProducts.productId, PRODUCT_ID)).get()
      expect(sp?.available).toBe(false)
      expect(sp?.storeId).toBe(STORE_A)

      const product = db.select().from(products).where(eq(products.id, PRODUCT_ID)).get()
      expect(product?.active).toBe(true)

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits).toHaveLength(1)
      expect(audits[0]?.action).toBe('hide_store')
      expect(audits[0]?.storeId).toBe(STORE_A)
    })

    it('cajera muestra en su local y audita show_store', () => {
      db.insert(storeProducts).values({ storeId: STORE_A, productId: PRODUCT_ID, available: false }).run()

      const result = getHandler('ipc:set-product-availability')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, available: true,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const sp = db.select().from(storeProducts).where(eq(storeProducts.productId, PRODUCT_ID)).get()
      expect(sp?.available).toBe(true)

      const audits = db.select().from(catalogAuditEvents).all()
      expect(audits.some(a => a.action === 'show_store')).toBe(true)
    })

    it('cajera no puede cambiar disponibilidad de otro local', () => {
      const result = getHandler('ipc:set-product-availability')({}, {
        productId: PRODUCT_ID, storeId: STORE_B, available: false,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
      expect(db.select().from(storeProducts).all()).toHaveLength(0)
    })

    it('rechaza payload malformado', () => {
      const result = getHandler('ipc:set-product-availability')({}, {
        productId: '', storeId: STORE_A, available: true,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('retorna DB_ERROR si falla', () => {
      vi.mocked(getDb).mockImplementation(() => { throw new Error('fail') })
      const result = getHandler('ipc:set-product-availability')({}, {
        productId: PRODUCT_ID, storeId: STORE_A, available: true,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_ERROR')
    })
  })

  describe('LIST_CATALOG_AUDIT', () => {
    it('retorna UNAUTHORIZED si no hay sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:list-catalog-audit')({}, {}) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('UNAUTHORIZED')
    })

    it('con sesión lista las filas de auditoría', () => {
      getHandler('ipc:create-product')({}, {
        name: 'Paleta', category: 'pork', unit: 'kg', pluNumber: 150,
      })
      const result = getHandler('ipc:list-catalog-audit')({}, {}) as {
        ok: boolean
        data: { action: string; actorName: string; summary: string }[]
      }
      expect(result.ok).toBe(true)
      expect(result.data.length).toBeGreaterThanOrEqual(1)
      expect(result.data[0]?.action).toBe('create')
      expect(result.data[0]?.actorName).toBe('Cajera Test')
    })

    it('rechaza payload malformado', () => {
      const result = getHandler('ipc:list-catalog-audit')({}, { productId: '' }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })
  })

  describe('LIST_CATALOG_REVISIONS', () => {
    it('rechaza payload malformado', async () => {
      const result = await getHandler('ipc:list-catalog-revisions')({}, { storeId: '' }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('retorna UNAUTHORIZED si no hay sesión', async () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = await getHandler('ipc:list-catalog-revisions')({}, { storeId: STORE_A }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('UNAUTHORIZED')
    })

    it('cajera recibe FORBIDDEN', async () => {
      const result = await getHandler('ipc:list-catalog-revisions')({}, { storeId: STORE_A }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
    })

    it('admin lista revisiones', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      vi.mocked(listCatalogRevisions).mockResolvedValue([
        { id: 'rev-1', archivedAt: '2026-08-01T00:00:00.000Z', updatedAt: null, productCount: 3 },
      ])
      const result = await getHandler('ipc:list-catalog-revisions')({}, { storeId: STORE_A }) as {
        ok: boolean
        data: { id: string }[]
      }
      expect(result.ok).toBe(true)
      expect(result.data[0]?.id).toBe('rev-1')
    })
  })

  describe('RESTORE_CATALOG_REVISION', () => {
    it('rechaza payload malformado', async () => {
      const result = await getHandler('ipc:restore-catalog-revision')({}, { storeId: STORE_A }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VALIDATION_ERROR')
    })

    it('cajera recibe FORBIDDEN', async () => {
      const result = await getHandler('ipc:restore-catalog-revision')({}, {
        storeId: STORE_A, revisionId: 'rev-1',
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('FORBIDDEN')
      expect(restoreCatalogRevision).not.toHaveBeenCalled()
    })

    it('admin restaura una revisión y audita el cambio de precio', async () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN_SESSION as ReturnType<typeof getActiveSession>)
      db.insert(productPrices).values({
        id: 'price-restore',
        productId: PRODUCT_ID,
        storeId: STORE_A,
        price: 20000,
        validFrom: '2026-01-01T00:00:00.000Z',
        validTo: null,
        createdBy: USER_ID,
      }).run()

      vi.mocked(pullCatalogFromFirestore).mockImplementation(async () => {
        const now = new Date().toISOString()
        db.update(productPrices).set({ validTo: now }).where(eq(productPrices.id, 'price-restore')).run()
        db.insert(productPrices).values({
          id: 'price-restored',
          productId: PRODUCT_ID,
          storeId: STORE_A,
          price: 18000,
          validFrom: now,
          validTo: null,
          createdBy: ADMIN_ID,
        }).run()
      })

      const result = await getHandler('ipc:restore-catalog-revision')({}, {
        storeId: STORE_A, revisionId: 'rev-1',
      }) as { ok: boolean; data: { productCount: number } }
      expect(result.ok).toBe(true)
      expect(result.data.productCount).toBe(1)
      expect(restoreCatalogRevision).toHaveBeenCalledWith('TEST-KEY', STORE_A, 'rev-1')
      expect(publishCatalog).toHaveBeenCalledWith('TEST-KEY', STORE_A, { archive: false })

      const restore = db.select().from(catalogAuditEvents).all().find(a => a.action === 'restore_revision')
      expect(restore?.productId).toBe(PRODUCT_ID)
      expect(restore?.storeId).toBe(STORE_A)
      expect(restore?.actorUserId).toBe(ADMIN_ID)
      expect(restore?.summary).toMatch(/Restauró versión/)
      expect(restore?.summary).toMatch(/20000|20\.000|20,000/)

      vi.mocked(pullCatalogFromFirestore).mockResolvedValue(undefined)
    })
  })
})
