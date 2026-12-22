import type { CashDiscountQuote } from '@carniceria/shared'

export interface SplitCashBreakdown {
  percent: number
  /** Lo pagado en efectivo, con la seña en efectivo adentro, y la parte de la compra que cubre. */
  cashPays: number
  cashCovers: number
  discount: number
  /** Medios digitales, sin descuento. Vacío si el efectivo cubre todo. */
  digital: { label: string; amount: number }[]
  /** Toda la seña, y qué parte fue en efectivo y qué parte digital. */
  deposit: number
  depositCash: number
  depositDigital: number
  itemTotal: number
  /** Lo que vale la venta con el descuento, con la seña adentro. */
  total: number
  /** Lo que falta cobrar: total − seña. */
  due: number
}

function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

/**
 * Parte la compra entre lo que cubre el efectivo y lo digital, cada uno con su
 * parte de la seña, con los importes de `quote`: no recalcula el descuento, y las filas
 * siempre suman el total.
 */
export function splitCashBreakdown(input: {
  quote: CashDiscountQuote
  itemTotal: number
  deposit: number
  depositDigital: number
  /** Filas que no son efectivo, con el nombre del medio en minúscula. */
  digitalRows: { name: string; amount: number }[]
}): SplitCashBreakdown {
  const { quote, deposit } = input
  const itemTotal = Math.round(input.itemTotal)
  const depositDigital = Math.min(deposit, Math.max(0, Math.round(input.depositDigital)))
  const rest = Math.max(0, itemTotal - quote.discountBase - depositDigital)

  const byName = new Map<string, number>()
  for (const row of input.digitalRows) byName.set(row.name, (byName.get(row.name) ?? 0) + row.amount)
  const loaded = [...byName].filter(([, amount]) => amount > 0)
  const loadedSum = loaded.reduce((sum, [, amount]) => sum + amount, 0)

  let digital: SplitCashBreakdown['digital'] = []
  if (rest > 0) {
    if (loaded.length > 1 && Math.abs(loadedSum - rest) < 1) {
      digital = loaded.map(([label, amount]) => ({ label, amount: Math.round(amount) }))
      const others = digital.slice(0, -1).reduce((sum, row) => sum + row.amount, 0)
      digital[digital.length - 1]!.amount = rest - others
    } else {
      // Todavía no está repartido: una sola fila con lo que falta.
      const names = loaded.length > 0 && Math.abs(loadedSum - rest) < 1 ? loaded.map(([name]) => name) : [...byName.keys()]
      digital = [{ label: joinNames(names), amount: rest }]
    }
  }

  return {
    percent: quote.discountPercent,
    cashPays: quote.discountBase - quote.discountAmount,
    cashCovers: quote.discountBase,
    discount: quote.discountAmount,
    digital,
    deposit,
    depositCash: deposit - depositDigital,
    depositDigital,
    itemTotal,
    total: quote.discountedTotal,
    due: quote.amountDue,
  }
}

/** De dónde sale el efectivo de la línea: lo de ahora, la seña o las dos cosas. */
export function cashSourceText({ cashPays, depositCash }: SplitCashBreakdown): string {
  if (depositCash <= 0) return ' en efectivo'
  return cashPays > depositCash ? ' con la seña' : ' de seña en efectivo'
}
