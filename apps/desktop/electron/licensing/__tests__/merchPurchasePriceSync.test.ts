import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, providers, providerPurchasePrices } from '../../db/schema'

vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(),
  isFirebaseAvailable: vi.fn(() => false),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
  setDoc: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

import { getDb } from '../../db/client'
import { getDoc, setDoc } from 'firebase/firestore'
import { isFirebaseAvailable } from '../firebase'
import {
  applyPurchasePrices,
  localPurchasePrices,
  pullProviderPurchasePrices,
  pushUnsyncedProviderPurchasePrices,
} from '../merchPurchasePriceSync'

describe('merchPurchasePriceSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    const instance = await createInMemoryDb()
    db = instance.db
    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({
      id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: now,
    }).run()
    db.insert(providers).values({
      id: 'prov-oso', name: 'Oso', nameKey: 'oso', createdAt: now, createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  })

  it('primera vez guarda el costo sin pedir confirmación', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000 }],
      acceptPriceUpdates: false,
      now: new Date().toISOString(),
    })
    expect(localPurchasePrices('prov-oso')[0]?.unitCost).toBe(9000)
  })

  it('guarda si es «No se vende» y lo devuelve', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [
        { productKey: 'c:pan rallado', name: 'Pan rallado', costUnit: 'kg', unitCost: 1500, notForSale: true },
        { productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000 },
      ],
      acceptPriceUpdates: true,
      now: new Date().toISOString(),
    })
    const rows = localPurchasePrices('prov-oso')
    expect(rows.find(row => row.productKey === 'c:pan rallado')?.notForSale).toBe(true)
    expect(rows.find(row => row.productKey === 'p:maple')?.notForSale).toBe(false)
  })

  it('si no acepta, no pisa el último costo', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000 }],
      acceptPriceUpdates: true,
      now: '2026-09-17T10:00:00.000Z',
    })
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 11000 }],
      acceptPriceUpdates: false,
      now: '2026-09-17T11:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso')[0]?.unitCost).toBe(9000)
    expect(db.select().from(providerPurchasePrices).all()).toHaveLength(1)
  })

  it('si acepta, actualiza el último costo', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000 }],
      acceptPriceUpdates: true,
      now: '2026-09-17T10:00:00.000Z',
    })
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 11000 }],
      acceptPriceUpdates: true,
      now: '2026-09-17T11:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso')[0]?.unitCost).toBe(11000)
  })

  it('recuerda equivalencia y pesada, y no las pisa si no se aceptan', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{
        productKey: 'p:pollo',
        name: 'Pollo',
        costUnit: 'pack',
        unitCost: 9000,
        packContents: 1,
        weighMode: 'each',
      }],
      acceptPriceUpdates: true,
      now: '2026-10-12T10:00:00.000Z',
    })
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{
        productKey: 'p:pollo',
        name: 'Pollo',
        costUnit: 'pack',
        unitCost: 9500,
        packContents: null,
        weighMode: 'total',
      }],
      acceptPriceUpdates: false,
      now: '2026-10-12T11:00:00.000Z',
    })
    const kept = localPurchasePrices('prov-oso').find(r => r.productKey === 'p:pollo')
    expect(kept?.unitCost).toBe(9000)
    expect(kept?.weighMode).toBe('each')
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{
        productKey: 'p:pollo',
        name: 'Pollo',
        costUnit: 'pack',
        unitCost: 9500,
        packContents: null,
        weighMode: 'total',
      }],
      acceptPriceUpdates: true,
      now: '2026-10-12T12:00:00.000Z',
    })
    const next = localPurchasePrices('prov-oso').find(r => r.productKey === 'p:pollo')
    expect(next?.unitCost).toBe(9500)
    expect(next?.weighMode).toBe('total')
  })

  describe('kilos y nombre del envase', () => {
    const bolsa = { productKey: 'p:patitas', name: 'Patitas', costUnit: 'pack' as const, unitCost: 12_000, packKg: 5, packLabel: 'Bolsa' }
    const apply = (line: Partial<typeof bolsa>, acceptPriceUpdates: boolean) => applyPurchasePrices(
      db as unknown as ReturnType<typeof getDb>,
      { providerId: 'prov-oso', lines: [{ ...bolsa, ...line }], acceptPriceUpdates, now: '2026-12-27T10:00:00.000Z' },
    )
    const pull = async (item: Record<string, unknown>) => {
      db.update(providerPurchasePrices).set({ syncedAt: '2026-12-27T10:00:00.000Z' }).run()
      vi.mocked(isFirebaseAvailable).mockReturnValueOnce(true)
      vi.mocked(getDoc).mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ items: { 'p:patitas': { name: 'Patitas', unitCost: 12_500, updatedAt: '2026-12-27T11:00:00.000Z', ...item } } }),
      } as never)
      await pullProviderPurchasePrices('t', 'prov-oso')
      return localPurchasePrices('prov-oso')[0]
    }

    it('los recuerda y no los cambia si no se acepta', () => {
      apply({}, true)
      apply({ packKg: 4 }, false)
      apply({ packLabel: 'Caja' }, false)
      expect(localPurchasePrices('prov-oso')[0]).toMatchObject({ packKg: 5, packLabel: 'Bolsa' })
      apply({ packKg: 2.5, packLabel: 'Caja' }, true)
      expect(localPurchasePrices('prov-oso')[0]).toMatchObject({ packKg: 2.5, packLabel: 'Caja' })
    })

    it('viajan en el documento del proveedor', async () => {
      apply({}, true)
      vi.mocked(isFirebaseAvailable).mockReturnValueOnce(true)
      await pushUnsyncedProviderPurchasePrices('t')
      expect(vi.mocked(setDoc).mock.calls.at(-1)![1]).toMatchObject({
        items: { 'p:patitas': { packKg: 5, packLabel: 'Bolsa', unitCost: 12_000 } },
      })
      expect(await pull({ costUnit: 'pack', packKg: 4, packLabel: 'Caja' })).toMatchObject({ packKg: 4, packLabel: 'Caja', unitCost: 12_500 })
    })

    it('un documento de una versión anterior no borra lo de esta PC, salvo que ya no sea por envase', async () => {
      apply({}, true)
      expect(await pull({ costUnit: 'pack' })).toMatchObject({ packKg: 5, packLabel: 'Bolsa', unitCost: 12_500 })
      // El merge de la nube conserva los campos aunque la versión vieja haya pasado a kilo.
      expect(await pull({ costUnit: 'kg', packKg: 5, packLabel: 'Bolsa' })).toMatchObject({ costUnit: 'kg', packKg: null, packLabel: null })
    })
  })

  it('guarda centavos del unitario y no reescala un entero', () => {
    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:bondiola', name: 'Bondiola', costUnit: 'kg', unitCost: 4800.5 }],
      acceptPriceUpdates: true,
      now: '2026-10-11T10:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso').find(r => r.productKey === 'p:bondiola')?.unitCost).toBe(4800.5)

    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:bondiola', name: 'Bondiola', costUnit: 'kg', unitCost: 4800.5 + 1e-10 }],
      acceptPriceUpdates: false,
      now: '2026-10-11T11:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso').find(r => r.productKey === 'p:bondiola')?.unitCost).toBe(4800.5)

    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000 }],
      acceptPriceUpdates: true,
      now: '2026-10-11T12:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso').find(r => r.productKey === 'p:maple')?.unitCost).toBe(9000)

    applyPurchasePrices(db as unknown as ReturnType<typeof getDb>, {
      providerId: 'prov-oso',
      lines: [{ productKey: 'p:maple', name: 'Maple', costUnit: 'pack', unitCost: 9000.405 }],
      acceptPriceUpdates: true,
      now: '2026-10-11T13:00:00.000Z',
    })
    expect(localPurchasePrices('prov-oso').find(r => r.productKey === 'p:maple')?.unitCost).toBe(9000.41)
  })
})
