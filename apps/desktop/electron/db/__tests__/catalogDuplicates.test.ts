import { describe, it, expect, beforeEach, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from './helpers/inMemoryDb'
import { catalogAuditEvents, productPrices, products, stores, users } from '../schema'

vi.mock('../client', () => ({
  getDb: vi.fn(),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

import { getDb } from '../client'
import { retireUnnumberedDuplicates } from '../catalogDuplicates'
import { CATALOG_SEED_USER_ID } from '../seedStoreCatalog'

const STORE = 'store-camarones'
const T0 = '2026-10-02T18:43:00.000Z'

describe('retireUnnumberedDuplicates', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    const instance = await createInMemoryDb()
    db = instance.db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    db.insert(stores).values({ id: STORE, name: 'Camarones', createdAt: T0 }).run()
    db.insert(users).values({
      id: 'user-jefe', storeId: null, name: 'Jefe', role: 'cashier', active: true, createdAt: T0,
    }).run()
  })

  function addProduct(id: string, name: string, pluNumber: number | null, extra: Partial<typeof products.$inferInsert> = {}): void {
    db.insert(products).values({
      id, name, category: 'other', unit: 'unit', pluNumber, active: true, createdAt: T0, ...extra,
    }).run()
  }

  function addPrice(productId: string, price: number, storeId = STORE): void {
    db.insert(productPrices).values({
      id: `price-${productId}-${storeId}`,
      productId,
      storeId,
      price,
      validFrom: T0,
      validTo: null,
      createdBy: 'user-jefe',
    }).run()
  }

  function row(id: string) {
    return db.select().from(products).where(eq(products.id, id)).get()
  }

  it('da de baja la copia sin PLU con el mismo nombre y precio, y deja la del PLU', () => {
    addProduct('aceite-original', 'Aceite', null)
    addPrice('aceite-original', 10000)
    addProduct('aceite-lista', 'Aceite', 555)
    addPrice('aceite-lista', 10000)

    const retired = retireUnnumberedDuplicates('2026-12-09T20:00:00.000Z')

    expect(retired).toEqual([{ id: 'aceite-original', name: 'Aceite', keptProductId: 'aceite-lista', keptPlu: 555 }])
    expect(row('aceite-original')?.active).toBe(false)
    expect(row('aceite-lista')?.active).toBe(true)
    expect(row('aceite-lista')?.pluNumber).toBe(555)
    const audit = db.select().from(catalogAuditEvents).where(eq(catalogAuditEvents.productId, 'aceite-original')).all()
    expect(audit).toHaveLength(1)
    expect(audit[0]?.action).toBe('retire_global')
    expect(audit[0]?.actorUserId).toBe(CATALOG_SEED_USER_ID)
  })

  it('ignora mayúsculas y espacios de más en el nombre', () => {
    addProduct('baston-original', 'bastón  de merluza ', null)
    addProduct('baston-lista', 'Bastón de merluza', 516)

    expect(retireUnnumberedDuplicates()).toHaveLength(1)
    expect(row('baston-original')?.active).toBe(false)
  })

  it('no toca la copia si el precio es distinto', () => {
    addProduct('papa-original', 'Papa carita', null)
    addPrice('papa-original', 9000)
    addProduct('papa-lista', 'Papa carita', 504)
    addPrice('papa-lista', 8500)

    expect(retireUnnumberedDuplicates()).toEqual([])
    expect(row('papa-original')?.active).toBe(true)
  })

  it('no toca un producto sin PLU que no tiene gemelo con número', () => {
    addProduct('suelto', 'Producto suelto', null)
    addProduct('otro', 'Otro producto', 10)

    expect(retireUnnumberedDuplicates()).toEqual([])
    expect(row('suelto')?.active).toBe(true)
  })

  it('no toca nada si hay dos productos con número y el mismo nombre', () => {
    addProduct('sin-numero', 'Maple', null)
    addProduct('maple-a', 'Maple', 260)
    addProduct('maple-b', 'Maple', 261)

    expect(retireUnnumberedDuplicates()).toEqual([])
    expect(row('sin-numero')?.active).toBe(true)
  })

  it('no toca la copia si es la base de una oferta', () => {
    addProduct('carbon-original', 'Carbón chico', null)
    addProduct('carbon-lista', 'Carbón chico', 551)
    addProduct('carbon-oferta', 'Carbón chico x2', 600, { baseProductId: 'carbon-original' })

    expect(retireUnnumberedDuplicates()).toEqual([])
    expect(row('carbon-original')?.active).toBe(true)
  })

  it('no vuelve a tocar productos ya dados de baja', () => {
    addProduct('leña-vieja', 'Leña', null, { active: false })
    addProduct('leña-lista', 'Leña', 554)

    expect(retireUnnumberedDuplicates()).toEqual([])
    expect(db.select().from(catalogAuditEvents).all()).toHaveLength(0)
  })
})
