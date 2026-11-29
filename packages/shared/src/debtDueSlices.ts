import { civilDayFromStoredDue, dueIsOverdue } from './dueDay'

const EPS = 0.01

export interface DebtSliceEvent {
  id: string
  eventType: 'created' | 'partial_payment' | 'paid' | 'cancelled' | 'reopened'
  amount: number
  dueDate: string | null
  saleId?: string | null
  createdAt: string
}

export interface CustomerDueState {
  nextDueDay: string | null
  overdue: boolean
  /** Altas que todavía tienen plata y una fecha. Las saldadas no entran. */
  labeledEventIds: ReadonlySet<string>
}

interface Slice {
  eventId: string | null
  saleId: string | null
  remaining: number
  dueDay: string | null
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function consume(slices: Slice[], amount: number, only?: (slice: Slice) => boolean): number {
  let left = amount
  for (const slice of slices) {
    if (left <= EPS) break
    if (slice.remaining <= EPS) continue
    if (only && !only(slice)) continue
    const used = Math.min(slice.remaining, left)
    slice.remaining = round2(slice.remaining - used)
    left = round2(left - used)
  }
  return left
}

/**
 * La fecha del cliente sale de los tramos que siguen con plata.
 * Deuda anterior es el primer tramo. Un pago o una cancelación los consumen.
 * Con saldo cero no hay vencimiento.
 */
export function customerDueState(args: {
  events: DebtSliceEvent[]
  openingBalance: number
  balance: number
  now: Date
}): CustomerDueState {
  const slices: Slice[] = []
  let credit = args.openingBalance < -EPS ? round2(-args.openingBalance) : 0
  if (args.openingBalance > EPS) {
    slices.push({
      eventId: null,
      saleId: null,
      remaining: round2(args.openingBalance),
      dueDay: null,
    })
  }

  const ordered = [...args.events].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (const event of ordered) {
    if (event.eventType === 'created' || event.eventType === 'reopened') {
      let amount = round2(Math.max(0, event.amount))
      if (credit > EPS) {
        const used = Math.min(credit, amount)
        credit = round2(credit - used)
        amount = round2(amount - used)
      }
      if (amount > EPS) {
        slices.push({
          eventId: event.id,
          saleId: event.saleId ?? null,
          remaining: amount,
          dueDay: civilDayFromStoredDue(event.dueDate),
        })
      }
      continue
    }
    if (event.eventType === 'partial_payment' || event.eventType === 'paid' || event.eventType === 'cancelled') {
      let left = round2(Math.abs(event.amount))
      if (event.eventType === 'cancelled' && event.saleId) {
        left = consume(slices, left, slice => slice.saleId === event.saleId)
      }
      consume(slices, left)
    }
  }

  if (args.balance <= EPS) {
    return { nextDueDay: null, overdue: false, labeledEventIds: new Set() }
  }

  const open = slices
    .filter(slice => slice.remaining > EPS && slice.dueDay != null && slice.eventId != null)
    .sort((a, b) => (a.dueDay! < b.dueDay! ? -1 : a.dueDay! > b.dueDay! ? 1 : 0))
  const nextDueDay = open[0]?.dueDay ?? null
  return {
    nextDueDay,
    overdue: Boolean(nextDueDay && dueIsOverdue(nextDueDay, args.now)),
    labeledEventIds: new Set(open.map(slice => slice.eventId!)),
  }
}
