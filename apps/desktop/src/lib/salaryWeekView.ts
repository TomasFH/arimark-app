/**
 * Armado de la vista de liquidación (semana civil, snapshot, merge local/remoto).
 * El pago en sí lo valida el handler IPC; acá solo se decide qué mostrar y si la UI ofrece Pagar.
 */
import type { SalaryPaymentRow, SalaryValeSnapshotItem } from '../types/hw-api'
import { toLocalDateTime, utcToLocalYmd } from './datetime'

export interface SalaryValeLine {
  id: string
  amount: number
  description: string | null
  paidAt: string
  storeId: string | null
}

export function valeInLocalWeek(paidAt: string, weekStart: string, weekEnd: string): boolean {
  const ymd = utcToLocalYmd(paidAt)
  return ymd !== '' && ymd >= weekStart && ymd <= weekEnd
}

export function snapshotToValeLines(items: SalaryValeSnapshotItem[] | null): SalaryValeLine[] {
  if (!items) return []
  return items.map(v => ({
    id: v.id,
    amount: v.amount,
    description: v.description,
    paidAt: v.paidAt,
    storeId: null,
  }))
}

/** Local pisa remoto si el mismo empleado tiene pago en los dos. */
/** Todos los pagos de la semana, sin repetir: lo de esta PC le gana a la nube. */
function unionSalaryPayments(local: SalaryPaymentRow[], remote: SalaryPaymentRow[]): SalaryPaymentRow[] {
  const byId = new Map<string, SalaryPaymentRow>()
  for (const p of remote) byId.set(p.id, p)
  for (const p of local) byId.set(p.id, p)
  return [...byId.values()]
}

/** El pago vigente de cada empleado. Los anulados no cuentan: la semana queda pendiente. */
export function mergeSalaryPayments(
  local: SalaryPaymentRow[],
  remote: SalaryPaymentRow[],
): Map<string, SalaryPaymentRow> {
  const byEmp = new Map<string, SalaryPaymentRow>()
  for (const p of unionSalaryPayments(local, remote)) {
    if (!p.voidedAt) byEmp.set(p.employeeId, p)
  }
  return byEmp
}

/** Pagos anulados de cada empleado, del más nuevo al más viejo. */
export function voidedSalaryPaymentsByEmployee(
  local: SalaryPaymentRow[],
  remote: SalaryPaymentRow[],
): Map<string, SalaryPaymentRow[]> {
  const byEmp = new Map<string, SalaryPaymentRow[]>()
  for (const p of unionSalaryPayments(local, remote)) {
    if (!p.voidedAt) continue
    byEmp.set(p.employeeId, [...(byEmp.get(p.employeeId) ?? []), p])
  }
  for (const list of byEmp.values()) list.sort((a, b) => b.paidAt.localeCompare(a.paidAt))
  return byEmp
}

/** «Anulado por Nombre: motivo». */
export function salaryPaymentVoidText(payment: Pick<SalaryPaymentRow, 'voidedByName' | 'voidReason'>): string {
  const who = payment.voidedByName?.trim()
  const why = payment.voidReason?.trim()
  return `Anulado${who ? ` por ${who}` : ''}${why ? `: ${why}` : ''}`
}

/** Los jefes anulan cualquier pago; la cajera, solo uno de su turno abierto. */
export function canVoidSalaryPayment(
  payment: Pick<SalaryPaymentRow, 'shiftId' | 'voidedAt'>,
  isBoss: boolean,
  openShiftId: string | null,
): boolean {
  if (payment.voidedAt) return false
  if (isBoss) return true
  return openShiftId != null && payment.shiftId === openShiftId
}

export function canPayCurrentSalaryWeek(
  weekStart: string,
  currentWeekStart: string,
  hasOpenShift: boolean,
): boolean {
  return hasOpenShift && weekStart === currentWeekStart
}

/** «Registrado 08/12/2026, 04:48 p. m. por Nombre». Sin nombre, solo la fecha. */
export function salaryPaymentRecordedText(payment: Pick<SalaryPaymentRow, 'paidAt' | 'recordedByName'>): string {
  const when = `Registrado ${toLocalDateTime(payment.paidAt)}`
  const who = payment.recordedByName?.trim()
  return who ? `${when} por ${who}` : when
}
