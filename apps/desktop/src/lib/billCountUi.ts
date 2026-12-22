import {
  ARS_BILL_DENOMINATIONS,
  compactBillLines,
  formatBillDenomination,
  type BillLine,
} from '@carniceria/shared'
import { formatNumericInputValue, parseSumInput } from './numericInput'

export type BillField = 'quantity' | 'total'

/** Cantidad y monto van unidos: escribir uno completa el otro. Los dos aceptan sumas ("10+2"). */
export interface BillRowState {
  denomination: number
  quantity: string
  total: string
  totalError: string | null
}

export function emptyBillRows(): BillRowState[] {
  return ARS_BILL_DENOMINATIONS.map(d => ({
    denomination: d,
    quantity: '',
    total: '',
    totalError: null,
  }))
}

export function billRowsFromLines(lines: BillLine[]): BillRowState[] {
  const qty = new Map(compactBillLines(lines).map(l => [l.denomination, l.quantity]))
  return ARS_BILL_DENOMINATIONS.map(d => {
    const q = qty.get(d) ?? 0
    return {
      denomination: d,
      quantity: q > 0 ? formatNumericInputValue(String(q)) : '',
      total: q > 0 ? formatNumericInputValue(String(d * q)) : '',
      totalError: null,
    }
  })
}

/** El renglón con un campo recién escrito y el otro completado. */
function linkedRow(row: BillRowState, field: BillField, value: string): BillRowState {
  const amount = parseSumInput(value)
  if (field === 'quantity') {
    const total = amount === null ? '' : formatNumericInputValue(String(amount * row.denomination))
    return { ...row, quantity: value, total, totalError: null }
  }
  if (amount === null) return { ...row, quantity: '', total: value, totalError: null }
  if (amount % row.denomination !== 0) {
    return { ...row, quantity: '', total: value, totalError: `Debe ser múltiplo de ${formatBillDenomination(row.denomination)}` }
  }
  return { ...row, quantity: formatNumericInputValue(String(amount / row.denomination)), total: value, totalError: null }
}

export function updateBillRows(rows: BillRowState[], denomination: number, field: BillField, value: string): BillRowState[] {
  return rows.map(row => (row.denomination === denomination ? linkedRow(row, field, value) : row))
}

/** Un renglón guardado. Los de antes podían traer un solo campo: manda la cantidad si está. */
export function restoreBillRow(row: BillRowState, saved: { quantity: string; total: string }): BillRowState {
  return saved.quantity !== '' ? linkedRow(row, 'quantity', saved.quantity) : linkedRow(row, 'total', saved.total)
}

/** Los billetes contados. Un monto que no es múltiplo no tiene cantidad y no entra. */
export function billRowsToLines(rows: BillRowState[]): BillLine[] {
  return compactBillLines(rows.map(r => ({ denomination: r.denomination, quantity: parseSumInput(r.quantity) ?? 0 })))
}

export function billRowsCountedTotal(rows: BillRowState[]): number {
  return rows.reduce((acc, r) => acc + (parseSumInput(r.total) ?? 0), 0)
}

/** Algún monto no es múltiplo de su billete. */
export function billRowsHaveError(rows: BillRowState[]): boolean {
  return rows.some(r => r.totalError !== null)
}

/**
 * Margen de la caja que se acepta sin alarmar (decidido el 2026-12-10, $1.000 para todos).
 * Cuando exista el ajuste de los jefes en «Gestión de locales», sale de ahí.
 */
export const DEFAULT_CASH_MARGIN = 1000

export type BillCountComparison =
  | { kind: 'even' }
  | { kind: 'over' | 'short'; amount: number; beyondMargin: boolean }

/** Contado contra lo que tiene que haber. Solo pasa del margen si lo supera (no si lo iguala). */
export function compareBillCount(
  counted: number,
  expected: number,
  margin: number = DEFAULT_CASH_MARGIN,
): BillCountComparison {
  const diff = counted - expected
  if (diff === 0) return { kind: 'even' }
  const amount = Math.abs(diff)
  return { kind: diff > 0 ? 'over' : 'short', amount, beyondMargin: amount > margin }
}

/** Alguna fila tiene algo escrito (aunque sea 0). */
export function billRowsHaveInput(rows: BillRowState[]): boolean {
  return rows.some(r => r.quantity !== '' || r.total !== '')
}

export function cashAmountToInput(amount: number): string {
  if (amount <= 0) return '0'
  return formatNumericInputValue(String(amount))
}
