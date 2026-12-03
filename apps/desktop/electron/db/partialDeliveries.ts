/**
 * Entregas parciales (lectura). La escritura está en `ipc/partialDelivery.handler.ts`.
 */
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { getDb } from './client'
import { shiftCashDeliveries } from './schema'
import type { PartialDeliveryRow } from '../../src/types/hw-api'

type AppDb = ReturnType<typeof getDb>

/** Entregas parciales del turno, anuladas incluidas, de la más vieja a la más nueva. */
export function listPartialDeliveries(db: AppDb, shiftId: string): PartialDeliveryRow[] {
  return db
    .select()
    .from(shiftCashDeliveries)
    .where(eq(shiftCashDeliveries.shiftId, shiftId))
    .orderBy(asc(shiftCashDeliveries.createdAt))
    .all()
    .map(row => ({
      id: row.id,
      amount: Number(row.amount),
      notes: row.notes,
      createdByName: row.createdByName,
      createdAt: row.createdAt,
      voidedAt: row.voidedAt,
      voidedByName: row.voidedByName,
      voidedReason: row.voidedReason,
    }))
}

/** Suma de las entregas parciales que siguen en pie. */
export function partialDeliveredTotal(db: AppDb, shiftId: string): number {
  return db
    .select({ amount: shiftCashDeliveries.amount })
    .from(shiftCashDeliveries)
    .where(and(eq(shiftCashDeliveries.shiftId, shiftId), isNull(shiftCashDeliveries.voidedAt)))
    .all()
    .reduce((acc, row) => acc + Number(row.amount), 0)
}

/** Suma sin anuladas de una lista ya leída (local o de la nube). */
export function activePartialTotal(rows: readonly PartialDeliveryRow[] | null | undefined): number {
  return (rows ?? []).filter(d => !d.voidedAt).reduce((acc, d) => acc + d.amount, 0)
}

/** Lista que vino de la nube (campo `partialDeliveries` del turno). Descarta lo que no tenga forma. */
export function parsePartialDeliveries(raw: unknown): PartialDeliveryRow[] {
  if (!Array.isArray(raw)) return []
  const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
  const out: PartialDeliveryRow[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = text(r.id)
    const createdAt = text(r.createdAt)
    const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : null
    if (!id || !createdAt || amount == null || amount <= 0) continue
    out.push({
      id,
      amount,
      notes: text(r.notes),
      createdByName: text(r.createdByName),
      createdAt,
      voidedAt: text(r.voidedAt),
      voidedByName: text(r.voidedByName),
      voidedReason: text(r.voidedReason),
    })
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
