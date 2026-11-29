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
      deliveryPaidRaw: mediaRes && line.costTotal > 0 ? String(line.costTotal) : '',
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
    paymentChannel: MerchPaymentChannel
  }
  /** Total de la mercadería corregida. 0 al anular. */
  newTotal: number
  /** Lo entregado por esta mercadería después de corregir. Puede ser más que el total. 0 al anular. */
  newPaid: number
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
    /** Cuánto cambia el efectivo del gasto. Cero si se pagó por digital. */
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
    cashDelta: input.before.paymentChannel === 'digital' ? 0 : handed - (beforePaid + beforeOverpaid),
  }
}

/** Mínimo del motivo al corregir o anular una visita. */
export const MERCH_VISIT_REVISION_REASON_MIN = 3
export const MERCH_VISIT_REVISION_REASON_MAX = 500
