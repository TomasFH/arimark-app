/**
 * Une cada ingreso con sus correcciones, para mostrarlos como un solo
 * movimiento con su mini historial.
 *
 * Corregir anula el original y crea el nuevo en el mismo instante: el
 * `voidedAt` del original es igual al `createdAt` del nuevo, con el mismo
 * motivo de ingreso, y el motivo de la anulación empieza con «Corregido a».
 * Con eso alcanza; no hace falta otra columna.
 */
import type { ShiftInjectRow } from '../types/hw-api'

export interface InjectChain {
  /** Id del primer ingreso: no cambia al corregir. */
  key: string
  /** Del más viejo al más nuevo. El último es el que vale (o el anulado). */
  entries: ShiftInjectRow[]
  current: ShiftInjectRow
}

const CORRECTED = /^Corregido a [^:]*:\s*/

export function isCorrection(row: ShiftInjectRow): boolean {
  return Boolean(row.voidedAt && row.voidedReason && CORRECTED.test(row.voidedReason))
}

/** Motivo escrito por la cajera, sin el «Corregido a $…:» que agrega la app. */
export function voidReasonText(row: ShiftInjectRow): string {
  return (row.voidedReason ?? '').replace(CORRECTED, '').trim()
}

export function buildInjectChains(rows: ShiftInjectRow[]): InjectChain[] {
  const sorted = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const next = new Map<string, ShiftInjectRow>()
  const claimed = new Set<string>()
  for (const row of sorted) {
    if (!isCorrection(row)) continue
    const successor = sorted.find(c =>
      c.id !== row.id
      && !claimed.has(c.id)
      && c.createdAt === row.voidedAt
      && c.injectReason === row.injectReason,
    )
    if (!successor) continue
    next.set(row.id, successor)
    claimed.add(successor.id)
  }
  const chains: InjectChain[] = []
  for (const root of sorted) {
    if (claimed.has(root.id)) continue
    const entries = [root]
    let cursor = next.get(root.id)
    while (cursor && !entries.includes(cursor)) {
      entries.push(cursor)
      cursor = next.get(cursor.id)
    }
    chains.push({ key: root.id, entries, current: entries[entries.length - 1] })
  }
  return chains
}
