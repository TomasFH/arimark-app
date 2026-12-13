/**
 * Estado de la caja («Dio bien / Faltó / Sobró») de cada turno de la lista
 * del Historial.
 *
 * El esperado sale de la ficha sellada más las correcciones hechas después de
 * sellarla (venta olvidada, venta o gasto anulado): así cargar la venta olvidada
 * le saca el «Sobró» al turno. El cierre corregido ya queda en el turno.
 * Solo se usan las correcciones que esta PC tiene: no suma lecturas.
 */
import { inArray } from 'drizzle-orm'
import log from 'electron-log'
import {
  addShiftMoneyDelta,
  closeAmountsForStatus,
  emptyShiftMoneyDelta,
  parseShiftMoneyDelta,
  shiftCashStatus,
  type ShiftMoneyDelta,
} from '@carniceria/shared'
import type { getDb } from '../db/client'
import { shiftRevisions } from '../db/schema'
import { fillMissingRevisionDeltas } from '../db/revisionMoneyDelta'
import { currentCashMargin } from '../db/cashMargin'
import type { HistoryShiftRow } from '../../src/types/hw-api'

type AppDb = ReturnType<typeof getDb>

/** Cuánto mueve una corrección el efectivo esperado. */
export function expectedCashDelta(delta: ShiftMoneyDelta): number {
  return delta.cashTotal + delta.contributionTotal + delta.walletCashTotal - delta.expenseTotal
}

/**
 * Por turno: cuánto movieron el esperado las correcciones posteriores al sello.
 * Un turno con alguna corrección posterior (aunque no mueva plata, como
 * corregir el cierre) aparece en el mapa.
 */
function correctionsByShift(db: AppDb, rows: HistoryShiftRow[]): Map<string, number> {
  const sealed = rows.filter(row => row.closedAt && row.moneySnapshottedAt)
  const out = new Map<string, number>()
  if (sealed.length === 0) return out
  const ids = sealed.map(row => row.id)
  try {
    fillMissingRevisionDeltas(db, ids)
  } catch (err) {
    log.warn('[history] No se pudieron completar correcciones viejas', err)
  }
  const sealedAt = new Map(sealed.map(row => [row.id, row.moneySnapshottedAt!]))
  const sums = new Map<string, ShiftMoneyDelta>()
  const revisions = db.select({
    shiftId: shiftRevisions.shiftId,
    createdAt: shiftRevisions.createdAt,
    moneyDeltaJson: shiftRevisions.moneyDeltaJson,
  }).from(shiftRevisions).where(inArray(shiftRevisions.shiftId, ids)).all()
  for (const rev of revisions) {
    const at = sealedAt.get(rev.shiftId)
    if (!at || rev.createdAt <= at) continue
    const sum = sums.get(rev.shiftId) ?? emptyShiftMoneyDelta()
    const delta = parseShiftMoneyDelta(rev.moneyDeltaJson)
    if (delta) addShiftMoneyDelta(sum, delta)
    sums.set(rev.shiftId, sum)
  }
  for (const [id, sum] of sums) out.set(id, expectedCashDelta(sum))
  return out
}

export function withCashStatuses(db: AppDb, rows: HistoryShiftRow[]): HistoryShiftRow[] {
  if (rows.length === 0) return rows
  try {
    const margin = currentCashMargin(db)
    const corrections = correctionsByShift(db, rows)
    return rows.map(row => {
      if (!row.closedAt || !row.totalsSealed || row.cashInHand == null) return row
      const amounts = closeAmountsForStatus(row)
      const statusFor = (expectedCash: number) => shiftCashStatus(
        { cashLeft: amounts.cashLeft, withdrawn: amounts.withdrawn, expectedCash },
        row.cashMargin ?? margin,
      )
      const correction = corrections.get(row.id)
      const cashStatus = statusFor(row.cashInHand + (correction ?? 0))
      if (correction === undefined) return { ...row, cashStatus }
      // Para auditar: cómo dio al cerrar (ficha sellada) y cómo quedó.
      return { ...row, cashStatus, cashCorrected: true, originalCashStatus: statusFor(row.cashInHand) }
    })
  } catch (err) {
    log.warn('[history] No se pudo calcular el estado de la caja', err)
    return rows
  }
}
