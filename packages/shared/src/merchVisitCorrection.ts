/**
 * Corregir o anular una visita de proveedor ya confirmada, con el turno abierto.
 *
 * La deuda no se reescribe: la diferencia va como un evento nuevo.
 * La caja se mueve solo por lo pagado de esa mercadería; el pago de deuda
 * vieja del mismo gasto no se toca.
 */
import { merchNameKey, type MerchIntakeLineSnapshot } from './merchIntake'
import {
  DELANTERO_VISIT_NAME,
  MEDIA_RES_VISIT_NAME,
  emptyMerchVisitFormLine,
  formatMerchVisitQty,
  formatPurchaseUnitCostInput,
  type MerchPaymentChannel,
  type MerchVisitFormLine,
} from './merchVisit'

/** Kilos para el campo del formulario: coma decimal, sin ceros de más. */
function kgInput(kg: number | null | undefined): string {
  if (kg == null || !Number.isFinite(kg) || kg <= 0) return ''
  return String(Math.round(kg * 1000) / 1000).replace('.', ',')
}

function countInput(n: number | null | undefined): string {
  return n != null && Number.isFinite(n) && n > 0 ? String(Math.round(n)) : ''
}

function costInput(cost: number): string {
  return cost > 0 ? formatPurchaseUnitCostInput(cost) : ''
}

/**
 * Un renglón ya guardado, otra vez en el formulario de la visita.
 * Al confirmarlo sin tocar nada vuelve a dar el mismo renglón y el mismo total.
 */
export function merchSnapshotToFormLine(line: MerchIntakeLineSnapshot): MerchVisitFormLine {
  const base = {
    productId: line.productId,
    name: line.rubroName,
    notForSale: line.notForSale,
    purchasePackLabel: line.packLabel,
    purchasePackContents: line.packContents,
  }

  if (line.costUnit === 'pack') {
    const weighMode = line.weighMode
    return emptyMerchVisitFormLine({
      ...base,
      catalogUnit: null,
      costUnit: 'pack',
      weighMode,
      weighPieces: weighMode === 'each',
      packCountRaw: countInput(line.packCount ?? line.count),
      weightRaws: weighMode === 'each' || weighMode === 'total'
        ? line.weightsKg.map(kg => kgInput(kg))
        : [],
      packKgRaw: kgInput(line.packKg),
      unitCostRaw: costInput(line.unitCost),
      moneyRole: 'payable',
    })
  }

  if (line.template === 'pieces_weight') {
    const key = merchNameKey(line.rubroName)
    const mediaRes = key === merchNameKey(MEDIA_RES_VISIT_NAME)
    const delantero = key === merchNameKey(DELANTERO_VISIT_NAME)
    return emptyMerchVisitFormLine({
      ...base,
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      weighPieces: true,
      countRaw: countInput(line.count),
      weightRaws: line.weightsKg.map(kg => kgInput(kg)),
      unitCostRaw: mediaRes || delantero ? '' : costInput(line.unitCost),
      deliveryPaidRaw: (mediaRes || delantero) && line.costTotal > 0 ? String(line.costTotal) : '',
      costUnit: null,
      moneyRole: mediaRes || delantero ? null : line.moneyRole,
    })
  }

  if (line.template === 'weight') {
    return emptyMerchVisitFormLine({
      ...base,
      catalogUnit: 'kg',
      purchasePackLabel: null,
      purchasePackContents: null,
      kgRaw: kgInput(line.netKg),
      unitCostRaw: costInput(line.unitCost),
      costUnit: 'kg',
      moneyRole: 'payable',
    })
  }

  return emptyMerchVisitFormLine({
    ...base,
    catalogUnit: 'unit',
    purchasePackLabel: null,
    purchasePackContents: null,
    countRaw: countInput(line.count),
    unitCostRaw: costInput(line.unitCost),
    costUnit: 'unit',
    moneyRole: 'payable',
  })
}

export interface MerchVisitCorrectionInput {
  /**
   * Lo que la visita tenía guardado antes de corregir.
   * `overpaidAmount`: lo entregado de más en una corrección anterior. 0 o ausente si no hubo.
   */
  before: {
    paidAmount: number
    debtAmount: number
    overpaidAmount?: number
    /** Pago de deuda anterior hecho en esa visita, ya con correcciones. 0 o ausente si no hubo. */
    oldDebtPaid?: number
    paymentChannel: MerchPaymentChannel
  }
  /** Total de la mercadería corregida. 0 al anular. */
  newTotal: number
  /** Lo entregado por esta mercadería después de corregir. Puede ser más que el total. 0 al anular. */
  newPaid: number
  /** Pago de deuda anterior después de corregir. Ausente: no cambia. */
  newOldDebtPaid?: number
}

export type MerchVisitCorrectionResult =
  | {
    ok: true
    /** Pagado de la mercadería: nunca más que el total. */
    paidAmount: number
    /** Quedó debiendo de esta visita. */
    debtAmount: number
    /** Entregado de más: queda a favor de la carnicería con ese proveedor. */
    overpaidAmount: number
    /**
     * Cuánto cambia la deuda con el proveedor. Positivo: se le debe más.
     * Negativo: se le debe menos, o queda más a favor.
     */
    debtDelta: number
    /** Cuánto cambia el pago de deuda anterior. Positivo: se pagó más. */
    oldDebtDelta: number
    /** Cuánto cambia el efectivo del gasto (mercadería y deuda anterior). Cero si se pagó por digital. */
    cashDelta: number
  }
  | { ok: false; error: string }

/**
 * Pagado + quedó debiendo = mercadería recibida, también después de corregir.
 * Si se entregó más que el total, el resto queda a favor (igual que al cargar una visita).
 */
export function computeMerchVisitCorrection(input: MerchVisitCorrectionInput): MerchVisitCorrectionResult {
  const total = Math.round(input.newTotal)
  const handed = Math.round(input.newPaid)
  if (!Number.isFinite(total) || total < 0) return { ok: false, error: 'El total de la visita no es válido.' }
  if (!Number.isFinite(handed) || handed < 0) return { ok: false, error: 'Lo entregado no es válido.' }
  const beforeOldDebt = Math.max(0, Math.round(input.before.oldDebtPaid ?? 0))
  const oldDebt = input.newOldDebtPaid == null ? beforeOldDebt : Math.round(input.newOldDebtPaid)
  if (!Number.isFinite(oldDebt) || oldDebt < 0) return { ok: false, error: 'El pago de deuda anterior no es válido.' }
  const oldDebtDelta = oldDebt - beforeOldDebt
  const paid = Math.min(handed, total)
  const overpaid = handed - paid
  const debt = total - paid
  const beforePaid = Math.max(0, Math.round(input.before.paidAmount))
  const beforeDebt = Math.max(0, Math.round(input.before.debtAmount))
  const beforeOverpaid = Math.max(0, Math.round(input.before.overpaidAmount ?? 0))
  return {
    ok: true,
    paidAmount: paid,
    debtAmount: debt,
    overpaidAmount: overpaid,
    debtDelta: (debt - overpaid) - (beforeDebt - beforeOverpaid),
    oldDebtDelta,
    cashDelta: input.before.paymentChannel === 'digital'
      ? 0
      : handed - (beforePaid + beforeOverpaid) + oldDebtDelta,
  }
}

/** Un movimiento de deuda con proveedor, lo justo para sumar la deuda anterior pagada en una visita. */
export interface VisitDebtEventRef {
  type: 'debt' | 'payment'
  amount: number
  storeId: string
  /** Visita que corrige. Null si no es una corrección. */
  correctsIntakeId: string | null
  /** La corrección es del pago de deuda anterior, no de la mercadería. */
  correctsOldDebt: boolean
}

/**
 * Deuda anterior pagada en una visita, por local, con sus correcciones.
 * Cuenta los pagos que no son corrección, más las correcciones del pago de deuda
 * anterior (un pago suma, una deuda resta). Las correcciones de la mercadería no cuentan.
 */
export function visitOldDebtByStore(events: readonly VisitDebtEventRef[]): Map<string, number> {
  const byStore = new Map<string, number>()
  for (const event of events) {
    const amount = Math.round(Math.abs(event.amount))
    let signed = 0
    if (!event.correctsIntakeId) {
      if (event.type === 'payment') signed = amount
    } else if (event.correctsOldDebt) {
      signed = event.type === 'payment' ? amount : -amount
    }
    if (signed !== 0) byStore.set(event.storeId, (byStore.get(event.storeId) ?? 0) + signed)
  }
  return byStore
}

/** Total de deuda anterior pagada en una visita, sumando los locales. Nunca negativo. */
export function visitOldDebtTotal(events: readonly VisitDebtEventRef[]): number {
  let total = 0
  for (const amount of visitOldDebtByStore(events).values()) total += amount
  return Math.max(0, total)
}

/** Mínimo del motivo al corregir o anular una visita. */
export const MERCH_VISIT_REVISION_REASON_MIN = 3
export const MERCH_VISIT_REVISION_REASON_MAX = 500

/** Un renglón de una visita corregida, comparado con cómo era al confirmarla. */
export type MerchVisitLineChange =
  | { kind: 'same'; line: MerchIntakeLineSnapshot }
  | { kind: 'changed'; line: MerchIntakeLineSnapshot; before: MerchIntakeLineSnapshot }
  | { kind: 'added'; line: MerchIntakeLineSnapshot }
  | { kind: 'removed'; before: MerchIntakeLineSnapshot }

function lineKey(line: MerchIntakeLineSnapshot): string {
  if (line.productId) return `p:${line.productId}`
  return `n:${line.nameKey || merchNameKey(line.rubroName)}`
}

function sameLine(a: MerchIntakeLineSnapshot, b: MerchIntakeLineSnapshot): boolean {
  return a.costTotal === b.costTotal
    && a.unitCost === b.unitCost
    && a.costUnit === b.costUnit
    && a.moneyRole === b.moneyRole
    && formatMerchVisitQty(a) === formatMerchVisitQty(b)
}

/**
 * Renglones de ahora contra los de antes de la primera corrección, para mostrar
 * lo anterior tachado. Se emparejan por producto (o nombre), en orden.
 * Los que ya no están van al final.
 */
export function merchVisitLineChanges(
  before: readonly MerchIntakeLineSnapshot[],
  current: readonly MerchIntakeLineSnapshot[],
): MerchVisitLineChange[] {
  const pending = new Map<string, MerchIntakeLineSnapshot[]>()
  for (const line of before) {
    const key = lineKey(line)
    pending.set(key, [...(pending.get(key) ?? []), line])
  }
  const changes: MerchVisitLineChange[] = current.map(line => {
    const queue = pending.get(lineKey(line))
    const match = queue?.shift()
    if (!match) return { kind: 'added', line }
    return sameLine(match, line) ? { kind: 'same', line } : { kind: 'changed', line, before: match }
  })
  const removed = before.filter(line => (pending.get(lineKey(line)) ?? []).includes(line))
  return [...changes, ...removed.map(line => ({ kind: 'removed' as const, before: line }))]
}
