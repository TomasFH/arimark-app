/** Etiquetas y estilos de los medios de pago, compartidos entre vistas de ventas. */
/** Medios de cobro con plata: efectivo, tarjeta y billetera. */
export type PaymentMethod = 'cash' | 'debit' | 'wallet' | 'credit'

/** Cómo se cobró una venta: un medio con plata o «a cuenta de proveedor». */
export type SaleMethod = PaymentMethod | 'provider'

export const PAYMENT_LABELS: Record<SaleMethod, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera Virtual',
  credit: 'Crédito',
  provider: 'A cuenta de proveedor',
}

export const PAYMENT_SHORT: Record<SaleMethod, string> = {
  cash: '💵',
  debit: '💳',
  wallet: '📱',
  credit: '💳',
  provider: '📒',
}

/** Resume los medios de pago de una venta en una etiqueta legible. */
export function summarizePaymentMethods(methods: SaleMethod[]): string {
  const unique = [...new Set(methods)]
  if (unique.length === 0) return '—'
  if (unique.length === 1) return PAYMENT_LABELS[unique[0]!]
  return 'Combinado'
}
