/**
 * Qué producto activo usar para la mercadería cuando hay varios con el mismo nombre,
 * o cuando un renglón o la memoria de un proveedor apunta a uno dado de baja.
 *
 * Siempre gana el que tiene PLU: es el que se vende y el que comparten todas las PCs.
 * Los nombres se comparan como en la visita (`merchNameKey`: sin mayúsculas ni tildes).
 */
import { eq } from 'drizzle-orm'
import { merchNameKey } from '@carniceria/shared'
import type { getDb } from './client'
import { products } from './schema'

type Db = Pick<ReturnType<typeof getDb>, 'select'>

interface IndexedProduct {
  id: string
  name: string
  pluNumber: number | null
  createdAt: string
}

/** Con PLU primero (el menor), después el más viejo. */
function preferred(a: IndexedProduct, b: IndexedProduct): number {
  if ((a.pluNumber == null) !== (b.pluNumber == null)) return a.pluNumber == null ? 1 : -1
  if (a.pluNumber != null && b.pluNumber != null && a.pluNumber !== b.pluNumber) return a.pluNumber - b.pluNumber
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
  return a.id < b.id ? -1 : 1
}

export class ActiveProductIndex {
  private readonly byId = new Map<string, IndexedProduct>()
  private readonly byName = new Map<string, IndexedProduct>()

  constructor(rows: IndexedProduct[]) {
    for (const row of rows) this.add(row)
  }

  /** Suma un producto recién creado (alta desde la visita). */
  add(row: IndexedProduct): void {
    this.byId.set(row.id, row)
    const key = merchNameKey(row.name)
    const current = this.byName.get(key)
    if (!current || preferred(row, current) < 0) this.byName.set(key, row)
  }

  isActive(id: string): boolean {
    return this.byId.has(id)
  }

  /** Producto activo con ese nombre (o clave de nombre). Con varios, el del PLU. */
  idForName(name: string): string | null {
    return this.byName.get(merchNameKey(name))?.id ?? null
  }

  /** Producto activo con PLU y ese nombre, o null. */
  numberedIdForName(name: string): string | null {
    const row = this.byName.get(merchNameKey(name))
    return row && row.pluNumber != null ? row.id : null
  }

  /**
   * El producto que tiene que recibir la mercadería de `id`:
   * - activo con PLU: el mismo;
   * - activo sin PLU: el del mismo nombre con PLU, si hay; si no, el mismo;
   * - dado de baja o desconocido: null (quien llama busca por nombre).
   */
  preferNumbered(id: string): string | null {
    const row = this.byId.get(id)
    if (!row) return null
    if (row.pluNumber != null) return row.id
    return this.byName.get(merchNameKey(row.name))?.id ?? row.id
  }
}

export function loadActiveProductIndex(db: Db): ActiveProductIndex {
  const rows = db
    .select({ id: products.id, name: products.name, pluNumber: products.pluNumber, createdAt: products.createdAt })
    .from(products)
    .where(eq(products.active, true))
    .all()
  return new ActiveProductIndex(rows)
}

/**
 * Un renglón bajado de la nube que apunta a un producto que en esta PC está dado de
 * baja (unido en otro): el producto activo de ese nombre con PLU. Si no hay, null.
 * Un id que esta PC no conoce no se toca: es de otra PC.
 */
export function mergedTargetFor(db: Db, index: ActiveProductIndex, productId: string): string | null {
  if (index.isActive(productId)) return null
  const row = db
    .select({ name: products.name, active: products.active })
    .from(products)
    .where(eq(products.id, productId))
    .get()
  if (!row || row.active) return null
  return index.numberedIdForName(row.name)
}
