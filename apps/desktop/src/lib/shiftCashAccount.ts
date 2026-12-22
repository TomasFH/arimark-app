/**
 * La caja de un turno como una suma, para leerla de arriba abajo en el Historial:
 * inicio + lo que entró − lo que salió = efectivo esperado, y al lado lo que se contó.
 * No calcula plata nueva: el esperado ya viene hecho en el resumen del turno.
 */
import { displayedCashLeft } from '@carniceria/shared'
import type { HistoryShiftDetail, PartialDeliveryRow } from '../types/hw-api'
import { toLocalTime } from './datetime'

export interface CashAccountLine {
  label: string
  /** Con signo: lo que sale va en negativo. Null = la cajera no lo anotó. */
  amount: number | null
}

export interface ShiftCashAccount {
  /** El primero es el efectivo al iniciar. Sumados dan `expected`. */
  movements: CashAccountLine[]
  expected: number
  /** Lo que se anotó al cerrar. Vacío con el turno abierto. */
  counted: CashAccountLine[]
  /** Entregas parciales más la del cierre. Null si no hubo parciales. */
  deliveredTotal: number | null
}

/** Suma de las entregas parciales que no se anularon. */
export function activePartialTotal(rows: readonly PartialDeliveryRow[] | null | undefined): number {
  return (rows ?? []).filter(d => !d.voidedAt).reduce((acc, d) => acc + d.amount, 0)
}

export function buildShiftCashAccount(
  summary: HistoryShiftDetail['summary'],
  shift: HistoryShiftDetail['shift'],
): ShiftCashAccount {
  const movements: CashAccountLine[] = [{ label: 'Efectivo al iniciar', amount: shift.openingCash }]
  const add = (label: string, amount: number) => {
    if (Math.round(amount) !== 0) movements.push({ label, amount })
  }
  // El resumen no trae los cobros de fiado en efectivo por separado, pero ya los
  // sumó en el esperado: son lo que queda al sacar todo lo demás.
  const debtCollected = summary.cashInHand - (
    shift.openingCash + summary.totalCashSales + summary.cashDeposits + summary.totalCashInjects - summary.totalExpenses
  )
  add('Ventas en efectivo', summary.totalCashSales)
  add('Señas en efectivo', summary.cashDeposits)
  add('Cobros de fiado en efectivo', debtCollected)
  add('Ingresos', summary.totalCashInjects)
  add('Gastos', -summary.totalExpenses)
  // Entregas parciales: ya salieron de la caja. Guardadas sumadas en lo entregado
  // y en el efectivo al cerrar; acá se muestran separadas.
  const partialTotal = activePartialTotal(shift.partialDeliveries)
  for (const d of (shift.partialDeliveries ?? []).filter(row => !row.voidedAt)) {
    const note = d.notes?.trim()
    add(`Entrega parcial ${toLocalTime(d.createdAt)}${note ? ` · ${note}` : ''}`, -d.amount)
  }

  const counted: CashAccountLine[] = []
  const left = displayedCashLeft(shift)
  if (left != null || shift.closedAt) counted.push({ label: 'Quedó en la caja', amount: left })
  const finalDelivered = shift.deliveredAmount != null ? shift.deliveredAmount - partialTotal : null
  if (finalDelivered != null && finalDelivered > 0) {
    const who = shift.deliveredTo?.trim()
    const base = partialTotal > 0 ? 'Entregó al cerrar' : 'Entregó'
    counted.push({ label: who ? `${base} a ${who}` : base, amount: finalDelivered })
  }
  const closing = shift.closingCash != null ? shift.closingCash - partialTotal : null
  if (closing != null && closing !== finalDelivered) counted.push({ label: 'Efectivo al cerrar', amount: closing })

  return {
    movements,
    expected: summary.cashInHand - partialTotal,
    counted,
    deliveredTotal: partialTotal > 0 && shift.deliveredAmount != null ? shift.deliveredAmount : null,
  }
}
