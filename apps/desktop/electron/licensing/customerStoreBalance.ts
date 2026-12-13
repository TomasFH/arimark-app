/**
 * Saldo de un cliente en un local: el checkpoint más lo que todavía no
 * se plegó. Es la misma cuenta que el Resumen (liveSaldoFromCheckpoint).
 * Un movimiento de esta PC que todavía no se subió se suma una sola vez.
 * Lo ya plegado no se vuelve a sumar aunque siga en SQLite, ni aunque
 * un push le haya corrido la fecha de servidor por delante del corte.
 *
 * Sin Firebase el libro local es el ledger completo.
 *
 * Si la nube no confirmó el par (sin internet), el saldo es el último que
 * confirmó más lo que esta PC no subió, y la cuenta queda «sin confirmar».
 * La suma de todo el libro local solo se usa si nunca hubo un saldo de la nube.
 */
import {
  applyCustomerEventToSaldo,
  eventCountsAfterCheckpoint,
  liveSaldoFromCheckpoint,
  type CompactableDebtEvent,
  type CustomerLivePair,
  type DebtCheckpointFields,
} from '@carniceria/shared'

export interface CustomerLedgerEvent {
  id: string
  customerId: string
  storeId: string
  eventType: string
  amount: number
  createdAt: string
  syncedAt: string | null
  saleId: string | null
  dueDate: string | null
  notes: string | null
  paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | null
  createdBy: string
  /** PC que escribió el evento. Null si no hay dato. */
  deviceHint: string | null
  /** Nombre guardado de quien lo hizo. Null si el evento no lo trae. */
  createdByName: string | null
}

export interface CustomerRemoteSlice {
  checkpoint: DebtCheckpointFields
  events: CompactableDebtEvent[]
  /** Filas de la cola que esta PC no tiene en SQLite. */
  display: CustomerLedgerEvent[]
}

export interface CustomerStoreLedger {
  customerId: string
  storeId: string
  /** Saldo ya plegado. Cero si no hay corte. */
  openingBalance: number
  balance: number
  events: CustomerLedgerEvent[]
  /** La nube confirmó el saldo (o no hay Firebase y el libro local es todo). */
  confirmed: boolean
  /**
   * Saldo de la nube sin lo que esta PC no subió, para guardarlo como último
   * confirmado. Null si el saldo no está confirmado por la nube.
   */
  cloudBalance: number | null
}

/** Par del listener con su estado. Sin `confirmed`, se toma como confirmado. */
export type CustomerLedgerPair = CustomerLivePair & { confirmed?: boolean }

const DUST = 0.01

export function isOpenCustomerBalance(balance: number): boolean {
  return Math.abs(balance) > DUST
}

export function signedCustomerAmount(eventType: string, amount: number): number {
  return applyCustomerEventToSaldo(0, eventType, amount)
}

function pairKey(customerId: string, storeId: string): string {
  return `${customerId}\0${storeId}`
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function syntheticFromTail(
  customerId: string,
  storeId: string,
  event: CompactableDebtEvent,
): CustomerLedgerEvent {
  const eventType = event.customerEventType ?? 'created'
  return {
    id: event.id,
    customerId,
    storeId,
    eventType,
    amount: signedCustomerAmount(eventType, event.amount),
    createdAt: new Date(event.serverAt.seconds * 1000).toISOString(),
    syncedAt: new Date(event.serverAt.seconds * 1000).toISOString(),
    saleId: null,
    dueDate: null,
    notes: null,
    paymentMethod: null,
    createdBy: '',
    deviceHint: null,
    createdByName: null,
  }
}

function sharedLedger(
  customerId: string,
  storeId: string,
  checkpoint: DebtCheckpointFields,
  tail: CompactableDebtEvent[],
  localEvents: CustomerLedgerEvent[],
  remoteDisplay: CustomerLedgerEvent[],
  confirmed: boolean,
): CustomerStoreLedger {
  const localById = new Map(localEvents.map(event => [event.id, event]))
  const remoteById = new Map(remoteDisplay.map(event => [event.id, event]))
  let balance = liveSaldoFromCheckpoint('customer', checkpoint, tail)
  const cloudBalance = roundMoney(balance)
  const counted = new Set(
    tail.filter(event => eventCountsAfterCheckpoint(event, checkpoint.checkpointAt)).map(event => event.id),
  )
  const shown: CustomerLedgerEvent[] = []
  const seen = new Set<string>()

  for (const event of localEvents) {
    if (counted.has(event.id)) {
      shown.push(event)
      seen.add(event.id)
      continue
    }
    // Ya subido y fuera de lo que cuenta: el corte lo incluye.
    // El reloj de esta PC puede haber dejado createdAt después de la frontera.
    // Lo que esta PC todavía no subió no está en el corte: se suma igual.
    if (event.syncedAt != null) continue
    balance = applyCustomerEventToSaldo(balance, event.eventType, event.amount)
    shown.push(event)
    seen.add(event.id)
  }

  for (const event of tail) {
    if (!counted.has(event.id) || seen.has(event.id)) continue
    const known = localById.get(event.id) ?? remoteById.get(event.id) ?? syntheticFromTail(customerId, storeId, event)
    shown.push(known)
    seen.add(event.id)
  }

  shown.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  return {
    customerId,
    storeId,
    openingBalance: checkpoint.checkpointAt ? checkpoint.saldoAcumulado : 0,
    balance: roundMoney(balance),
    events: shown,
    confirmed,
    cloudBalance: confirmed ? cloudBalance : null,
  }
}

function sortedEvents(events: CustomerLedgerEvent[]): CustomerLedgerEvent[] {
  return [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

/** Sin Firebase: el libro local es todo. */
function localLedger(customerId: string, storeId: string, events: CustomerLedgerEvent[]): CustomerStoreLedger {
  const sorted = sortedEvents(events)
  const balance = sorted.reduce(
    (sum, event) => applyCustomerEventToSaldo(sum, event.eventType, event.amount),
    0,
  )
  return {
    customerId,
    storeId,
    openingBalance: 0,
    balance: roundMoney(balance),
    events: sorted,
    confirmed: true,
    cloudBalance: null,
  }
}

/**
 * La nube no contestó: el último saldo que confirmó más lo que esta PC no
 * subió. Si nunca confirmó este par, la suma local, también sin confirmar.
 * Se muestran los movimientos que tiene esta PC.
 */
function unconfirmedLedger(
  customerId: string,
  storeId: string,
  events: CustomerLedgerEvent[],
  lastConfirmed: number | null,
): CustomerStoreLedger {
  const sorted = sortedEvents(events)
  const pending = sorted.filter(event => event.syncedAt == null)
  const balance = lastConfirmed != null
    ? pending.reduce((sum, event) => applyCustomerEventToSaldo(sum, event.eventType, event.amount), lastConfirmed)
    : sorted.reduce((sum, event) => applyCustomerEventToSaldo(sum, event.eventType, event.amount), 0)
  return {
    customerId,
    storeId,
    openingBalance: 0,
    balance: roundMoney(balance),
    events: sorted,
    confirmed: false,
    cloudBalance: null,
  }
}

/**
 * Un renglón por cliente y local. El filtro de local lo hace quien llama.
 */
export function buildCustomerStoreLedgers(input: {
  firebaseOn: boolean
  pairs: CustomerLedgerPair[]
  localEvents: CustomerLedgerEvent[]
  remoteByKey?: ReadonlyMap<string, CustomerRemoteSlice>
  /** Último saldo confirmado por la nube, por `customerSnapshotKey`. */
  lastConfirmed?: ReadonlyMap<string, number>
}): CustomerStoreLedger[] {
  const localByKey = new Map<string, CustomerLedgerEvent[]>()
  for (const event of input.localEvents) {
    const key = pairKey(event.customerId, event.storeId)
    const list = localByKey.get(key)
    if (list) list.push(event)
    else localByKey.set(key, [event])
  }

  const pairByKey = new Map<string, CustomerLedgerPair>()
  if (input.firebaseOn) {
    for (const pair of input.pairs) {
      if (pair.checkpoint.kind !== 'customer') continue
      pairByKey.set(pairKey(pair.customerId, pair.storeId), pair)
    }
  }

  const keys = new Set<string>([...localByKey.keys(), ...pairByKey.keys()])
  if (input.firebaseOn && input.remoteByKey) {
    for (const key of input.remoteByKey.keys()) keys.add(key)
  }

  const ledgers: CustomerStoreLedger[] = []
  for (const key of keys) {
    const sep = key.indexOf('\0')
    const customerId = key.slice(0, sep)
    const storeId = key.slice(sep + 1)
    const local = localByKey.get(key) ?? []
    if (!input.firebaseOn) {
      ledgers.push(localLedger(customerId, storeId, local))
      continue
    }
    const pair = pairByKey.get(key)
    if (pair && pair.confirmed !== false) {
      ledgers.push(sharedLedger(customerId, storeId, pair.checkpoint, pair.events, local, [], true))
      continue
    }
    const remote = input.remoteByKey?.get(key)
    if (remote) {
      ledgers.push(sharedLedger(
        customerId,
        storeId,
        remote.checkpoint,
        remote.events,
        local,
        remote.display,
        true,
      ))
      continue
    }
    // El listener sin conexión todavía tiene el último saldo que vio.
    if (pair) {
      ledgers.push(sharedLedger(customerId, storeId, pair.checkpoint, pair.events, local, [], false))
      continue
    }
    ledgers.push(unconfirmedLedger(
      customerId,
      storeId,
      local,
      input.lastConfirmed?.get(customerSnapshotKey(customerId, storeId)) ?? null,
    ))
  }
  return ledgers
}

export function customerSnapshotKey(customerId: string, storeId: string): string {
  return `${customerId}\0${storeId}`
}
