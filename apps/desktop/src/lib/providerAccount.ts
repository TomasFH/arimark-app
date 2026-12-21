import type { ProviderAccountHistory, ProviderDebtEventRow } from '../types/hw-api'

/**
 * El historial nuevo es { openings, events }. Un proceso principal anterior
 * devolvía solo la lista de movimientos. Sin este paso, `for...of account.openings`
 * tira "account.openings is not iterable".
 */
export function normalizeProviderAccount(
  data: ProviderAccountHistory | ProviderDebtEventRow[] | null | undefined,
): ProviderAccountHistory {
  if (Array.isArray(data)) return { openings: [], events: data, confirmed: true }
  return {
    openings: Array.isArray(data?.openings) ? data.openings : [],
    events: Array.isArray(data?.events) ? data.events : [],
    // Un proceso principal anterior no lo mandaba: era el saldo de siempre.
    confirmed: data?.confirmed !== false,
    unconfirmedBalances: Array.isArray(data?.unconfirmedBalances) ? data.unconfirmedBalances : undefined,
  }
}

function isPlainAbono(evt: ProviderDebtEventRow): boolean {
  return evt.type === 'payment'
    && (evt.role == null || evt.role === 'abono')
    && evt.expenseId != null
    && !evt.notes?.trim()
}

/**
 * Un pago que cubre la visita y parte de la deuda vieja se guarda en dos
 * abonos del mismo gasto. La cuenta lo muestra como uno solo, como lo pagó
 * la cajera. Solo junta al mostrar: lo guardado no cambia.
 * Recibe los movimientos en orden cronológico, con el saldo ya calculado.
 */
export function joinSplitPayments<T extends ProviderDebtEventRow & { runningBalance: number }>(lines: T[]): T[] {
  const joined: T[] = []
  for (const evt of lines) {
    const prev = joined[joined.length - 1]
    if (
      prev
      && isPlainAbono(prev)
      && isPlainAbono(evt)
      && prev.expenseId === evt.expenseId
      && prev.storeId === evt.storeId
      && prev.createdAt === evt.createdAt
    ) {
      joined[joined.length - 1] = {
        ...prev,
        amount: prev.amount + evt.amount,
        runningBalance: evt.runningBalance,
        intakeId: prev.intakeId ?? evt.intakeId,
        intakeCreatedAt: prev.intakeCreatedAt ?? evt.intakeCreatedAt,
      }
      continue
    }
    joined.push(evt)
  }
  return joined
}
