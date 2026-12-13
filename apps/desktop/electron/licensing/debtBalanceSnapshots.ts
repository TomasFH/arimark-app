/**
 * Último saldo que la nube confirmó, por proveedor o cliente y local.
 *
 * Sin internet, el saldo de una deuda es este más lo que esta PC todavía
 * no subió. Nunca la suma de toda la historia local: esa puede arrastrar
 * movimientos que la nube ya plegó o saldó.
 */
import { and, eq } from 'drizzle-orm'
import log from 'electron-log'
import type { DebtCheckpointKind } from '@carniceria/shared'
import { getDb } from '../db/client'
import { debtBalanceSnapshots } from '../db/schema'

export interface DebtBalanceSnapshot {
  balance: number
  confirmedAt: string
}

export function snapshotKey(entityId: string, storeId: string): string {
  return `${entityId}\0${storeId}`
}

export function saveDebtBalanceSnapshot(
  kind: DebtCheckpointKind,
  entityId: string,
  storeId: string,
  balance: number,
  confirmedAt: string = new Date().toISOString(),
): void {
  if (!entityId || !storeId || !Number.isFinite(balance)) return
  try {
    getDb().insert(debtBalanceSnapshots)
      .values({ kind, entityId, storeId, balance, confirmedAt })
      .onConflictDoUpdate({
        target: [debtBalanceSnapshots.kind, debtBalanceSnapshots.entityId, debtBalanceSnapshots.storeId],
        set: { balance, confirmedAt },
      })
      .run()
  } catch (err) {
    // Sin el último saldo guardado, sin internet se muestra la suma local marcada «sin confirmar».
    log.error('[debtBalanceSnapshots] No se pudo guardar el saldo confirmado', { kind, entityId, storeId, err })
  }
}

export function readDebtBalanceSnapshot(
  kind: DebtCheckpointKind,
  entityId: string,
  storeId: string,
): DebtBalanceSnapshot | null {
  const row = getDb().select({
    balance: debtBalanceSnapshots.balance,
    confirmedAt: debtBalanceSnapshots.confirmedAt,
  })
    .from(debtBalanceSnapshots)
    .where(and(
      eq(debtBalanceSnapshots.kind, kind),
      eq(debtBalanceSnapshots.entityId, entityId),
      eq(debtBalanceSnapshots.storeId, storeId),
    ))
    .get()
  return row ? { balance: row.balance, confirmedAt: row.confirmedAt } : null
}

/** Todos los de un tipo, por `snapshotKey(entityId, storeId)`. */
export function readDebtBalanceSnapshots(kind: DebtCheckpointKind): Map<string, DebtBalanceSnapshot> {
  const rows = getDb().select({
    entityId: debtBalanceSnapshots.entityId,
    storeId: debtBalanceSnapshots.storeId,
    balance: debtBalanceSnapshots.balance,
    confirmedAt: debtBalanceSnapshots.confirmedAt,
  })
    .from(debtBalanceSnapshots)
    .where(eq(debtBalanceSnapshots.kind, kind))
    .all()
  return new Map(rows.map(row => [
    snapshotKey(row.entityId, row.storeId),
    { balance: row.balance, confirmedAt: row.confirmedAt },
  ]))
}
