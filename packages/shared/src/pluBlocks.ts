/**
 * Números PLU del catálogo: bloques, huecos libres y cambios de número.
 *
 * El PLU es global (uno por producto activo, en todos los locales) y viaja en el
 * código de barras del ticket de la balanza. Acá no hay acceso a datos: solo cuentas
 * que usan el mapa de números, el alta de producto y el proceso principal.
 */

export const PLU_MIN = 1
export const PLU_MAX = 999

export interface PluBlock {
  id: string
  label: string
  from: number
  to: number
  /** Categoría del catálogo cuyos números libres se sugieren en este bloque. */
  suggestFor?: string
}

/** Bloques fijos, según cómo está numerado el catálogo real. Cubren del 1 al 999 sin huecos. */
export const PLU_BLOCKS: readonly PluBlock[] = [
  { id: 'vacuno', label: 'Vacuno', from: 1, to: 99, suggestFor: 'beef_cut' },
  { id: 'pollo', label: 'Pollo', from: 100, to: 149, suggestFor: 'poultry' },
  { id: 'cerdo', label: 'Cerdo', from: 150, to: 199, suggestFor: 'pork' },
  { id: 'embutidos', label: 'Embutidos y achuras', from: 200, to: 249 },
  { id: 'otros', label: 'Otros', from: 250, to: 299 },
  { id: 'ofertas-pack', label: 'Ofertas en pack', from: 300, to: 399 },
  { id: 'ofertas-pieza', label: 'Ofertas por pieza', from: 400, to: 499 },
  { id: 'congelados', label: 'Congelados y almacén', from: 500, to: 599 },
  { id: 'sin-bloque', label: 'Sin bloque', from: 600, to: 899 },
  { id: 'bolsas', label: 'Bolsas y especiales', from: 900, to: 999, suggestFor: 'bags' },
]

/** Huecos de hasta este largo se muestran número por número. */
export const PLU_SMALL_GAP = 3
/** Tramos libres de hasta este largo se pueden desplegar; los más largos se buscan por número. */
export const PLU_EXPANDABLE_RUN = 70

export function isValidPlu(n: number): boolean {
  return Number.isInteger(n) && n >= PLU_MIN && n <= PLU_MAX
}

export function pluBlockOf(n: number): PluBlock | null {
  if (!isValidPlu(n)) return null
  return PLU_BLOCKS.find(b => n >= b.from && n <= b.to) ?? null
}

export function blockUsage(block: PluBlock, occupied: ReadonlySet<number>): { used: number; free: number } {
  let used = 0
  for (let n = block.from; n <= block.to; n++) if (occupied.has(n)) used++
  return { used, free: block.to - block.from + 1 - used }
}

export type PluLayoutItem =
  | { kind: 'used'; plu: number }
  | { kind: 'free'; plu: number }
  /** Tramo libre plegado. `expandable` = se puede desplegar tocándolo. */
  | { kind: 'run'; from: number; to: number; count: number; expandable: boolean }
  /** Al final de un tramo desplegado: lo vuelve a plegar. `runStart` es la clave del tramo. */
  | { kind: 'collapse'; runStart: number; from: number; to: number }

export interface BlockLayoutOptions {
  /** Inicios de tramos que el usuario desplegó. */
  expandedRuns?: ReadonlySet<number>
  /** Número buscado: siempre queda a la vista, aunque caiga en un tramo plegado. */
  focus?: number | null
}

function pushFreeSegment(
  items: PluLayoutItem[],
  from: number,
  to: number,
  opts: BlockLayoutOptions,
): void {
  const count = to - from + 1
  if (count <= 0) return
  const expanded = (opts.expandedRuns?.has(from) ?? false) && count <= PLU_EXPANDABLE_RUN
  const focus = opts.focus ?? null

  if (count > PLU_SMALL_GAP && !expanded && focus !== null && focus >= from && focus <= to) {
    pushFreeSegment(items, from, focus - 1, opts)
    items.push({ kind: 'free', plu: focus })
    pushFreeSegment(items, focus + 1, to, opts)
    return
  }
  if (count <= PLU_SMALL_GAP || expanded) {
    for (let n = from; n <= to; n++) items.push({ kind: 'free', plu: n })
    if (expanded) items.push({ kind: 'collapse', runStart: from, from, to })
    return
  }
  items.push({ kind: 'run', from, to, count, expandable: count <= PLU_EXPANDABLE_RUN })
}

/** Casilleros de un bloque: ocupados uno por uno, huecos chicos sueltos y tramos largos plegados. */
export function buildBlockLayout(
  block: PluBlock,
  occupied: ReadonlySet<number>,
  opts: BlockLayoutOptions = {},
): PluLayoutItem[] {
  const items: PluLayoutItem[] = []
  let n = block.from
  while (n <= block.to) {
    if (occupied.has(n)) {
      items.push({ kind: 'used', plu: n })
      n++
      continue
    }
    let end = n
    while (end + 1 <= block.to && !occupied.has(end + 1)) end++
    pushFreeSegment(items, n, end, opts)
    n = end + 1
  }
  return items
}

/** Primeros números libres del bloque de la categoría (vacío si la categoría no tiene bloque propio). */
export function suggestFreePlus(category: string, occupied: ReadonlySet<number>, limit = 4): number[] {
  const block = PLU_BLOCKS.find(b => b.suggestFor === category)
  if (!block || limit <= 0) return []
  const out: number[] = []
  for (let n = block.from; n <= block.to && out.length < limit; n++) {
    if (!occupied.has(n)) out.push(n)
  }
  return out
}

/** Número de PLU escrito en un buscador (« 30 » → 30). null si no es solo un número válido. */
export function parsePluQuery(query: string): number | null {
  const raw = query.trim().replace(/\./g, '')
  if (!/^\d{1,3}$/.test(raw)) return null
  const n = Number(raw)
  return isValidPlu(n) ? n : null
}

// ---------------------------------------------------------------------------
// Cambios de número (mover e intercambiar)
// ---------------------------------------------------------------------------

/** productId → PLU (null = sin número). */
export type PluAssignment = ReadonlyMap<string, number | null>

export interface PluMove {
  productId: string
  pluNumber: number
}

export type MovePluResult =
  | { ok: true; next: Map<string, number | null>; swappedWith: string | null }
  | { ok: false; reason: 'unknown_product' | 'invalid_number' | 'same_number' | 'swap_needs_number' }

/** Quién tiene ese número en la asignación (null si está libre). */
export function pluOwner(assign: PluAssignment, plu: number): string | null {
  for (const [productId, n] of assign) if (n === plu) return productId
  return null
}

/**
 * Lleva un producto a otro número. Si el número está libre, lo mueve; si lo tiene
 * otro producto, los intercambia. Un producto sin número solo puede ir a uno libre:
 * intercambiarlo dejaría al otro sin número.
 */
export function movePlu(assign: PluAssignment, productId: string, target: number): MovePluResult {
  if (!assign.has(productId)) return { ok: false, reason: 'unknown_product' }
  if (!isValidPlu(target)) return { ok: false, reason: 'invalid_number' }
  const current = assign.get(productId) ?? null
  if (current === target) return { ok: false, reason: 'same_number' }

  const owner = pluOwner(assign, target)
  if (owner !== null && current === null) return { ok: false, reason: 'swap_needs_number' }

  const next = new Map(assign)
  next.set(productId, target)
  if (owner !== null) next.set(owner, current)
  return { ok: true, next, swappedWith: owner }
}

/** Productos cuyo número cambió entre dos asignaciones (para guardar y para el resumen). */
export function diffPluAssignments(
  before: PluAssignment,
  after: PluAssignment,
): Array<{ productId: string; from: number | null; to: number | null }> {
  const out: Array<{ productId: string; from: number | null; to: number | null }> = []
  for (const [productId, to] of after) {
    const from = before.get(productId) ?? null
    if (from !== to) out.push({ productId, from, to })
  }
  return out
}

export type PluMovesCheck =
  | { ok: true; after: Map<string, number | null> }
  | { ok: false; reason: 'unknown_product' | 'invalid_number' | 'repeated_product' }
  | { ok: false; reason: 'duplicate'; plu: number; productIds: string[] }

/**
 * Valida una tanda de cambios de número contra la asignación actual de todos los
 * productos activos. Ningún número puede quedar repetido al final.
 */
export function checkPluMoves(current: PluAssignment, moves: readonly PluMove[]): PluMovesCheck {
  const seen = new Set<string>()
  const after = new Map(current)
  for (const move of moves) {
    if (!current.has(move.productId)) return { ok: false, reason: 'unknown_product' }
    if (!isValidPlu(move.pluNumber)) return { ok: false, reason: 'invalid_number' }
    if (seen.has(move.productId)) return { ok: false, reason: 'repeated_product' }
    seen.add(move.productId)
    after.set(move.productId, move.pluNumber)
  }

  const holders = new Map<number, string[]>()
  for (const [productId, plu] of after) {
    if (plu === null) continue
    const list = holders.get(plu) ?? []
    list.push(productId)
    holders.set(plu, list)
  }
  for (const [plu, productIds] of holders) {
    if (productIds.length > 1) return { ok: false, reason: 'duplicate', plu, productIds }
  }
  return { ok: true, after }
}
