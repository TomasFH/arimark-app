/**
 * Lee el saldo de un proveedor en un local con todas sus fuentes:
 * listener en vivo, lectura a la nube (con tiempo límite), último saldo
 * confirmado guardado en la PC y lo que esta PC todavía no subió.
 *
 * Lo que mueve plata según el saldo (Saldar, Ajustar, compensar) exige
 * `confirmed`; lo demás lo muestra con el aviso «sin confirmar».
 */
import { and, eq } from 'drizzle-orm'
import log from 'electron-log'
import { getDb } from '../db/client'
import { providerDebtEvents } from '../db/schema'
import { getLiveDebtState, isDebtBalanceLiveOffline, isDebtBalanceLiveRunning } from './debtBalanceLive'
import {
  readDebtBalanceSnapshot,
  saveDebtBalanceSnapshot,
  snapshotKey,
  type DebtBalanceSnapshot,
} from './debtBalanceSnapshots'
import { isFirebaseAvailable } from './firebase'
import { readProviderCheckpointBalance } from './providerCheckpointRead'
import {
  providerBalanceFromSources,
  type DebtBalanceReading,
  type ProviderBalanceEvent,
} from './providerStoreBalance'

export function loadProviderPairEvents(providerId: string, storeId: string): ProviderBalanceEvent[] {
  return getDb().select({
    type: providerDebtEvents.type,
    amount: providerDebtEvents.amount,
    syncedAt: providerDebtEvents.syncedAt,
  })
    .from(providerDebtEvents)
    .where(and(eq(providerDebtEvents.providerId, providerId), eq(providerDebtEvents.storeId, storeId)))
    .all()
}

/**
 * Pregunta a la nube solo si el listener no tiene el par confirmado y no
 * sabe ya que no hay conexión. Un saldo leído queda guardado en la PC.
 */
async function askCloud(providerId: string, storeId: string): Promise<number | null> {
  try {
    const balance = await readProviderCheckpointBalance(providerId, storeId)
    saveDebtBalanceSnapshot('provider', providerId, storeId, balance)
    return balance
  } catch (err) {
    log.error('[providerBalance] No se pudo leer el saldo compartido', { providerId, storeId, err })
    return null
  }
}

export async function readProviderStoreBalance(
  providerId: string,
  storeId: string,
  events: ProviderBalanceEvent[] = loadProviderPairEvents(providerId, storeId),
): Promise<DebtBalanceReading> {
  const firebaseOn = isFirebaseAvailable()
  const live = firebaseOn ? getLiveDebtState('provider', providerId, storeId) : null
  const remoteBalance = firebaseOn && !live?.confirmed && !isDebtBalanceLiveOffline('provider')
    ? await askCloud(providerId, storeId)
    : null
  return providerBalanceFromSources({
    firebaseOn,
    live,
    remoteBalance,
    snapshot: firebaseOn ? readDebtBalanceSnapshot('provider', providerId, storeId) : null,
    events,
  })
}

/**
 * Igual, sin preguntar a la nube: para listas que no deben gastar lecturas.
 * Un par que el listener conectado no tiene (sin corte ni cola en la nube) y
 * del que no hay saldo guardado cuenta como cero en la nube, como antes. Al
 * elegirlo, la consulta de ese par sí le pregunta a la nube.
 */
export function providerStoreBalanceWithoutRead(input: {
  providerId: string
  storeId: string
  events: ProviderBalanceEvent[]
  snapshots: ReadonlyMap<string, DebtBalanceSnapshot>
}): DebtBalanceReading {
  const firebaseOn = isFirebaseAvailable()
  const snapshot = firebaseOn ? input.snapshots.get(snapshotKey(input.providerId, input.storeId)) ?? null : null
  let live = firebaseOn ? getLiveDebtState('provider', input.providerId, input.storeId) : null
  if (firebaseOn && live == null && snapshot == null && isDebtBalanceLiveRunning() && !isDebtBalanceLiveOffline('provider')) {
    live = { balance: 0, confirmed: true }
  }
  return providerBalanceFromSources({
    firebaseOn,
    live,
    remoteBalance: null,
    snapshot,
    events: input.events,
  })
}
