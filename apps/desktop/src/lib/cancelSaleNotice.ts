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

/** Qué va a pasar si confirma la anulación. El fiado con pago no llega acá. */
export function cancelSaleNotice(sale: ShiftSaleRow): string {
  const time = formatTime(sale.createdAt)
  if (sale.isDebt) {
    const debt = `la deuda de ${formatARS(sale.total)}`
    const name = sale.customerName?.trim()
    return name
      ? `Se anula la venta de las ${time} y se le devuelve ${debt} a ${name}.`
      : `Se anula la venta de las ${time} y se le devuelve ${debt}.`
  }

  const parts: string[] = [`Se anula la venta de las ${time}.`]
  if (sale.cashAmount > 0) {
    parts.push(`Los ${formatARS(sale.cashAmount)} de efectivo dejan de contar en la caja.`)
  }
  if (sale.digitalAmount > 0) {
    const methods = [...new Set(sale.paymentMethods.filter(method => method !== 'cash'))]
      .map(method => METHOD_NAME[method])
    const which = methods.length > 0 ? ` de ${joinEs(methods)}` : ''
    parts.push(`Los ${formatARS(sale.digitalAmount)}${which} no estaban en la caja.`)
  }
  return parts.join(' ')
}
