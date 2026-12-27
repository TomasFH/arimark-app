/**
 * Visita de proveedor con mercadería (Gastos).
 * Hechos de renglón + costo de compra. No aplica perfiles de stock.
 */
import {
  DEFAULT_PACK_LABEL,
  MERCH_INTAKE_MAX_LINES,
  MERCH_INTAKE_MAX_WEIGHTS,
  MERCH_INTAKE_NAME_MAX,
  MERCH_INTAKE_QUANTITY_MAX,
  computeMerchLineFacts,
  formatKg3,
  formatPackQuantity,
  merchNameKey,
  normalizePackKg,
  normalizePackLabel,
  packLabelPlural,
  roundPurchaseUnitCost,
  snapshotFromFacts,
  type MerchIntakeLineSnapshot,
} from './merchIntake'

export const MERCH_COST_UNITS = ['kg', 'unit', 'pack'] as const
export type MerchCostUnit = (typeof MERCH_COST_UNITS)[number]

/** Cada cajón pide un kilo. Peso total es un solo kilo para todos los cajones. */
export const MERCH_WEIGH_MODES = ['each', 'total'] as const
export type MerchWeighMode = (typeof MERCH_WEIGH_MODES)[number]

/** payable entra a caja y deuda. informed queda en el comprobante. none no tiene precio. */
export const MERCH_MONEY_ROLES = ['payable', 'informed', 'none'] as const
export type MerchMoneyRole = (typeof MERCH_MONEY_ROLES)[number]

export const MERCH_PAYMENT_CHANNELS = ['cash', 'digital'] as const
export type MerchPaymentChannel = (typeof MERCH_PAYMENT_CHANNELS)[number]

export const PROVIDER_INTAKE_KINDS = ['catalog', 'media_res', 'chicken', 'insumos'] as const
export type ProviderIntakeKind = (typeof PROVIDER_INTAKE_KINDS)[number]

/** Visitas que escriben mercadería. Insumos usa gasto con proveedor, sin renglones. */
export const MERCH_VISIT_KINDS = ['catalog', 'media_res', 'chicken'] as const
export type MerchVisitKind = (typeof MERCH_VISIT_KINDS)[number]

/** Copy de caja. El valor interno `catalog` no se muestra. */
export const PROVIDER_INTAKE_KIND_LABELS: Record<ProviderIntakeKind, string> = {
  catalog: 'Productos',
  media_res: 'Media res',
  chicken: 'Pollo',
  insumos: 'Insumos',
}

export const MEDIA_RES_VISIT_NAME = 'Media res'
export const DELANTERO_VISIT_NAME = 'Delantero'
export const CHICKEN_VISIT_NAME = 'Pollo'

export const DEFAULT_MAPLE_PACK_CONTENTS = 12
export const DEFAULT_MAPLE_PACK_LABEL = DEFAULT_PACK_LABEL

/** Envases que la visita ofrece. Otro nombre (del catálogo o recordado) también vale. */
export const VISIT_PACK_LABELS = ['Cajón', 'Bolsa', 'Caja', 'Paquete'] as const

/** Nombre del envase de un renglón: el anotado o «Cajón». */
export function visitPackLabel(label: string | null | undefined): string {
  return normalizePackLabel(label) ?? DEFAULT_PACK_LABEL
}

/** «bolsa», en minúscula, para leer dentro de una frase. */
export function packLabelSingular(label: string | null | undefined): string {
  return visitPackLabel(label).toLowerCase()
}

/** Mismo envase aunque cambien mayúsculas o tildes: «Cajón» y «cajon» son iguales. */
export function samePackLabel(a: string | null | undefined, b: string | null | undefined): boolean {
  return merchNameKey(visitPackLabel(a)) === merchNameKey(visitPackLabel(b))
}

/** «la bolsa», «la caja»; «el cajón», «el paquete». */
function isFemininePack(label: string | null | undefined): boolean {
  return /^\S*a(\s|$)/.test(packLabelSingular(label))
}

/** «cuántos cajones», «cuántas bolsas». */
function howManyPacks(label: string | null | undefined): string {
  return `${isFemininePack(label) ? 'cuántas' : 'cuántos'} ${packLabelPlural(packLabelSingular(label))}`
}

/**
 * Cómo se anota el peso de los envases, con las palabras de la pantalla.
 * Lo que se vende por kilo lleva los kilos de la etiqueta, iguales en todos: no es «sin pesar».
 */
export function weighModeLabels(
  packLabel: string | null | undefined,
  soldByKg: boolean,
): Array<[MerchWeighMode | null, string]> {
  const feminine = isFemininePack(packLabel)
  return [
    [null, soldByKg ? (feminine ? 'Todas iguales' : 'Todos iguales') : 'Sin pesar'],
    ['each', feminine ? 'Una por una' : 'Uno por uno'],
    ['total', 'Peso total'],
  ]
}

export function coerceMerchCostUnit(value: unknown): MerchCostUnit | null {
  return value === 'kg' || value === 'unit' || value === 'pack' ? value : null
}

export function coerceMerchWeighMode(value: unknown): MerchWeighMode | null {
  return value === 'each' || value === 'total' ? value : null
}

export function coerceMerchMoneyRole(value: unknown): MerchMoneyRole | null {
  return value === 'payable' || value === 'informed' || value === 'none' ? value : null
}

export function lineEntersVisitTotal(line: { moneyRole?: MerchMoneyRole | null }): boolean {
  return line.moneyRole !== 'informed' && line.moneyRole !== 'none'
}

export function coerceProviderIntakeKind(value: unknown): ProviderIntakeKind | null {
  return value === 'catalog' || value === 'media_res' || value === 'chicken' || value === 'insumos'
    ? value
    : null
}

export function coerceMerchVisitKind(value: unknown): MerchVisitKind | null {
  return value === 'catalog' || value === 'media_res' || value === 'chicken' ? value : null
}

export function formatMerchCostUnit(unit: MerchCostUnit, packLabel?: string | null): string {
  if (unit === 'kg') return '$/kg'
  if (unit === 'pack') return `$/${packLabelSingular(packLabel)}`
  return '$/u'
}

export function formatPackCountLabel(count: number, packLabel: string | null | undefined): string {
  return formatPackQuantity(count, visitPackLabel(packLabel))
}

/** «3 bolsas × 5 kg = 15 kg». Null si falta la cantidad o los kilos. */
export function formatPackKgTotal(
  packCount: number | null | undefined,
  packKg: number | null | undefined,
  packLabel: string | null | undefined,
): string | null {
  const kg = normalizePackKg(packKg)
  if (packCount == null || !Number.isInteger(packCount) || packCount <= 0 || kg == null) return null
  return `${formatPackCountLabel(packCount, packLabel)} × ${formatKg3(kg)} = ${formatKg3(packCount * kg)}`
}

/** Cantidad de caja para el comprobante: producto aparte; acá unidades y/o kg. */
export function formatMerchVisitQty(line: MerchIntakeLineSnapshot): string {
  if (line.costUnit === 'pack' && line.packCount != null && line.packCount > 0) {
    const parts = [formatPackCountLabel(line.packCount, line.packLabel)]
    if (line.weighMode === 'total') {
      if (line.netKg != null && line.netKg > 0) parts.push(`peso total ${formatKg3(line.netKg)}`)
      return parts.join(' · ')
    }
    // Histórico y «cada cajón»: un kilo por cajón. No se muestra como un solo peso total.
    if (line.weightsKg.length > 1 && line.weightsKg.length === line.packCount) {
      parts.push(line.weightsKg.map(kg => formatKg3(kg)).join(' · '))
      return parts.join(' · ')
    }
    if (line.netKg != null && line.netKg > 0) parts.push(formatKg3(line.netKg))
    return parts.join(' · ')
  }
  if (line.template === 'packs' && line.count > 0) {
    return formatPackCountLabel(line.count, line.packLabel)
  }
  if (line.template === 'pieces_weight') {
    const units = line.count === 1 ? '1 u' : `${line.count} u`
    if (line.netKg != null && line.netKg > 0) return `${units} · ${formatKg3(line.netKg)}`
    return units
  }
  if (line.template === 'weight' && line.netKg != null && line.netKg > 0) {
    return formatKg3(line.netKg)
  }
  if (line.count > 0) return line.count === 1 ? '1 u' : `${line.count} u`
  if (line.netKg != null && line.netKg > 0) return formatKg3(line.netKg)
  return ''
}

export interface MerchVisitReceiptItem {
  name: string
  qty: string
  /** Costo informado: se ve en el comprobante y no entra al total. */
  aside?: string
}

export function merchVisitReceiptItems(drafts: MerchVisitLineDraft[]): MerchVisitReceiptItem[] {
  return drafts.flatMap((d, i) => {
    const r = resolveMerchVisitLine(d, { id: `r${i}`, sortOrder: i })
    if (!r.ok) return []
    const item: MerchVisitReceiptItem = { name: r.line.rubroName, qty: formatMerchVisitQty(r.line) }
    if (r.line.moneyRole === 'informed') item.aside = 'Costo informado'
    return [item]
  })
}

export function merchProductKey(productId: string | null | undefined, name: string): string {
  const id = productId?.trim()
  if (id) return `p:${id}`
  return `c:${merchNameKey(name)}`
}

export function lineCostTotal(costUnit: MerchCostUnit, unitCost: number, qty: number): number {
  // El unitario de compra es la excepción a los montos enteros (centavos de la boleta).
  // Se redondea a 2 decimales antes de multiplicar; el total de la línea vuelve al peso.
  // Math.round en positivos: el .5 se aleja de cero (24002.5 → 24003).
  const cost = roundPurchaseUnitCost(unitCost)
  if (!Number.isFinite(cost) || cost < 0) return 0
  if (!Number.isFinite(qty) || qty <= 0) return 0
  if (costUnit === 'kg') return Math.round(qty * cost)
  return Math.round(Math.round(qty) * cost)
}

export function resizeWeightInputs(count: number, existing: string[]): string[] {
  const n = Math.max(0, Math.min(MERCH_INTAKE_MAX_WEIGHTS, Math.trunc(count)))
  if (n === existing.length) return existing
  const next = existing.slice(0, n)
  while (next.length < n) next.push('')
  return next
}

export interface MerchVisitLineDraft {
  productId: string | null
  name: string
  catalogUnit: 'kg' | 'unit' | null
  purchasePackLabel: string | null
  purchasePackContents: number | null
  kg: number | null
  packCount: number | null
  count: number | null
  weightsKg: number[]
  unitCost: number
  /** Si está, pisa la inferencia (pollo: pack + kilos por cajón). */
  costUnit?: MerchCostUnit | null
  /** Kilos que trae cada envase. Sin pesar, los kilos del renglón son envases × estos kilos. */
  packKg?: number | null
  /** each = un kilo por cajón. total = un solo kilo. null = maple sin pesar, o histórico. */
  weighMode?: MerchWeighMode | null
  /** Por pieza con precio y sin rol: arranca como costo informado. */
  moneyRole?: MerchMoneyRole | null
  /**
   * Monto total de la entrega de media res. Si está definido, no se multiplica por kilo.
   * Null es sin precio. Undefined conserva el precio por kilo.
   */
  deliveryPaid?: number | null
  /** Suma al total y no crea producto ni PLU. */
  notForSale?: boolean
}

export interface LastPurchasePrice {
  productKey: string
  name: string
  costUnit: MerchCostUnit
  unitCost: number
}

export interface PurchasePriceChange {
  productKey: string
  name: string
  previous: number
  next: number
}

/** Cómo se compra, además del precio. La cantidad no se recuerda. */
export interface PurchaseMemory {
  unitCost: number
  costUnit: MerchCostUnit
  packContents: number | null
  weighMode: MerchWeighMode | null
  /** Kilos que trae cada envase (bolsa de 5 kg). Ausente o null si no se anotó. */
  packKg?: number | null
  /** Nombre del envase (bolsa, caja, cajón). Ausente o null en lo recordado antes de guardarlo. */
  packLabel?: string | null
  /** Nombre como se anotó la última vez. */
  name?: string
  /** Se compró como «No se vende»: la próxima visita lo ofrece así. */
  notForSale?: boolean
}

export interface PurchaseRecallChange {
  productKey: string
  name: string
  price: { previous: number; next: number } | null
  costUnit: { previous: MerchCostUnit; next: MerchCostUnit } | null
  packContents: { previous: number | null; next: number | null } | null
  packKg: { previous: number | null; next: number | null } | null
  packLabel: { previous: string; next: string } | null
  weighMode: { previous: MerchWeighMode | null; next: MerchWeighMode | null } | null
  /** Envase de ahora, para nombrarlo en el aviso («1 bolsa = 5 kg»). */
  label: string
  /** Envase recordado. */
  previousLabel: string
  /** El mismo producto está más de una vez: el recuerdo guarda una sola forma. */
  duplicate: boolean
}

export function purchaseRecallChanges(
  lines: Array<{
    productKey: string
    name: string
    unitCost: number
    costUnit: MerchCostUnit | null
    packContents: number | null
    weighMode: MerchWeighMode | null
    packKg?: number | null
    packLabel?: string | null
  }>,
  memory: Record<string, PurchaseMemory>,
): PurchaseRecallChange[] {
  const counts = new Map<string, number>()
  for (const line of lines) counts.set(line.productKey, (counts.get(line.productKey) ?? 0) + 1)
  const seen = new Set<string>()
  const out: PurchaseRecallChange[] = []
  for (const line of lines) {
    if (seen.has(line.productKey)) continue
    seen.add(line.productKey)
    const previous = memory[line.productKey]
    if (!previous) continue
    const duplicate = (counts.get(line.productKey) ?? 0) > 1
    const prevCost = roundPurchaseUnitCost(previous.unitCost)
    const nextCost = roundPurchaseUnitCost(line.unitCost)
    const price = Number.isFinite(prevCost) && Number.isFinite(nextCost) && prevCost !== nextCost && nextCost > 0
      ? { previous: prevCost, next: nextCost }
      : null
    const costUnit = line.costUnit && line.costUnit !== previous.costUnit
      ? { previous: previous.costUnit, next: line.costUnit }
      : null
    const prevPack = previous.packContents ?? null
    const nextPack = line.packContents ?? null
    const packContents = prevPack !== nextPack ? { previous: prevPack, next: nextPack } : null
    const prevWeigh = previous.weighMode ?? null
    const nextWeigh = line.weighMode ?? null
    const weighMode = prevWeigh !== nextWeigh ? { previous: prevWeigh, next: nextWeigh } : null
    const packs = line.costUnit === 'pack'
    const prevKg = normalizePackKg(previous.packKg)
    const nextKg = normalizePackKg(line.packKg)
    const packKg = packs && prevKg !== nextKg ? { previous: prevKg, next: nextKg } : null
    // Un recuerdo viejo no guardaba el nombre del envase: anotarlo no es un cambio que preguntar.
    const prevLabel = normalizePackLabel(previous.packLabel)
    const nextLabel = normalizePackLabel(line.packLabel)
    const packLabel = packs && prevLabel && nextLabel && !samePackLabel(prevLabel, nextLabel)
      ? { previous: prevLabel, next: nextLabel }
      : null
    if (!price && !costUnit && !packContents && !packKg && !packLabel && !weighMode && !duplicate) continue
    out.push({
      productKey: line.productKey,
      name: line.name,
      price,
      costUnit,
      packContents,
      packKg,
      packLabel,
      weighMode,
      label: visitPackLabel(nextLabel ?? prevLabel),
      previousLabel: visitPackLabel(prevLabel ?? nextLabel),
      duplicate,
    })
  }
  return out
}

export function formatWeighMode(mode: MerchWeighMode | null, packLabel?: string | null): string {
  if (mode === 'each') return isFemininePack(packLabel) ? 'una por una' : 'uno por uno'
  if (mode === 'total') return 'peso total'
  return 'sin pesar'
}

export function formatRecallCostUnit(unit: MerchCostUnit, packLabel?: string | null): string {
  if (unit === 'kg') return 'kilo'
  if (unit === 'pack') return packLabelSingular(packLabel)
  return 'unidad'
}

export function purchasePriceChanges(
  lines: Array<{ productKey: string; name: string; unitCost: number }>,
  lastByKey: Record<string, number>,
): PurchasePriceChange[] {
  const seen = new Set<string>()
  const out: PurchasePriceChange[] = []
  for (const line of lines) {
    if (seen.has(line.productKey)) continue
    seen.add(line.productKey)
    const previous = lastByKey[line.productKey]
    if (previous == null) continue
    const prevCost = roundPurchaseUnitCost(previous)
    const nextCost = roundPurchaseUnitCost(line.unitCost)
    if (!Number.isFinite(prevCost) || !Number.isFinite(nextCost) || prevCost === nextCost) continue
    out.push({
      productKey: line.productKey,
      name: line.name,
      previous: prevCost,
      next: nextCost,
    })
  }
  return out
}

export type MerchVisitLineResult =
  | { ok: true; line: MerchIntakeLineSnapshot }
  | { ok: false; error: string }

function roundKg(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function resolveMerchVisitLine(
  draft: MerchVisitLineDraft,
  opts: { id: string; sortOrder: number },
): MerchVisitLineResult {
  const name = draft.name.trim()
  if (!name) return { ok: false, error: 'Indicá el producto.' }
  if (name.length > MERCH_INTAKE_NAME_MAX) {
    return { ok: false, error: `El nombre no puede superar ${MERCH_INTAKE_NAME_MAX} caracteres.` }
  }
  const unitCost = roundPurchaseUnitCost(draft.unitCost)
  if (!Number.isFinite(unitCost) || unitCost < 0) {
    return { ok: false, error: `Precio inválido en ${name}.` }
  }

  const productId = draft.productId?.trim() || null
  const nameKey = merchNameKey(name)
  const rubroId = productId ?? `custom:${nameKey}`
  const weights = (draft.weightsKg ?? []).filter(n => Number.isFinite(n) && n > 0)
  if (weights.length > MERCH_INTAKE_MAX_WEIGHTS) {
    return { ok: false, error: `Como máximo ${MERCH_INTAKE_MAX_WEIGHTS} pesos por renglón.` }
  }

  const packContents = draft.purchasePackContents
  const usePack = draft.catalogUnit === 'unit' && packContents != null && packContents > 0
  const costUnitHint = coerceMerchCostUnit(draft.costUnit)
  const weighMode = coerceMerchWeighMode(draft.weighMode)
  const notForSale = draft.notForSale === true

  if (costUnitHint === 'pack') {
    const packLabel = visitPackLabel(draft.purchasePackLabel)
    const packs = draft.packCount
    if (packs == null || !Number.isInteger(packs) || packs <= 0 || packs > MERCH_INTAKE_QUANTITY_MAX) {
      return { ok: false, error: `Indicá ${howManyPacks(packLabel)} de ${name}.` }
    }
    if (unitCost <= 0) {
      return { ok: false, error: `Indicá el precio por ${packLabelSingular(packLabel)} de ${name}.` }
    }
    const packKg = normalizePackKg(draft.packKg)
    if (draft.packKg != null && packKg == null) {
      return { ok: false, error: `Revisá los kilos de cada ${packLabelSingular(packLabel)} de ${name}.` }
    }
    // Con kilos por envase no corren las unidades por envase: es una cosa o la otra.
    const unitsPerPack = packKg == null && packContents != null && packContents > 0 ? packContents : null
    // El precio es por envase: los kilos nunca entran en la cuenta de la plata.
    const costTotal = lineCostTotal('pack', unitCost, packs)
    if (weighMode === 'total') {
      if (weights.length !== 1) {
        return { ok: false, error: 'Indicá el peso total.' }
      }
      const kg = roundKg(weights[0]!)
      const factsOk = computeMerchLineFacts({ template: 'weight', kg })
      if (!factsOk.ok) return factsOk
      const line = snapshotFromFacts({
        id: opts.id,
        rubroId,
        rubroName: name,
        template: 'weight',
        sortOrder: opts.sortOrder,
        packLabel,
      }, factsOk.facts)
      return {
        ok: true,
        line: {
          ...line,
          count: packs,
          productId,
          nameKey,
          costUnit: 'pack',
          unitCost,
          costTotal,
          packCount: packs,
          packContents: unitsPerPack,
          packKg,
          weightsKg: [kg],
          weighMode: 'total',
          moneyRole: 'payable',
          notForSale,
        },
      }
    }
    if (weighMode === 'each' || weights.length > 0) {
      if (weights.length !== packs) {
        return { ok: false, error: `Cada ${packLabelSingular(packLabel)} necesita su kilo.` }
      }
      const factsOk = computeMerchLineFacts({ template: 'pieces_weight', weightsKg: weights })
      if (!factsOk.ok) return factsOk
      const line = snapshotFromFacts({
        id: opts.id,
        rubroId,
        rubroName: name,
        template: 'pieces_weight',
        sortOrder: opts.sortOrder,
        packLabel,
      }, factsOk.facts)
      return {
        ok: true,
        line: {
          ...line,
          productId,
          nameKey,
          costUnit: 'pack',
          unitCost,
          costTotal,
          packCount: packs,
          packContents: unitsPerPack,
          packKg,
          weighMode: 'each',
          moneyRole: 'payable',
          notForSale,
        },
      }
    }
    const kg = packKg != null ? roundKg(packs * packKg) : null
    if (kg != null && kg > MERCH_INTAKE_QUANTITY_MAX) {
      return { ok: false, error: `Revisá los kilos de ${name}.` }
    }
    const line = snapshotFromFacts({
      id: opts.id,
      rubroId,
      rubroName: name,
      template: 'packs',
      sortOrder: opts.sortOrder,
      packLabel,
    }, {
      count: packs,
      packContents: unitsPerPack,
      packTareKg: 0,
      hasIce: false,
      grossKg: kg,
      netKg: kg,
      unitCount: unitsPerPack != null ? packs * unitsPerPack : null,
      kgPerUnit: null,
      weightsKg: [],
    })
    return {
      ok: true,
      line: {
        ...line,
        productId,
        nameKey,
        costUnit: 'pack',
        unitCost,
        costTotal,
        packCount: packs,
        packKg,
        weighMode: null,
        moneyRole: 'payable',
        notForSale,
      },
    }
  }

  if (usePack) {
    const packs = draft.packCount
    if (packs == null || !Number.isInteger(packs) || packs <= 0 || packs > MERCH_INTAKE_QUANTITY_MAX) {
      return { ok: false, error: `Indicá ${howManyPacks(draft.purchasePackLabel)} de ${name}.` }
    }
    const unitCount = packs * packContents
    const line = snapshotFromFacts({
      id: opts.id,
      rubroId,
      rubroName: name,
      template: 'packs',
      sortOrder: opts.sortOrder,
      packLabel: draft.purchasePackLabel,
    }, {
      count: packs,
      packContents,
      packTareKg: 0,
      hasIce: false,
      grossKg: null,
      netKg: null,
      unitCount,
      kgPerUnit: null,
      weightsKg: [],
    })
    return {
      ok: true,
      line: {
        ...line,
        productId,
        nameKey,
        costUnit: 'pack',
        unitCost,
        costTotal: lineCostTotal('pack', unitCost, packs),
        packCount: packs,
        weighMode: null,
        moneyRole: 'payable',
        notForSale,
      },
    }
  }

  if (weights.length > 0) {
    const factsOk = computeMerchLineFacts({ template: 'pieces_weight', weightsKg: weights })
    if (!factsOk.ok) return factsOk
    const line = snapshotFromFacts({
      id: opts.id,
      rubroId,
      rubroName: name,
      template: 'pieces_weight',
      sortOrder: opts.sortOrder,
      packLabel: null,
    }, factsOk.facts)
    if (draft.deliveryPaid !== undefined) {
      const paidRaw = draft.deliveryPaid
      const paid = paidRaw != null && Number.isFinite(paidRaw) && paidRaw > 0 ? Math.round(paidRaw) : 0
      return {
        ok: true,
        line: {
          ...line,
          productId,
          nameKey,
          costUnit: null,
          unitCost: 0,
          costTotal: paid,
          packCount: null,
          weighMode: null,
          moneyRole: paid > 0 ? 'informed' : 'none',
          notForSale,
        },
      }
    }
    const explicitRole = coerceMerchMoneyRole(draft.moneyRole)
    const moneyRole: MerchMoneyRole = explicitRole === 'payable'
      ? 'payable'
      : (unitCost > 0 ? 'informed' : 'none')
    if (moneyRole === 'payable' && unitCost <= 0) {
      return { ok: false, error: `Indicá el precio de ${name}.` }
    }
    return {
      ok: true,
      line: {
        ...line,
        productId,
        nameKey,
        costUnit: unitCost > 0 ? 'kg' : null,
        unitCost,
        costTotal: moneyRole === 'none' ? 0 : lineCostTotal('kg', unitCost, factsOk.facts.netKg ?? 0),
        packCount: null,
        weighMode: null,
        moneyRole,
        notForSale,
      },
    }
  }

  if (draft.catalogUnit === 'kg' || (draft.catalogUnit == null && draft.kg != null && draft.count == null)) {
    const kg = draft.kg
    if (kg == null || !Number.isFinite(kg) || kg <= 0 || kg > MERCH_INTAKE_QUANTITY_MAX) {
      return { ok: false, error: `Indicá los kilos de ${name}.` }
    }
    const factsOk = computeMerchLineFacts({ template: 'weight', kg: roundKg(kg) })
    if (!factsOk.ok) return factsOk
    const line = snapshotFromFacts({
      id: opts.id,
      rubroId,
      rubroName: name,
      template: 'weight',
      sortOrder: opts.sortOrder,
      packLabel: null,
    }, factsOk.facts)
    return {
      ok: true,
      line: {
        ...line,
        productId,
        nameKey,
        costUnit: 'kg',
        unitCost,
        costTotal: lineCostTotal('kg', unitCost, factsOk.facts.netKg ?? 0),
        packCount: null,
        weighMode: null,
        moneyRole: 'payable',
        notForSale,
      },
    }
  }

  const count = draft.count
  if (count == null || !Number.isInteger(count) || count <= 0 || count > MERCH_INTAKE_QUANTITY_MAX) {
    return { ok: false, error: `Indicá la cantidad de ${name}.` }
  }
  const factsOk = computeMerchLineFacts({ template: 'count', count })
  if (!factsOk.ok) return factsOk
  const line = snapshotFromFacts({
    id: opts.id,
    rubroId,
    rubroName: name,
    template: 'count',
    sortOrder: opts.sortOrder,
    packLabel: null,
  }, factsOk.facts)
  return {
    ok: true,
    line: {
      ...line,
      productId,
      nameKey,
      costUnit: 'unit',
      unitCost,
      costTotal: lineCostTotal('unit', unitCost, count),
      packCount: null,
      weighMode: null,
      moneyRole: 'payable',
      notForSale,
    },
  }
}

export function resolveMerchVisitLines(
  drafts: MerchVisitLineDraft[],
): { ok: true; lines: MerchIntakeLineSnapshot[] } | { ok: false; error: string } {
  if (drafts.length < 1 || drafts.length > MERCH_INTAKE_MAX_LINES) {
    return { ok: false, error: 'La visita necesita al menos un producto.' }
  }
  const lines: MerchIntakeLineSnapshot[] = []
  for (let i = 0; i < drafts.length; i++) {
    const resolved = resolveMerchVisitLine(drafts[i]!, {
      id: `tmp-${i}`,
      sortOrder: i,
    })
    if (!resolved.ok) return resolved
    lines.push(resolved.line)
  }
  return { ok: true, lines }
}

export function merchVisitTotal(lines: Array<{ costTotal: number; moneyRole?: MerchMoneyRole | null }>): number {
  return lines.reduce((s, l) => (
    lineEntersVisitTotal(l) ? s + Math.max(0, Math.round(l.costTotal)) : s
  ), 0)
}

export interface MerchVisitFormLine {
  key: string
  productId: string | null
  name: string
  catalogUnit: 'kg' | 'unit' | null
  purchasePackLabel: string | null
  purchasePackContents: number | null
  kgRaw: string
  packCountRaw: string
  countRaw: string
  weightRaws: string[]
  unitCostRaw: string
  /** Monto total pagado por la entrega de media res. Vacío = sin precio. */
  deliveryPaidRaw: string
  weighPieces: boolean
  costUnit: MerchCostUnit | null
  weighMode: MerchWeighMode | null
  moneyRole: MerchMoneyRole | null
  notForSale: boolean
  /** Kilos que trae cada envase, como se tipearon. Vacío si no se anotó. */
  packKgRaw: string
}

export function emptyMerchVisitFormLine(partial?: Partial<MerchVisitFormLine>): MerchVisitFormLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: null,
    name: '',
    catalogUnit: null,
    purchasePackLabel: null,
    purchasePackContents: null,
    kgRaw: '',
    packCountRaw: '',
    countRaw: '',
    weightRaws: [],
    unitCostRaw: '',
    deliveryPaidRaw: '',
    weighPieces: false,
    costUnit: null,
    weighMode: null,
    moneyRole: null,
    notForSale: false,
    packKgRaw: '',
    ...partial,
  }
}

/**
 * El renglón admite «Kilos de cada bolsa». Con un kilo por envase ya se sabe cuánto trae
 * cada uno, y el cajón con peso total (el pollo) se carga como siempre.
 */
export function formLineTakesPackKg(
  line: Pick<MerchVisitFormLine, 'costUnit' | 'weighMode' | 'weighPieces' | 'purchasePackLabel'>,
): boolean {
  if (line.costUnit !== 'pack') return false
  const weighMode = line.weighMode ?? (line.weighPieces ? 'each' : null)
  if (weighMode === 'each') return false
  return weighMode == null || !samePackLabel(line.purchasePackLabel, DEFAULT_PACK_LABEL)
}

export function emptyMediaResFormLine(): MerchVisitFormLine {
  return emptyPieceArrivalFormLine(MEDIA_RES_VISIT_NAME)
}

export function emptyDelanteroFormLine(): MerchVisitFormLine {
  return emptyPieceArrivalFormLine(DELANTERO_VISIT_NAME)
}

function emptyPieceArrivalFormLine(name: string): MerchVisitFormLine {
  return emptyMerchVisitFormLine({
    name,
    weighPieces: true,
    countRaw: '',
    weightRaws: [],
    unitCostRaw: '0',
    costUnit: null,
  })
}

export function isPieceArrivalFormLine(line: {
  name: string
  weighPieces: boolean
  costUnit: MerchCostUnit | null
}): boolean {
  if (!line.weighPieces || line.costUnit != null) return false
  const key = merchNameKey(line.name)
  return key === merchNameKey(MEDIA_RES_VISIT_NAME) || key === merchNameKey(DELANTERO_VISIT_NAME)
}

export function emptyChickenFormLine(lastCost?: number): MerchVisitFormLine {
  return emptyMerchVisitFormLine({
    name: CHICKEN_VISIT_NAME,
    catalogUnit: 'unit',
    purchasePackLabel: DEFAULT_MAPLE_PACK_LABEL,
    purchasePackContents: null,
    weighPieces: true,
    packCountRaw: '',
    weightRaws: [],
    unitCostRaw: lastCost != null && lastCost > 0 ? formatPurchaseUnitCostInput(lastCost) : '',
    costUnit: 'pack',
  })
}

/** Texto es-AR del DecimalInput de precio de compra, siempre con 2 decimales. */
export function formatPurchaseUnitCostInput(amount: number): string {
  const rounded = roundPurchaseUnitCost(amount)
  if (!Number.isFinite(rounded)) return ''
  const [intRaw, dec] = rounded.toFixed(2).split('.')
  const withDots = (intRaw ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${withDots},${dec ?? '00'}`
}

/** Precio unitario de compra para leer en pantalla (2 decimales). Los totales siguen en pesos enteros. */
export function formatPurchaseUnitCost(amount: number): string {
  const rounded = roundPurchaseUnitCost(amount)
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(rounded) ? rounded : 0)
}

function parsePesosRaw(raw: string): number | null {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return null
  const n = Number.parseInt(digits, 10)
  return Number.isFinite(n) ? n : null
}

/** Precio de compra es-AR (4.800,50). Sin coma, los puntos son miles: 9.000 → 9000, no 9. */
function parsePurchaseUnitCostRaw(raw: string): number | null {
  const t = raw.trim()
  if (!t || t === ',') return null
  const normalized = t.includes(',')
    ? t.replace(/\./g, '').replace(',', '.')
    : t.replace(/\./g, '')
  const n = Number(normalized)
  const rounded = roundPurchaseUnitCost(n)
  return Number.isFinite(rounded) ? rounded : null
}

/** Kilos es-AR. El campo muestra 1250 kg como «1.250»: ahí el punto es de miles. «12.5» sigue siendo 12 y medio. */
function parseKgRaw(raw: string): number | null {
  const t = raw.trim()
  if (!t) return null
  const normalized = t.includes(',') || /^[1-9]\d{0,2}(\.\d{3})+$/.test(t)
    ? t.replace(/\./g, '').replace(',', '.')
    : t
  const n = Number(normalized)
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

export function merchFormLineToDraft(line: MerchVisitFormLine): MerchVisitLineDraft | { error: string } {
  const name = line.name.trim()
  if (!name) return { error: 'Indicá el producto.' }
  const costUnit = coerceMerchCostUnit(line.costUnit)
  const moneyRole = coerceMerchMoneyRole(line.moneyRole)
  // El pollo viejo marca weighPieces sin modalidad: sigue siendo un kilo por cajón.
  const weighMode = coerceMerchWeighMode(line.weighMode)
    ?? (line.weighPieces && costUnit === 'pack' ? 'each' : null)
  const parsedCost = parsePurchaseUnitCostRaw(line.unitCostRaw)
  const isPieces = line.weighPieces && costUnit !== 'pack'
  const pieceKey = merchNameKey(name)
  const pieceLump = isPieces && (
    pieceKey === merchNameKey(MEDIA_RES_VISIT_NAME) || pieceKey === merchNameKey(DELANTERO_VISIT_NAME)
  )
  // Media res y delantero: sin precio por kilo; a lo sumo, lo pagado por la entrega.
  let deliveryPaid: number | null | undefined
  if (pieceLump) {
    const paid = parsePesosRaw(line.deliveryPaidRaw ?? '')
    deliveryPaid = paid != null && paid > 0 ? paid : null
  } else if (isPieces) {
    if ((moneyRole === 'payable' || moneyRole === 'informed') && (parsedCost == null || parsedCost <= 0)) {
      return { error: `Indicá el precio de ${name}.` }
    }
  } else if (parsedCost == null || parsedCost <= 0) {
    return {
      error: costUnit === 'pack'
        ? `Indicá el precio por ${packLabelSingular(line.purchasePackLabel)} de ${name}.`
        : `Indicá el precio de compra de ${name}.`,
    }
  }
  const unitCost = parsedCost ?? 0
  const collectWeights = isPieces || (costUnit === 'pack' && (weighMode === 'each' || weighMode === 'total'))
  const weightsKg = collectWeights
    ? line.weightRaws.map(raw => parseKgRaw(raw)).filter((n): n is number => n != null && n > 0)
    : []
  if (costUnit === 'pack' && weighMode === 'total') {
    if (weightsKg.length !== 1) return { error: 'Indicá el peso total.' }
  } else if (costUnit === 'pack' && weighMode === 'each') {
    const packs = parsePesosRaw(line.packCountRaw)
    if (packs != null && packs > 0 && weightsKg.length !== packs) {
      return { error: `Cada ${packLabelSingular(line.purchasePackLabel)} necesita su kilo.` }
    }
  } else if (isPieces) {
    const pieces = parsePesosRaw(line.countRaw)
    if (pieces != null && pieces > 0 && weightsKg.length !== pieces) {
      const noun = pieceKey === merchNameKey(DELANTERO_VISIT_NAME) ? 'delantero' : 'media res'
      return { error: `Cargá el kilo de cada ${noun}.` }
    }
  }
  return {
    productId: line.productId,
    name,
    catalogUnit: line.catalogUnit,
    purchasePackLabel: line.purchasePackLabel,
    purchasePackContents: line.purchasePackContents,
    kg: line.catalogUnit === 'kg' || (line.catalogUnit == null && !line.weighPieces && line.kgRaw.trim())
      ? parseKgRaw(line.kgRaw)
      : null,
    packCount: parsePesosRaw(line.packCountRaw),
    count: parsePesosRaw(line.countRaw),
    weightsKg,
    unitCost: pieceLump ? 0 : unitCost,
    costUnit,
    packKg: formLineTakesPackKg(line) ? parseKgRaw(line.packKgRaw ?? '') : null,
    weighMode,
    moneyRole: pieceLump
      ? (deliveryPaid != null && deliveryPaid > 0 ? 'informed' : 'none')
      : (isPieces ? (moneyRole ?? (unitCost > 0 ? 'informed' : 'none')) : (moneyRole ?? 'payable')),
    ...(pieceLump ? { deliveryPaid } : {}),
    notForSale: line.notForSale === true,
  }
}

export function visitLinesFromForm(lines: MerchVisitFormLine[]):
  | { ok: true; drafts: MerchVisitLineDraft[]; total: number }
  | { ok: false; error: string } {
  const drafts: MerchVisitLineDraft[] = []
  for (const line of lines) {
    const draft = merchFormLineToDraft(line)
    if ('error' in draft) return { ok: false, error: draft.error }
    const resolved = resolveMerchVisitLine(draft, { id: line.key, sortOrder: drafts.length })
    if (!resolved.ok) return { ok: false, error: resolved.error }
    drafts.push(draft)
  }
  if (drafts.length === 0) return { ok: false, error: 'Agregá al menos un producto.' }
  const resolvedAll = drafts.map((d, i) => resolveMerchVisitLine(d, { id: `l${i}`, sortOrder: i }))
  const snapshots = resolvedAll.flatMap(r => r.ok ? [r.line] : [])
  if (snapshots.length !== drafts.length) return { ok: false, error: 'Revisá los renglones.' }
  return { ok: true, drafts, total: merchVisitTotal(snapshots) }
}

export function parseMerchVisitFormLines(raw: string | null | undefined): MerchVisitFormLine[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const lines: MerchVisitFormLine[] = []
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      if (typeof r['name'] !== 'string' || typeof r['key'] !== 'string') continue
      const catalogUnit = r['catalogUnit'] === 'kg' || r['catalogUnit'] === 'unit' ? r['catalogUnit'] : null
      lines.push({
        key: String(r['key']),
        productId: typeof r['productId'] === 'string' && r['productId'] ? r['productId'] : null,
        name: String(r['name'] ?? ''),
        catalogUnit,
        purchasePackLabel: typeof r['purchasePackLabel'] === 'string' ? r['purchasePackLabel'] : null,
        purchasePackContents: typeof r['purchasePackContents'] === 'number' ? r['purchasePackContents'] : null,
        kgRaw: typeof r['kgRaw'] === 'string' ? r['kgRaw'] : '',
        packCountRaw: typeof r['packCountRaw'] === 'string' ? r['packCountRaw'] : '',
        countRaw: typeof r['countRaw'] === 'string' ? r['countRaw'] : '',
        weightRaws: Array.isArray(r['weightRaws']) ? r['weightRaws'].filter((x): x is string => typeof x === 'string') : [],
        unitCostRaw: typeof r['unitCostRaw'] === 'string' ? r['unitCostRaw'] : '',
        deliveryPaidRaw: typeof r['deliveryPaidRaw'] === 'string' ? r['deliveryPaidRaw'] : '',
        weighPieces: r['weighPieces'] === true,
        costUnit: coerceMerchCostUnit(r['costUnit']),
        weighMode: coerceMerchWeighMode(r['weighMode']),
        moneyRole: coerceMerchMoneyRole(r['moneyRole']),
        notForSale: r['notForSale'] === true,
        packKgRaw: typeof r['packKgRaw'] === 'string' ? r['packKgRaw'] : '',
      })
    }
    return lines.slice(0, MERCH_INTAKE_MAX_LINES)
  } catch {
    return []
  }
}
