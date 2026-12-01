import type { ShiftSaleRow } from '../types/hw-api'
import { formatARS } from './datetime'

const METHOD_NAME: Record<'debit' | 'wallet' | 'credit', string> = {
  debit: 'débito',
  wallet: 'billetera',
  credit: 'crédito',
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

function joinEs(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
}

function drawerClauses(sale: ShiftSaleRow): string[] {
  const clauses: string[] = []
  if (sale.cashAmount > 0) {
    clauses.push(`Los ${formatARS(sale.cashAmount)} de efectivo dejan de contar en la caja`)
  }
  const providerAmount = sale.payments
    .filter(pay => pay.method === 'provider')
    .reduce((sum, pay) => sum + pay.amount, 0)
  if (providerAmount > 0) {
    clauses.push(`Los ${formatARS(providerAmount)} a cuenta de proveedor vuelven a su deuda`)
  }
  const digitalAmount = sale.digitalAmount - providerAmount
  if (digitalAmount > 0) {
    const methods = [...new Set(sale.paymentMethods.filter(method => method !== 'cash' && method !== 'provider'))]
      .map(method => METHOD_NAME[method as keyof typeof METHOD_NAME])
    const which = methods.length > 0 ? ` de ${joinEs(methods)}` : ''
    clauses.push(`Los ${formatARS(digitalAmount)}${which} no estaban en la caja`)
  }
  return clauses
}

/** Qué va a pasar si confirma la anulación. */
export function cancelSaleNotice(sale: ShiftSaleRow): string {
  const time = formatTime(sale.createdAt)
  const clauses = drawerClauses(sale)
  if (sale.isDebt) {
    const paid = sale.payments.reduce((sum, payment) => sum + payment.amount, 0)
    const pending = Math.max(0, sale.total - paid)
    const name = sale.customerName?.trim()
    const who = name ?? 'El cliente'
    const debt = sale.debtCancelledInFiados
      ? `La deuda de este fiado ya se canceló en Fiados, así que la cuenta de ${name ?? 'el cliente'} no cambia`
      : `${who} deja de deber los ${formatARS(pending)} de este fiado`
    const head = `Se anula la venta de las ${time}.`
    return [head, ...clauses.map(clause => `${clause}.`), `${debt}.`].join(' ')
  }

  if (clauses.length === 0) return `Se anula la venta de las ${time}.`
  return `Se anula la venta de las ${time}. ${clauses.map(clause => `${clause}.`).join(' ')}`
}
