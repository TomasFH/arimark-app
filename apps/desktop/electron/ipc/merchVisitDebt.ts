/**
 * Deuda con el proveedor antes y después de una visita, en el local de la
 * visita. Se guarda al confirmarla para que Mercadería recibida muestre la
 * cuenta de la cajera: deuda anterior + entró − se pagó = deuda que queda.
 *
 * Sin lecturas a la nube: usa lo que ya tiene la PC (listener, último saldo
 * confirmado y lo que todavía no subió). Sin internet queda «sin confirmar».
 */
import log from 'electron-log'
import { readDebtBalanceSnapshot, snapshotKey } from '../licensing/debtBalanceSnapshots'
import { loadProviderPairEvents, providerStoreBalanceWithoutRead } from '../licensing/providerBalanceRead'

export interface VisitDebtPhoto {
  debtBefore: number
  debtAfter: number
  debtConfirmed: boolean
}

/** Lo que la visita suma y resta en un local: su deuda nueva menos lo que pagó de deuda vieja ahí. */
export function visitDebtDelta(input: {
  storeId: string
  debtStoreId: string
  debtAmount: number
  paymentSlices: ReadonlyArray<{ storeId: string; amount: number }>
}): number {
  const debt = input.debtStoreId === input.storeId ? Math.max(0, input.debtAmount) : 0
  const paid = input.paymentSlices
    .filter(slice => slice.storeId === input.storeId)
    .reduce((sum, slice) => sum + Math.max(0, slice.amount), 0)
  return debt - paid
}

/** Lee el saldo antes de escribir los movimientos de la visita. Null si no se pudo. */
export function readVisitDebtPhoto(input: {
  providerId: string
  storeId: string
  debtStoreId: string
  debtAmount: number
  paymentSlices: ReadonlyArray<{ storeId: string; amount: number }>
}): VisitDebtPhoto | null {
  try {
    const snapshot = readDebtBalanceSnapshot('provider', input.providerId, input.storeId)
    const snapshots = new Map(snapshot ? [[snapshotKey(input.providerId, input.storeId), snapshot]] : [])
    const reading = providerStoreBalanceWithoutRead({
      providerId: input.providerId,
      storeId: input.storeId,
      events: loadProviderPairEvents(input.providerId, input.storeId),
      snapshots,
    })
    const debtBefore = Math.round(reading.balance)
    return {
      debtBefore,
      debtAfter: debtBefore + Math.round(visitDebtDelta(input)),
      debtConfirmed: reading.confirmed,
    }
  } catch (err) {
    log.warn('[merchVisitDebt] No se pudo leer la deuda de la visita', { providerId: input.providerId, err })
    return null
  }
}
