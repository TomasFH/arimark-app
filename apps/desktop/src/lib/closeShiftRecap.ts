/**
 * Datos del resumen que se muestra DESPUÉS de confirmar el cierre de caja:
 * cómo dio la caja, la cuenta del efectivo y el resto agrupado en tarjetas.
 * La pregunta “¿cerrar?” es otro modal; este es el recap post-cierre.
 */
import type { ShiftCashStatus } from '@carniceria/shared'

export interface CloseRecapLine {
  label: string
  value: string
  indent?: boolean
  /** Total del grupo: va separado y en negrita. */
  total?: boolean
  /** Lleva texto escrito por la cajera: se corta con «…» si no entra. */
  freeText?: boolean
}

export interface CloseRecapResult {
  kind: ShiftCashStatus['kind']
  title: string
  /** Cuánto faltó o sobró. Sin diferencia no hay número. */
  detail?: string
}

export interface CloseRecapGroup {
  title: string
  lines: CloseRecapLine[]
}

export interface CloseShiftRecap {
  shiftLabel: string
  result: CloseRecapResult
  /** Efectivo esperado − entregado = debería quedar. */
  account: CloseRecapLine[]
  left: CloseRecapLine
  groups: CloseRecapGroup[]
  notes: string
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

function pushIfAny(lines: CloseRecapLine[], label: string, amount: number, indent?: boolean): void {
  if (amount > 0) lines.push({ label, value: formatRecapMoney(amount), indent })
}

/** Lo que pasó en el turno: no cambia con lo que se escribe al cerrar. */
export interface ShiftFigures {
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
}

export interface CloseRecapInput extends ShiftFigures {
  /** Lo entregado al cerrar (sin las parciales). */
  deliveredAmount: number
  deliveredTo: string
  countedRegister: number
  diff: number
  /** Margen de la caja. Sin margen, solo exacto «Dio bien». */
  cashMargin?: number
  notes: string
}

/** Dentro del margen «Dio bien», con el número si hubo diferencia (diff positivo = sobró). */
function recapResult(diff: number, margin: number): CloseRecapResult {
  const amount = formatRecapMoney(Math.abs(diff))
  if (Math.abs(Math.round(diff)) <= margin) {
    if (Math.round(diff) === 0) return { kind: 'ok', title: 'Dio bien' }
    return { kind: 'ok', title: 'Dio bien', detail: `${diff > 0 ? 'Sobraron' : 'Faltaron'} ${amount}` }
  }
  return diff > 0
    ? { kind: 'over', title: 'Sobró', detail: amount }
    : { kind: 'short', title: 'Faltó', detail: amount }
}

function salesLines(input: ShiftFigures): CloseRecapLine[] {
  const lines: CloseRecapLine[] = [
    { label: methodLabel('Efectivo', input.cashSaleCount), value: formatRecapMoney(input.totalCashSales) },
  ]
  const digitalTotal = input.totalDebitSales + input.totalWalletSales + input.totalCreditSales
  if (digitalTotal > 0) {
    lines.push({ label: methodLabel('Digital', input.digitalSaleCount), value: formatRecapMoney(digitalTotal) })
    pushIfAny(lines, methodLabel('Débito', input.debitSaleCount), input.totalDebitSales, true)
    pushIfAny(lines, methodLabel('Billetera virtual', input.walletSaleCount), input.totalWalletSales, true)
    pushIfAny(lines, methodLabel('Crédito', input.creditSaleCount), input.totalCreditSales, true)
  }
  pushIfAny(lines, 'A cuenta de proveedor', input.totalProviderAccountSales ?? 0)
  lines.push({ label: 'Total vendido', value: formatRecapMoney(input.totalRevenue), total: true })
  return lines
}

function deliveryLines(input: CloseRecapInput, deliveredLabel: string): CloseRecapLine[] {
  const partial = input.partialDeliveredTotal ?? 0
  const sobre = input.sobreAparteTotal ?? 0
  if (partial <= 0 && sobre <= 0) return []
  const lines: CloseRecapLine[] = []
  if (input.deliveredAmount > 0) {
    lines.push({ label: deliveredLabel, value: formatRecapMoney(input.deliveredAmount), freeText: true })
  }
  pushIfAny(lines, 'Entregas parciales', partial)
  pushIfAny(lines, 'Efectivo por digital', sobre)
  lines.push({
    label: 'Total entregado',
    value: formatRecapMoney(input.deliveredAmount + partial + sobre),
    total: true,
  })
  return lines
}

function movementLines(input: ShiftFigures): CloseRecapLine[] {
  const lines: CloseRecapLine[] = []
  pushIfAny(lines, 'Gastos', input.totalExpenses)
  pushIfAny(lines, 'Ingresos', input.totalCashInjects)
  pushIfAny(lines, 'Cobranzas de fiado (efectivo)', input.totalCashDebtPayments)
  return lines
}

function debtAndDepositLines(input: ShiftFigures): CloseRecapLine[] {
  const lines: CloseRecapLine[] = []
  if (input.debtsCount > 0) {
    lines.push({ label: `Fiados (${input.debtsCount})`, value: formatRecapMoney(input.totalDebts) })
  }
  if (input.depositsCount > 0) {
    lines.push({
      label: `Señas (${input.depositsCount})`,
      value: formatRecapMoney(input.totalCashDeposits + input.totalDigitalDeposits),
    })
    pushIfAny(lines, 'Señas en efectivo', input.totalCashDeposits, true)
    pushIfAny(lines, 'Señas débito', input.totalDebitDeposits, true)
    pushIfAny(lines, 'Señas billetera virtual', input.totalWalletDeposits, true)
    pushIfAny(lines, 'Señas crédito', input.totalCreditDeposits, true)
  }
  return lines
}

/** Las tarjetas del turno mientras se cierra. La entrega va aparte, porque se está escribiendo. */
export function buildShiftFigureGroups(input: ShiftFigures): CloseRecapGroup[] {
  return [
    { title: `Ventas (${input.salesCount})`, lines: salesLines(input) },
    { title: 'Otros movimientos', lines: movementLines(input) },
    { title: 'Fiados y señas', lines: debtAndDepositLines(input) },
  ].filter(group => group.lines.length > 0)
}

export function buildCloseShiftRecap(input: CloseRecapInput): CloseShiftRecap {
  const deliveredLabel = input.deliveredTo ? `Entregado al cerrar a ${input.deliveredTo}` : 'Entregado al cerrar'
  const account: CloseRecapLine[] = [
    { label: 'Efectivo esperado', value: formatRecapMoney(input.cashInHand) },
  ]
  if (input.deliveredAmount > 0) {
    account.push(
      { label: deliveredLabel, value: `− ${formatRecapMoney(input.deliveredAmount)}`, freeText: true },
      // Lo mismo contra lo que se midió la diferencia al cerrar.
      { label: 'Debería quedar', value: formatRecapMoney(input.countedRegister - input.diff), total: true },
    )
  }

  return {
    shiftLabel: input.shiftType === 'morning' ? 'Turno mañana' : 'Turno tarde',
    result: recapResult(input.diff, input.cashMargin ?? 0),
    account,
    left: { label: 'Queda en la caja', value: formatRecapMoney(input.countedRegister) },
    groups: [
      { title: `Ventas (${input.salesCount})`, lines: salesLines(input) },
      { title: 'Entrega', lines: deliveryLines(input, deliveredLabel) },
      { title: 'Otros movimientos', lines: movementLines(input) },
      { title: 'Fiados y señas', lines: debtAndDepositLines(input) },
    ].filter(group => group.lines.length > 0),
    notes: input.notes,
  }
}
