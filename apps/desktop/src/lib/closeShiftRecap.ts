/**
 * Líneas del resumen que se muestra DESPUÉS de confirmar el cierre de caja.
 * La pregunta “¿cerrar?” es otro modal; este es el recap post-cierre.
 */
import { shiftCashStatusText, type ShiftCashStatus } from '@carniceria/shared'
export interface CloseRecapLine {
  label: string
  value: string
  indent?: boolean
  tone?: 'default' | 'emphasis' | 'ok' | 'info' | 'bad'
}

export function formatRecapMoney(n: number): string {
  return `$${n.toLocaleString('es-AR')}`
}

function ventaCount(count: number): string {
  return count === 1 ? '1 venta' : `${count} ventas`
}

function methodLabel(name: string, count: number | undefined): string {
  return count ? `${name} (${ventaCount(count)})` : name
}

export interface CloseRecapInput {
  shiftType: 'morning' | 'evening'
  salesCount: number
  totalRevenue: number
  totalCashSales: number
  totalDebitSales: number
  totalWalletSales: number
  totalCreditSales: number
  cashSaleCount?: number
  digitalSaleCount?: number
  debitSaleCount?: number
  walletSaleCount?: number
  creditSaleCount?: number
  totalExpenses: number
  totalCashInjects: number
  totalCashDebtPayments: number
  debtsCount: number
  totalDebts: number
  depositsCount: number
  totalCashDeposits: number
  totalDebitDeposits: number
  totalWalletDeposits: number
  totalCreditDeposits: number
  totalDigitalDeposits: number
  cashInHand: number
  /** Sobre aparte. No entra en el efectivo esperado. */
  sobreAparteTotal?: number
  /** Ventas a cuenta de proveedor. No entran en el efectivo esperado. */
  totalProviderAccountSales?: number
  /** Entregas parciales durante el turno. Ya están restadas del efectivo esperado. */
  partialDeliveredTotal?: number
  /** Lo entregado al cerrar (sin las parciales). */
  deliveredAmount: number
  deliveredTo: string
  countedRegister: number
  diff: number
  /** Margen de la caja. Sin margen, solo exacto «Dio bien». */
  cashMargin?: number
  notes: string
}

export function buildCloseShiftRecapLines(input: CloseRecapInput): CloseRecapLine[] {
  const lines: CloseRecapLine[] = [
    { label: 'Turno', value: input.shiftType === 'morning' ? 'Mañana' : 'Tarde' },
    { label: 'Ventas', value: String(input.salesCount) },
    { label: 'Total vendido', value: formatRecapMoney(input.totalRevenue) },
    {
      label: input.cashSaleCount ? `Cobrado en efectivo (${ventaCount(input.cashSaleCount)})` : 'Cobrado en efectivo',
      value: formatRecapMoney(input.totalCashSales),
    },
  ]

  const digitalTotal = input.totalDebitSales + input.totalWalletSales + input.totalCreditSales
  if (digitalTotal > 0) {
    lines.push({
      label: input.digitalSaleCount ? `Cobrado digital (${ventaCount(input.digitalSaleCount)})` : 'Cobrado digital',
      value: formatRecapMoney(digitalTotal),
    })
    if (input.totalDebitSales > 0) {
      lines.push({ label: methodLabel('Débito', input.debitSaleCount), value: formatRecapMoney(input.totalDebitSales), indent: true })
    }
    if (input.totalWalletSales > 0) {
      lines.push({ label: methodLabel('Billetera virtual', input.walletSaleCount), value: formatRecapMoney(input.totalWalletSales), indent: true })
    }
    if (input.totalCreditSales > 0) {
      lines.push({ label: methodLabel('Crédito', input.creditSaleCount), value: formatRecapMoney(input.totalCreditSales), indent: true })
    }
  }
  if ((input.totalProviderAccountSales ?? 0) > 0) {
    lines.push({ label: 'A cuenta de proveedor', value: formatRecapMoney(input.totalProviderAccountSales ?? 0) })
  }
  if (input.totalExpenses > 0) {
    lines.push({ label: 'Gastos', value: formatRecapMoney(input.totalExpenses) })
  }
  if (input.totalCashInjects > 0) {
    lines.push({ label: 'Ingresos', value: formatRecapMoney(input.totalCashInjects) })
  }
  if (input.totalCashDebtPayments > 0) {
    lines.push({ label: 'Cobranzas de fiado (efectivo)', value: formatRecapMoney(input.totalCashDebtPayments) })
  }
  if (input.debtsCount > 0) {
    lines.push({
      label: `Fiados (${input.debtsCount})`,
      value: formatRecapMoney(input.totalDebts),
    })
  }
  if (input.depositsCount > 0) {
    lines.push({
      label: `Señas (${input.depositsCount})`,
      value: formatRecapMoney(input.totalCashDeposits + input.totalDigitalDeposits),
    })
    if (input.totalCashDeposits > 0) {
      lines.push({ label: 'Señas en efectivo', value: formatRecapMoney(input.totalCashDeposits), indent: true })
    }
    if (input.totalDebitDeposits > 0) {
      lines.push({ label: 'Señas Débito', value: formatRecapMoney(input.totalDebitDeposits), indent: true })
    }
    if (input.totalWalletDeposits > 0) {
      lines.push({ label: 'Señas Billetera Virtual', value: formatRecapMoney(input.totalWalletDeposits), indent: true })
    }
    if (input.totalCreditDeposits > 0) {
      lines.push({ label: 'Señas Crédito', value: formatRecapMoney(input.totalCreditDeposits), indent: true })
    }
  }

  lines.push({
    label: 'Efectivo esperado',
    value: formatRecapMoney(input.cashInHand),
    tone: 'emphasis',
  })

  if (input.deliveredAmount > 0) {
    lines.push({
      label: input.deliveredTo ? `Entregado a ${input.deliveredTo}` : 'Monto entregado',
      value: formatRecapMoney(input.deliveredAmount),
    })
  }
  const partial = input.partialDeliveredTotal ?? 0
  const sobre = input.sobreAparteTotal ?? 0
  if (partial > 0) {
    lines.push({ label: 'Entregas parciales', value: formatRecapMoney(partial) })
  }
  if (sobre > 0) {
    lines.push({ label: 'Efectivo por digital', value: formatRecapMoney(sobre) })
  }
  if (partial > 0 || sobre > 0) {
    lines.push({
      label: 'Total a los dueños',
      value: formatRecapMoney(input.deliveredAmount + partial + sobre),
    })
  }
  lines.push({ label: 'Queda en la caja', value: formatRecapMoney(input.countedRegister) })
  // diff: positivo = sobró. Dentro del margen, «Dio bien» con el número al lado.
  const difference = -Math.round(input.diff)
  const margin = input.cashMargin ?? 0
  if (Math.abs(difference) <= margin) {
    const status: ShiftCashStatus = { kind: 'ok', difference }
    lines.push({ label: 'Caja', value: shiftCashStatusText(status, formatRecapMoney), tone: 'ok' })
  } else if (input.diff > 0) {
    lines.push({ label: 'Sobró', value: formatRecapMoney(input.diff), tone: 'info' })
  } else {
    lines.push({ label: 'Faltó', value: formatRecapMoney(Math.abs(input.diff)), tone: 'bad' })
  }
  if (input.notes) {
    lines.push({ label: 'Notas', value: input.notes })
  }

  return lines
}
