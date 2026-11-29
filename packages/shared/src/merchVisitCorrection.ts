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
  /** Lo que la visita tenía guardado antes de corregir. */
  before: { paidAmount: number; debtAmount: number; paymentChannel: MerchPaymentChannel }
  /** Total de la mercadería corregida. 0 al anular. */
  newTotal: number
  /** Lo pagado de esta mercadería después de corregir. 0 al anular. */
  newPaid: number
}

export type MerchVisitCorrectionResult =
  | {
    ok: true
    paidAmount: number
    debtAmount: number
    /** Positivo: la visita debe más. Negativo: debe menos. */
    debtDelta: number
    /** Cuánto cambia el efectivo del gasto. Cero si se pagó por digital. */
    cashDelta: number
  }
  | { ok: false; error: string }

/** Pagado + quedó debiendo = mercadería recibida, también después de corregir. */
export function computeMerchVisitCorrection(input: MerchVisitCorrectionInput): MerchVisitCorrectionResult {
  const total = Math.round(input.newTotal)
  const paid = Math.round(input.newPaid)
  if (!Number.isFinite(total) || total < 0) return { ok: false, error: 'El total de la visita no es válido.' }
  if (!Number.isFinite(paid) || paid < 0) return { ok: false, error: 'Lo pagado no es válido.' }
  if (paid > total) return { ok: false, error: 'Lo pagado no puede ser más que el total de la visita.' }
  const debt = total - paid
  const beforePaid = Math.max(0, Math.round(input.before.paidAmount))
  const beforeDebt = Math.max(0, Math.round(input.before.debtAmount))
  return {
    ok: true,
    paidAmount: paid,
    debtAmount: debt,
    debtDelta: debt - beforeDebt,
    cashDelta: input.before.paymentChannel === 'digital' ? 0 : paid - beforePaid,
  }
}

/** Mínimo del motivo al corregir o anular una visita. */
export const MERCH_VISIT_REVISION_REASON_MIN = 3
export const MERCH_VISIT_REVISION_REASON_MAX = 500
