/**
 * Saldo de un proveedor en un local, el mismo criterio que Admin Hub.
 *
 * Con Firebase: checkpoint + eventos posteriores (listener en memoria, o la
 * lectura de ese par) más lo que esta PC todavía no subió. El historial
 * local ya plegado no se vuelve a sumar: en una PC puede faltar justo el
 * pago que quedó en el corte, o sobrar lo que la nube ya saldó.
 *
 * Si la nube no confirma, el saldo es el último que confirmó más lo que esta
 * PC no subió, marcado «sin confirmar». La suma de toda la historia local
 * solo se usa si esta PC nunca recibió un saldo de la nube para ese par.
 * Sin Firebase (dev): la suma local es el ledger completo y está confirmada.
 */

export interface ProviderBalanceEvent {
  type: 'debt' | 'payment'
  amount: number
  syncedAt?: string | null
}

/**
 * De dónde salió el saldo:
 * - `ledger`: sin Firebase, el libro local es todo.
 * - `live`: listener del login, conectado.
 * - `cloud`: lectura de la nube recién hecha.
 * - `last-known`: el último que confirmó la nube (sin internet).
 * - `local`: suma de lo que guardó esta PC; la nube nunca confirmó este par.
 */
export type DebtBalanceSource = 'ledger' | 'live' | 'cloud' | 'last-known' | 'local'

export interface DebtBalanceReading {
  balance: number
  confirmed: boolean
  source: DebtBalanceSource
  /** Cuándo la nube confirmó la base del saldo. Null si se desconoce. */
  lastConfirmedAt: string | null
}

/** Tiempo máximo para preguntarle un saldo a la nube. */
export const DEBT_BALANCE_READ_TIMEOUT_MS = 4_000

export const BALANCE_UNCONFIRMED_ERROR =
  'Saldo sin confirmar: falta internet. Probá de nuevo cuando vuelva la conexión.'

export function sumProviderEvents(events: Array<Pick<ProviderBalanceEvent, 'type' | 'amount'>>): number {
  return events.reduce(
    (sum, ev) => sum + (ev.type === 'debt' ? Number(ev.amount) : -Number(ev.amount)),
    0,
  )
}

export function providerBalanceFromSources(input: {
  firebaseOn: boolean
  /** Lo que tiene el listener para este par. Null si no lo tiene. */
  live: { balance: number; confirmed: boolean } | null
  /** Checkpoint + cola recién leídos de la nube. Null si no se consultó o falló. */
  remoteBalance: number | null
  /** Último saldo que la nube confirmó y quedó guardado en esta PC. */
  snapshot: { balance: number; confirmedAt: string } | null
  events: ProviderBalanceEvent[]
}): DebtBalanceReading {
  if (!input.firebaseOn) {
    return { balance: sumProviderEvents(input.events), confirmed: true, source: 'ledger', lastConfirmedAt: null }
  }
  const pending = sumProviderEvents(input.events.filter(ev => ev.syncedAt == null))
  const now = new Date().toISOString()
  if (input.live?.confirmed) {
    return { balance: input.live.balance + pending, confirmed: true, source: 'live', lastConfirmedAt: now }
  }
  if (input.remoteBalance != null) {
    return { balance: input.remoteBalance + pending, confirmed: true, source: 'cloud', lastConfirmedAt: now }
  }
  // El listener sin conexión guarda el último saldo que vio; la copia en disco sirve al abrir sin internet.
  const base = input.live?.balance ?? input.snapshot?.balance ?? null
  if (base != null) {
    return {
      balance: base + pending,
      confirmed: false,
      source: 'last-known',
      lastConfirmedAt: input.snapshot?.confirmedAt ?? null,
    }
  }
  return { balance: sumProviderEvents(input.events), confirmed: false, source: 'local', lastConfirmedAt: null }
}

export class DebtBalanceTimeoutError extends Error {
  constructor(ms: number) {
    super(`La nube no contestó en ${ms} ms`)
    this.name = 'DebtBalanceTimeoutError'
  }
}

/** Corta la espera de una lectura a la nube. La lectura sigue, pero ya no se usa. */
export function withDebtReadTimeout<T>(
  promise: Promise<T>,
  ms: number = DEBT_BALANCE_READ_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new DebtBalanceTimeoutError(ms)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}
