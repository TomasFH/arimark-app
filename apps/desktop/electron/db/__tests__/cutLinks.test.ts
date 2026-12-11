/**
 * Vínculo oferta → corte: la regla al guardar (un vacío no borra, sin cadenas) y la
 * reposición de la lista de fábrica en una PC instalada de cero.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from './helpers/inMemoryDb'
import { products } from '../schema'

vi.mock('../client', () => ({
  getDb: vi.fn(),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

import { getDb } from '../client'
import { applyCutLinks, restoreFactoryCutLinks } from '../cutLinks'
import { ensureMasterCatalogProducts, loadMasterCatalog, productIdForPlu } from '../seedStoreCatalog'

const FACTORY_CATALOG = path.resolve(__dirname, '../../../scripts/catalog-2026-08.json')
const MIGRATION_0055 = path.resolve(__dirname, '../../../drizzle/0055_product_base_product.sql')

/** Los pares [oferta, corte] por PLU que cargó la migración de octubre. */
function octoberPairs(): Array<[number, number]> {
  const sql = fs.readFileSync(MIGRATION_0055, 'utf-8')
  return [...sql.matchAll(/\((\d+),\s*(\d+)\)/g)].map(m => [Number(m[1]), Number(m[2])])
}

const byOffer = (a: [number, number], b: [number, number]): number => a[0] - b[0]

describe('vínculos oferta → corte', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']
  let tmpDir: string

  beforeEach(async () => {
    const instance = await createInMemoryDb()
    db = instance.db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-links-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  /** [PLU de la oferta, PLU del corte] de cada vínculo activo. */
  function linkedPlus(): Array<[number, number]> {
    const rows = db.select().from(products).all()
    const pluById = new Map(rows.map(row => [row.id, row.pluNumber]))
    return rows
      .filter(row => row.active && row.baseProductId != null)
      .map((row): [number, number] => [row.pluNumber ?? -1, pluById.get(row.baseProductId as string) ?? -1])
      .sort(byOffer)
  }

  function baseOf(plu: number): string | null | undefined {
    return db.select().from(products).where(eq(products.id, productIdForPlu(plu))).get()?.baseProductId
  }

  describe('lista de fábrica', () => {
    it('trae los mismos 35 pares que la migración de octubre, sin 313, 343 ni 406', () => {
      const catalog = loadMasterCatalog(FACTORY_CATALOG)
      const pairs = (catalog?.products ?? [])
        .flatMap((p): Array<[number, number]> => (p.basePlu === undefined ? [] : [[p.plu, p.basePlu]]))
        .sort(byOffer)

      expect(pairs).toHaveLength(35)
      expect(pairs).toEqual(octoberPairs().sort(byOffer))
      const offers = new Set(pairs.map(([offer]) => offer))
      for (const loose of [313, 343, 406]) expect(offers.has(loose)).toBe(false)
    })

    it('una base recién migrada queda sin vínculos y al abrir la app se reponen los 35', () => {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      expect(linkedPlus()).toEqual([])

      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })).toEqual({ linked: 35 })

      expect(linkedPlus()).toEqual(octoberPairs().sort(byOffer))
      expect(baseOf(301)).toBe(productIdForPlu(1))
      for (const loose of [313, 343, 406, 1, 154]) expect(baseOf(loose)).toBeNull()
    })

    it('no vuelve a tocar una PC que ya tiene vínculos', () => {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })
      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })).toEqual({ linked: 0 })
      expect(linkedPlus()).toHaveLength(35)

      // Una PC con un solo vínculo (llegó de la nube): no se le suman los de fábrica.
      db.update(products).set({ baseProductId: null }).run()
      db.update(products).set({ baseProductId: productIdForPlu(2) })
        .where(eq(products.id, productIdForPlu(302))).run()
      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })).toEqual({ linked: 0 })
      expect(linkedPlus()).toEqual([[302, 2]])
    })

    it('un vínculo en un producto dado de baja no cuenta como vínculo de la PC', () => {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      db.update(products).set({ active: false, pluNumber: null, baseProductId: productIdForPlu(6) })
        .where(eq(products.id, productIdForPlu(313))).run()

      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })).toEqual({ linked: 35 })
    })

    it('saltea ofertas o cortes dados de baja o sin PLU', () => {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      db.update(products).set({ active: false, pluNumber: null })
        .where(eq(products.id, productIdForPlu(301))).run()
      db.update(products).set({ pluNumber: null })
        .where(eq(products.id, productIdForPlu(2))).run()

      expect(restoreFactoryCutLinks({ filePath: FACTORY_CATALOG })).toEqual({ linked: 33 })
      expect(baseOf(301)).toBeNull()
      expect(baseOf(302)).toBeNull()
    })

    it('sin lista o sin pares no hace nada', () => {
      ensureMasterCatalogProducts({ filePath: FACTORY_CATALOG })
      const noPairs = path.join(tmpDir, 'sin-pares.json')
      fs.writeFileSync(noPairs, JSON.stringify({
        products: [{ plu: 301, name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', price: 15000 }],
      }))

      expect(restoreFactoryCutLinks({ filePath: noPairs })).toEqual({ linked: 0 })
      expect(restoreFactoryCutLinks({ filePath: path.join(tmpDir, 'no-existe.json') })).toEqual({ linked: 0 })
      expect(linkedPlus()).toEqual([])
    })
  })

  describe('applyCutLinks', () => {
    function seed(rows: Array<{ id: string; plu: number; base?: string; active?: boolean }>): void {
      for (const row of rows) {
        db.insert(products).values({
          id: row.id,
          name: row.id,
          category: 'beef_cut',
          unit: 'kg',
          pluNumber: row.plu,
          baseProductId: row.base ?? null,
          active: row.active ?? true,
          createdAt: '2026-10-01T00:00:00.000Z',
        }).run()
      }
    }

    function baseById(id: string): string | null | undefined {
      return db.select().from(products).where(eq(products.id, id)).get()?.baseProductId
    }

    it('un vínculo vacío o ausente no borra el de esta PC, y uno igual no cuenta como cambio', () => {
      seed([{ id: 'asado', plu: 1 }, { id: 'pack', plu: 301, base: 'asado' }])

      expect(applyCutLinks(db as unknown as ReturnType<typeof getDb>, [
        { productId: 'pack', baseProductId: null },
        { productId: 'pack' },
        { productId: 'pack', baseProductId: 'asado' },
      ])).toBe(0)
      expect(baseById('pack')).toBe('asado')
    })

    it('guarda un vínculo nuevo y saltea los que no corresponden', () => {
      seed([
        { id: 'asado', plu: 1 },
        { id: 'pack', plu: 301 },
        { id: 'vacio', plu: 4 },
        { id: 'pack-vacio', plu: 303, base: 'vacio' },
        { id: 'oferta-de-oferta', plu: 330 },
        { id: 'baja', plu: 302, active: false },
      ])

      expect(applyCutLinks(db as unknown as ReturnType<typeof getDb>, [
        { productId: 'pack', baseProductId: 'asado' },
        { productId: 'asado', baseProductId: 'asado' },
        { productId: 'vacio', baseProductId: 'no-existe' },
        { productId: 'oferta-de-oferta', baseProductId: 'pack-vacio' },
        { productId: 'vacio', baseProductId: 'asado' },
        { productId: 'baja', baseProductId: 'asado' },
        { productId: 'no-existe', baseProductId: 'asado' },
      ])).toBe(1)

      expect(baseById('pack')).toBe('asado')
      expect(baseById('asado')).toBeNull()
      expect(baseById('vacio')).toBeNull()
      expect(baseById('oferta-de-oferta')).toBeNull()
      expect(baseById('baja')).toBeNull()
    })
  })
})
