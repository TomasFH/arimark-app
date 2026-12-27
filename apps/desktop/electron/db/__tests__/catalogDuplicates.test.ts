import { describe, it, expect, beforeEach, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from './helpers/inMemoryDb'
import {
  catalogAuditEvents,
  merchandiseIntakeLines,
  merchandiseIntakes,
  productPrices,
  products,
  providerPurchasePrices,
  providers,
  shifts,
  stockEntries,
  stores,
  storeTransfers,
  users,
} from '../schema'

vi.mock('../client', () => ({
  getDb: vi.fn(),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

import { getDb } from '../client'
import { mergeUnnumberedDuplicates } from '../catalogDuplicates'
import { CATALOG_SEED_USER_ID } from '../seedStoreCatalog'

const STORE = 'store-camarones'
const T0 = '2026-10-02T18:43:00.000Z'

describe('mergeUnnumberedDuplicates', () => {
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

    const merged = mergeUnnumberedDuplicates('2026-12-09T20:00:00.000Z')

    expect(merged).toEqual([{ id: 'aceite-original', name: 'Aceite', keptProductId: 'aceite-lista', keptPlu: 555 }])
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

    expect(mergeUnnumberedDuplicates()).toHaveLength(1)
    expect(row('baston-original')?.active).toBe(false)
  })

  it('no toca la copia si el precio es distinto', () => {
    addProduct('papa-original', 'Papa carita', null)
    addPrice('papa-original', 9000)
    addProduct('papa-lista', 'Papa carita', 504)
    addPrice('papa-lista', 8500)

    expect(mergeUnnumberedDuplicates()).toEqual([])
    expect(row('papa-original')?.active).toBe(true)
  })

  it('no toca un producto sin PLU que no tiene gemelo con número', () => {
    addProduct('suelto', 'Producto suelto', null)
    addProduct('otro', 'Otro producto', 10)

    expect(mergeUnnumberedDuplicates()).toEqual([])
    expect(row('suelto')?.active).toBe(true)
  })

  it('no toca nada si hay dos productos con número y el mismo nombre', () => {
    addProduct('sin-numero', 'Maple', null)
    addProduct('maple-a', 'Maple', 260)
    addProduct('maple-b', 'Maple', 261)

    expect(mergeUnnumberedDuplicates()).toEqual([])
    expect(row('sin-numero')?.active).toBe(true)
  })

  it('la oferta de la copia pasa a la del PLU', () => {
    addProduct('carbon-original', 'Carbón chico', null)
    addProduct('carbon-lista', 'Carbón chico', 551)
    addProduct('carbon-oferta', 'Carbón chico x2', 600, { baseProductId: 'carbon-original' })

    expect(mergeUnnumberedDuplicates()).toHaveLength(1)
    expect(row('carbon-original')?.active).toBe(false)
    expect(row('carbon-oferta')?.baseProductId).toBe('carbon-lista')
  })

  it('no vuelve a tocar productos ya dados de baja', () => {
    addProduct('leña-vieja', 'Leña', null, { active: false })
    addProduct('leña-lista', 'Leña', 554)

    expect(mergeUnnumberedDuplicates()).toEqual([])
    expect(db.select().from(catalogAuditEvents).all()).toHaveLength(0)
  })

  describe('con mercadería', () => {
    beforeEach(() => {
      db.insert(shifts).values({
        id: 'shift-1', storeId: STORE, userId: 'user-jefe', shiftType: 'morning', startedAt: T0, openingCash: 0,
      }).run()
      db.insert(merchandiseIntakes).values({
        id: 'visit-1', storeId: STORE, shiftId: 'shift-1', paymentKind: 'paid_now', paidAmount: 30000,
        createdBy: 'user-jefe', createdAt: T0, syncedAt: T0,
      }).run()
      db.insert(providers).values({ id: 'prov-1', name: 'Pollería', nameKey: 'polleria', createdAt: T0, createdBy: 'user-jefe' }).run()
    })

    function addLine(id: string, productId: string | null, rubroId: string, costTotal: number): void {
      db.insert(merchandiseIntakeLines).values({
        id, intakeId: 'visit-1', rubroId, rubroName: 'Papa carita', template: 'count', sortOrder: 0,
        count: 10, unitCount: 10, productId, costUnit: 'unit', unitCost: costTotal / 10, costTotal,
      }).run()
    }

    function addMemory(productKey: string, unitCost: number, updatedAt: string): void {
      db.insert(providerPurchasePrices).values({
        providerId: 'prov-1', productKey, name: 'Papa carita', costUnit: 'unit', unitCost, updatedAt, syncedAt: updatedAt,
      }).run()
    }

    it('pasa la mercadería, el stock y la memoria del proveedor a la del PLU', () => {
      addProduct('papa-original', 'Papa carita', null)
      addPrice('papa-original', 4500)
      addProduct('papa-lista', 'Papa carita', 504)
      addPrice('papa-lista', 4500)
      addLine('line-1', 'papa-original', 'papa-original', 20000)
      addLine('line-2', 'papa-lista', 'papa-lista', 10000)
      db.insert(stockEntries).values({
        id: 'stock-1', storeId: STORE, productId: 'papa-original', netWeight: 5, entryDate: T0, createdBy: 'user-jefe',
      }).run()
      addMemory('p:papa-original', 2000, '2026-12-02T11:00:00.000Z')
      db.update(providerPurchasePrices).set({ costUnit: 'pack', packKg: 2.5, packLabel: 'Bolsa' }).run()

      expect(mergeUnnumberedDuplicates('2026-12-11T10:00:00.000Z')).toHaveLength(1)

      const lines = db.select().from(merchandiseIntakeLines).all()
      expect(lines).toHaveLength(2)
      expect(lines.every(l => l.productId === 'papa-lista' && l.rubroId === 'papa-lista')).toBe(true)
      expect(lines.reduce((sum, l) => sum + l.costTotal, 0)).toBe(30000)
      expect(db.select().from(stockEntries).get()?.productId).toBe('papa-lista')
      const memory = db.select().from(providerPurchasePrices).all()
      expect(memory).toEqual([expect.objectContaining({ productKey: 'p:papa-lista', unitCost: 2000, packKg: 2.5, packLabel: 'Bolsa', syncedAt: null })])
      expect(row('papa-original')?.active).toBe(false)
      const audit = db.select().from(catalogAuditEvents).where(eq(catalogAuditEvents.productId, 'papa-original')).get()
      expect(audit?.action).toBe('retire_global')
    })

    it('los envíos entre locales de la copia pasan a la del PLU, con el nombre y el PLU de ese día', () => {
      addProduct('papa-original', 'Papa carita', null)
      addProduct('papa-lista', 'Papa carita', 504)
      db.insert(stores).values({ id: 'otro', name: 'Otro', createdAt: T0 }).run()
      db.insert(storeTransfers).values({
        id: 'envio-1', productName: 'Papa carita', productId: 'papa-original', quantity: 3, unit: 'u',
        fromStoreId: STORE, toStoreId: 'otro', occurredAt: T0, status: 'pending', createdAt: T0, createdBy: 'user-jefe', syncedAt: T0,
      }).run()

      mergeUnnumberedDuplicates('2026-12-11T10:00:00.000Z')

      expect(db.select().from(storeTransfers).get()).toMatchObject({
        productId: 'papa-lista', productName: 'Papa carita', pluNumber: null, syncedAt: T0,
      })
    })

    it('si el proveedor recordaba las dos, queda el recuerdo más nuevo', () => {
      addProduct('papa-original', 'Papa carita', null)
      addProduct('papa-lista', 'Papa carita', 504)
      addMemory('p:papa-original', 2000, '2026-12-02T11:00:00.000Z')
      addMemory('p:papa-lista', 1500, '2026-11-20T11:00:00.000Z')

      mergeUnnumberedDuplicates()

      const memory = db.select().from(providerPurchasePrices).all()
      expect(memory).toHaveLength(1)
      expect(memory[0]).toMatchObject({ productKey: 'p:papa-lista', unitCost: 2000 })
    })

    it('no toca los productos creados desde la mercadería que no tienen gemelo', () => {
      addProduct('carre', 'carre', null)
      addLine('line-carre', 'carre', 'carre', 50000)

      expect(mergeUnnumberedDuplicates()).toEqual([])
      expect(row('carre')?.active).toBe(true)
      expect(db.select().from(merchandiseIntakeLines).get()?.productId).toBe('carre')
    })

    it('correrla dos veces no cambia nada la segunda', () => {
      addProduct('papa-original', 'Papa carita', null)
      addProduct('papa-lista', 'Papa carita', 504)
      addLine('line-1', 'papa-original', 'papa-original', 20000)

      expect(mergeUnnumberedDuplicates()).toHaveLength(1)
      expect(mergeUnnumberedDuplicates()).toEqual([])
      expect(db.select().from(catalogAuditEvents).all()).toHaveLength(1)
      expect(db.select().from(merchandiseIntakeLines).get()?.productId).toBe('papa-lista')
    })
  })
})
