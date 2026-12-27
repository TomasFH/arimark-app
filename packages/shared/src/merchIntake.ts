/**
 * Puente v1.0 de ingreso de mercadería (FEAT-MERCH-INTAKE-01).
 *
 * Un registro = una entrega (varias líneas). Los rubros los arma el admin
 * (toda la licencia). Las plantillas de medición son fijas en código.
 *
 * Campos canónicos por línea (count, netKg, unitCount, kgPerUnit, createdAt
 * del encabezado) quedan listos para estadísticas semanales/mensuales:
 * agrupar por rubroId + storeId en un rango ISO. No implementa esas pantallas.
 */

export const MERCH_INTAKE_TEMPLATES = ['pieces_weight', 'packs', 'weight', 'count'] as const
export type MerchIntakeTemplate = (typeof MERCH_INTAKE_TEMPLATES)[number]

export const MERCH_INTAKE_TEMPLATE_LABELS: Record<MerchIntakeTemplate, string> = {
  pieces_weight: 'Piezas con kilo cada una',
  packs: 'Envases del proveedor (cajón / maple)',
  weight: 'Solo kilos',
  count: 'Solo unidades',
}

export const MERCH_INTAKE_PAYMENT_KINDS = ['none', 'paid_now', 'on_account'] as const
export type MerchIntakePaymentKind = (typeof MERCH_INTAKE_PAYMENT_KINDS)[number]

export const MERCH_INTAKE_PAYMENT_LABELS: Record<MerchIntakePaymentKind, string> = {
  none: 'Sin pago',
  paid_now: 'Pagó ahora',
  on_account: 'Queda debiendo',
}

/** Compat docs viejos (un renglón kg|u). */
export const MERCH_INTAKE_UNITS = ['kg', 'u'] as const
export type MerchIntakeUnit = (typeof MERCH_INTAKE_UNITS)[number]

export const MERCH_INTAKE_NOTES_MAX = 300
export const MERCH_INTAKE_NAME_MAX = 80
export const MERCH_INTAKE_QUANTITY_MAX = 99_999
export const MERCH_INTAKE_MAX_WEIGHTS = 40
export const MERCH_INTAKE_MAX_LINES = 20
export const MERCH_INTAKE_EXPENSE_CONCEPT_RE = /^mercader[ií]a\s*:/i

export function coerceMerchIntakeUnit(value: unknown): MerchIntakeUnit | null {
  return value === 'kg' || value === 'u' ? value : null
}

export function coerceMerchIntakePaymentKind(value: unknown): MerchIntakePaymentKind | null {
  return value === 'none' || value === 'paid_now' || value === 'on_account' ? value : null
}

export function coerceMerchIntakeTemplate(value: unknown): MerchIntakeTemplate | null {
  return (MERCH_INTAKE_TEMPLATES as readonly string[]).includes(value as string)
    ? (value as MerchIntakeTemplate)
    : null
}

export interface FactoryMerchRubro {
  id: string
  name: string
  template: MerchIntakeTemplate
  packContents: number | null
  packTareKg: number | null
  packLabel: string | null
  sortOrder: number
}

/** Semillas de fábrica (ids estables entre PCs). El admin puede archivarlas o crear otras. */
export const FACTORY_MERCH_RUBROS: readonly FactoryMerchRubro[] = [
  { id: 'rubro_media_res', name: 'Media res', template: 'pieces_weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 10 },
  { id: 'rubro_delantero', name: 'Delantero', template: 'pieces_weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 15 },
  { id: 'rubro_pollo_entero', name: 'Pollo entero', template: 'packs', packContents: null, packTareKg: null, packLabel: 'Cajón', sortOrder: 20 },
  { id: 'rubro_maple', name: 'Maple', template: 'packs', packContents: null, packTareKg: null, packLabel: 'Maple', sortOrder: 30 },
  { id: 'rubro_cerdo', name: 'Cerdo', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 40 },
  { id: 'rubro_bondiola', name: 'Bondiola', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 50 },
  { id: 'rubro_costilla_cerdo', name: 'Costilla de cerdo', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 60 },
  { id: 'rubro_chinchulin', name: 'Chinchulín', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 70 },
  { id: 'rubro_chorizo', name: 'Chorizo', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 80 },
  { id: 'rubro_morcilla', name: 'Morcilla', template: 'weight', packContents: null, packTareKg: null, packLabel: null, sortOrder: 90 },
  { id: 'rubro_carbon', name: 'Carbón', template: 'count', packContents: null, packTareKg: null, packLabel: null, sortOrder: 100 },
  { id: 'rubro_lenia', name: 'Leña', template: 'count', packContents: null, packTareKg: null, packLabel: null, sortOrder: 110 },
  { id: 'rubro_limpieza', name: 'Limpieza', template: 'count', packContents: null, packTareKg: null, packLabel: null, sortOrder: 120 },
]

export interface MerchLineFacts {
  count: number
  packContents: number | null
  packTareKg: number | null
  hasIce: boolean
  grossKg: number | null
  netKg: number | null
  unitCount: number | null
  kgPerUnit: number | null
  weightsKg: number[]
}

export type MerchLineComputeInput =
  | { template: 'pieces_weight'; weightsKg: number[] }
  | { template: 'packs'; packGrossKg: number[]; packContents: number; packTareKg: number; hasIce: boolean }
  | { template: 'weight'; kg: number }
  | { template: 'count'; count: number }

export type MerchLineComputeResult =
  | { ok: true; facts: MerchLineFacts }
  | { ok: false; error: string }

function roundKg(n: number): number {
  return Math.round(n * 1000) / 1000
}

/** Nombre del envase del proveedor cuando nadie anotó otro. */
export const DEFAULT_PACK_LABEL = 'Cajón'
/** Envase de un renglón viejo que no guardó el nombre. */
const UNKNOWN_PACK_LABEL = 'envase'
export const PACK_LABEL_MAX = 40

/** Nombre del envase limpio (bolsa, caja, cajón). Null si está vacío. */
export function normalizePackLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const label = value.trim().replace(/\s+/g, ' ')
  return label ? label.slice(0, PACK_LABEL_MAX) : null
}

/** Kilos que trae cada envase, al gramo. Null si no es un peso válido. */
export function normalizePackKg(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MERCH_INTAKE_QUANTITY_MAX) {
    return null
  }
  const kg = roundKg(value)
  return kg > 0 ? kg : null
}

/** «Bolsa» → «bolsas», «Cajón» → «cajones», «Cajón de 12» → «cajones de 12». */
export function packLabelPlural(label: string): string {
  const [first = '', ...rest] = label.trim().toLowerCase().split(/\s+/)
  return [pluralWord(first), ...rest].join(' ')
}

function pluralWord(word: string): string {
  if (/[oó]n$/.test(word)) return `${word.slice(0, -2)}ones`
  if (word.endsWith('z')) return `${word.slice(0, -1)}ces`
  if (/[lrd]$/.test(word)) return `${word}es`
  if (!/\p{L}$/u.test(word) || /[sx]$/.test(word)) return word
  return `${word}s`
}

/** «1 bolsa», «3 bolsas». */
export function formatPackQuantity(count: number, label: string): string {
  return count === 1 ? `1 ${label.trim().toLowerCase()}` : `${count} ${packLabelPlural(label)}`
}

function validateWeights(weightsKg: number[], label: string): string | null {
  if (!Array.isArray(weightsKg) || weightsKg.length < 1) {
    return `Indicá el peso de cada ${label}.`
  }
  if (weightsKg.length > MERCH_INTAKE_MAX_WEIGHTS) {
    return `Como máximo ${MERCH_INTAKE_MAX_WEIGHTS} ${label}s por renglón.`
  }
  for (const w of weightsKg) {
    if (!Number.isFinite(w) || w <= 0 || w > MERCH_INTAKE_QUANTITY_MAX) {
      return `Cada ${label} necesita un peso mayor a 0.`
    }
  }
  return null
}

export function computeMerchLineFacts(input: MerchLineComputeInput): MerchLineComputeResult {
  if (input.template === 'pieces_weight') {
    const err = validateWeights(input.weightsKg, 'pieza')
    if (err) return { ok: false, error: err }
    const weightsKg = input.weightsKg.map(roundKg)
    const grossKg = roundKg(weightsKg.reduce((s, w) => s + w, 0))
    const count = weightsKg.length
    return {
      ok: true,
      facts: {
        count,
        packContents: null,
        packTareKg: null,
        hasIce: false,
        grossKg,
        netKg: grossKg,
        unitCount: count,
        kgPerUnit: roundKg(grossKg / count),
        weightsKg,
      },
    }
  }

  if (input.template === 'packs') {
    const err = validateWeights(input.packGrossKg, 'envase')
    if (err) return { ok: false, error: err }
    if (!Number.isInteger(input.packContents) || input.packContents <= 0) {
      return { ok: false, error: 'Indicá cuántas unidades van en cada envase.' }
    }
    if (!Number.isFinite(input.packTareKg) || input.packTareKg < 0) {
      return { ok: false, error: 'La tara del envase no puede ser negativa.' }
    }
    const weightsKg = input.packGrossKg.map(roundKg)
    const count = weightsKg.length
    const grossKg = roundKg(weightsKg.reduce((s, w) => s + w, 0))
    const tareTotal = roundKg(count * input.packTareKg)
    const netKg = roundKg(Math.max(0, grossKg - tareTotal))
    const unitCount = count * input.packContents
    return {
      ok: true,
      facts: {
        count,
        packContents: input.packContents,
        packTareKg: roundKg(input.packTareKg),
        hasIce: input.hasIce === true,
        grossKg,
        netKg,
        unitCount,
        kgPerUnit: unitCount > 0 ? roundKg(netKg / unitCount) : null,
        weightsKg,
      },
    }
  }

  if (input.template === 'weight') {
    if (!Number.isFinite(input.kg) || input.kg <= 0 || input.kg > MERCH_INTAKE_QUANTITY_MAX) {
      return { ok: false, error: 'Indicá los kilos (mayor a 0).' }
    }
    const kg = roundKg(input.kg)
    return {
      ok: true,
      facts: {
        count: 1,
        packContents: null,
        packTareKg: null,
        hasIce: false,
        grossKg: kg,
        netKg: kg,
        unitCount: null,
        kgPerUnit: null,
        weightsKg: [kg],
      },
    }
  }

  if (!Number.isInteger(input.count) || input.count <= 0 || input.count > MERCH_INTAKE_QUANTITY_MAX) {
    return { ok: false, error: 'Indicá la cantidad (entero mayor a 0).' }
  }
  return {
    ok: true,
    facts: {
      count: input.count,
      packContents: null,
      packTareKg: null,
      hasIce: false,
      grossKg: null,
      netKg: null,
      unitCount: input.count,
      kgPerUnit: null,
      weightsKg: [],
    },
  }
}

export function parseMerchWeightsJson(raw: string | null | undefined): number[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
  } catch {
    return []
  }
}

export function merchIntakeExpenseConcept(rubroNames: string[]): string {
  const names = rubroNames.map(n => n.trim()).filter(Boolean)
  if (names.length === 0) return 'Mercadería'
  if (names.length === 1) return `Mercadería: ${names[0]}`
  const shown = names.slice(0, 3).join(', ')
  const extra = names.length > 3 ? '…' : ''
  return `Mercadería: ${shown}${extra}`
}

export function isMerchIntakeExpenseConcept(concept: string | null | undefined): boolean {
  return Boolean(concept && MERCH_INTAKE_EXPENSE_CONCEPT_RE.test(concept.trim()))
}

const kgAmountFormat = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
  useGrouping: true,
})

/** Kilos como se leen en Argentina, hasta el gramo y sin ceros de relleno. */
export function formatKg3(kg: number): string {
  if (!Number.isFinite(kg)) return '0 kg'
  return `${kgAmountFormat.format(roundKg(kg))} kg`
}

export function formatMerchLineSummary(
  template: MerchIntakeTemplate,
  facts: Pick<MerchLineFacts, 'count' | 'netKg' | 'unitCount' | 'kgPerUnit' | 'packContents'>,
  packLabel?: string | null,
): string {
  if (template === 'pieces_weight') {
    const kg = facts.netKg != null ? ` · ${formatKg3(facts.netKg)}` : ''
    return `${facts.count} pza${facts.count === 1 ? '' : 's'}${kg}`
  }
  if (template === 'packs') {
    const units = facts.unitCount != null ? ` · ${facts.unitCount} u` : ''
    const kg = facts.netKg != null ? ` · ${formatKg3(facts.netKg)} neto` : ''
    const avg = facts.kgPerUnit != null ? ` · ${formatKg3(facts.kgPerUnit)}/u` : ''
    return `${formatPackHead(facts.count, packLabel ?? null)}${units}${kg}${avg}`
  }
  if (template === 'weight') {
    return facts.netKg != null ? formatKg3(facts.netKg) : '0 kg'
  }
  return `${facts.count} u`
}

export function summarizeMerchIntakeLines(
  lines: Array<{ netKg: number | null; unitCount: number | null }>,
): { lineCount: number; totalNetKg: number | null; totalUnitCount: number | null } {
  const lineCount = lines.length
  const kgParts = lines.map(l => l.netKg).filter((n): n is number => n != null)
  const unitParts = lines.map(l => l.unitCount).filter((n): n is number => n != null)
  return {
    lineCount,
    totalNetKg: kgParts.length === 0 ? null : roundKg(kgParts.reduce((s, n) => s + n, 0)),
    totalUnitCount: unitParts.length === 0 ? null : unitParts.reduce((s, n) => s + n, 0),
  }
}

export function merchNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
}

export function matchFactoryRubroByName(name: string): FactoryMerchRubro | null {
  const key = merchNameKey(name)
  if (!key) return null
  return FACTORY_MERCH_RUBROS.find(r => merchNameKey(r.name) === key) ?? null
}

export interface MerchLineDraftInput {
  rubroId: string
  weightsKg?: number[]
  kg?: number
  count?: number
  packContents?: number | null
  packTareKg?: number | null
  hasIce?: boolean
}

export interface MerchIntakeLineSnapshot {
  id: string
  rubroId: string
  rubroName: string
  template: MerchIntakeTemplate
  sortOrder: number
  packLabel: string | null
  count: number
  packContents: number | null
  packTareKg: number | null
  hasIce: boolean
  grossKg: number | null
  netKg: number | null
  unitCount: number | null
  kgPerUnit: number | null
  weightsKg: number[]
  productId: string | null
  nameKey: string
  costUnit: 'kg' | 'unit' | 'pack' | null
  unitCost: number
  costTotal: number
  packCount: number | null
  /**
   * Kilos que trae cada envase según la boleta o la etiqueta (bolsa de 5 kg).
   * Null si no se anotó y en las visitas de antes de guardarlo.
   */
  packKg: number | null
  /** null en visitas viejas: un kilo por cajón, no un peso total. */
  weighMode: 'each' | 'total' | null
  /** payable entra al total. informed es costo anotado. none no tiene precio. */
  moneyRole: 'payable' | 'informed' | 'none'
  notForSale: boolean
}

export function resolveMerchLineFacts(
  template: MerchIntakeTemplate,
  draft: MerchLineDraftInput,
  defaults: { packContents: number | null; packTareKg: number | null },
): MerchLineComputeResult {
  if (template === 'pieces_weight') {
    return computeMerchLineFacts({ template, weightsKg: draft.weightsKg ?? [] })
  }
  if (template === 'packs') {
    const packContents = draft.packContents ?? defaults.packContents
    const packTareKg = draft.packTareKg ?? defaults.packTareKg
    if (packContents == null) {
      return { ok: false, error: 'Indicá cuántas unidades van en cada envase (o cargalo en el rubro).' }
    }
    if (packTareKg == null) {
      return { ok: false, error: 'Indicá la tara del envase en kg (0 si no tiene). Podés guardarla en el rubro.' }
    }
    return computeMerchLineFacts({
      template: 'packs',
      packGrossKg: draft.weightsKg ?? [],
      packContents,
      packTareKg,
      hasIce: draft.hasIce === true,
    })
  }
  if (template === 'weight') {
    if (draft.kg == null) return { ok: false, error: 'Indicá los kilos (mayor a 0).' }
    return computeMerchLineFacts({ template: 'weight', kg: draft.kg })
  }
  if (draft.count == null) return { ok: false, error: 'Indicá la cantidad (entero mayor a 0).' }
  return computeMerchLineFacts({ template: 'count', count: draft.count })
}

export function serializeMerchWeightsJson(weightsKg: number[]): string {
  return JSON.stringify(weightsKg)
}

export function snapshotFromFacts(
  opts: {
    id: string
    rubroId: string
    rubroName: string
    template: MerchIntakeTemplate
    sortOrder: number
    packLabel: string | null
  },
  facts: MerchLineFacts,
): MerchIntakeLineSnapshot {
  return {
    ...opts,
    count: facts.count,
    packContents: facts.packContents,
    packTareKg: facts.packTareKg,
    hasIce: facts.hasIce,
    grossKg: facts.grossKg,
    netKg: facts.netKg,
    unitCount: facts.unitCount,
    kgPerUnit: facts.kgPerUnit,
    weightsKg: facts.weightsKg,
    productId: null,
    nameKey: merchNameKey(opts.rubroName),
    costUnit: null,
    unitCost: 0,
    costTotal: 0,
    packCount: null,
    packKg: null,
    weighMode: null,
    moneyRole: 'payable',
    notForSale: false,
  }
}

export function synthesizeLegacyMerchLine(opts: {
  intakeId: string
  category: string
  unit: MerchIntakeUnit
  quantity: number
}): MerchIntakeLineSnapshot {
  const name = opts.category.trim() || 'Mercadería'
  const factory = matchFactoryRubroByName(name)
  const template: MerchIntakeTemplate = opts.unit === 'kg' ? 'weight' : 'count'
  const computed = opts.unit === 'kg'
    ? computeMerchLineFacts({ template: 'weight', kg: opts.quantity })
    : computeMerchLineFacts({
      template: 'count',
      count: Number.isInteger(opts.quantity) ? opts.quantity : Math.round(opts.quantity),
    })
  const facts: MerchLineFacts = computed.ok
    ? computed.facts
    : {
      count: 1,
      packContents: null,
      packTareKg: null,
      hasIce: false,
      grossKg: null,
      netKg: null,
      unitCount: null,
      kgPerUnit: null,
      weightsKg: [],
    }
  return snapshotFromFacts({
    id: `${opts.intakeId}-l1`,
    rubroId: factory?.id ?? `legacy_${opts.intakeId}`,
    rubroName: name,
    template,
    sortOrder: 0,
    packLabel: factory?.packLabel ?? null,
  }, facts)
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/**
 * Precio unitario de compra en pesos, con centavos.
 * Math.round(n * 100) / 100 antes de persistir o multiplicar, para no guardar basura binaria.
 * En montos ≥ 0, el .5 se aleja de cero (4800.505 → 4800.51). No reescala: 9000 sigue siendo 9000.
 */
export function roundPurchaseUnitCost(n: number): number {
  if (!Number.isFinite(n) || n < 0) return Number.NaN
  return Math.round(n * 100) / 100
}

function purchaseUnitCostOrZero(value: unknown): number {
  const n = asFiniteNumber(value)
  if (n == null || n < 0) return 0
  const rounded = roundPurchaseUnitCost(n)
  return Number.isFinite(rounded) ? rounded : 0
}

/**
 * Pesos de una línea que entran en Compras.
 * Pagada o no, y también el costo informado. Sin precio o `none` no es cero: no entra.
 */
export function linePurchaseCost(line: {
  costTotal?: number | null
  moneyRole?: string | null
}): number {
  if (line.moneyRole === 'none') return 0
  const cost = Math.round(Number(line.costTotal ?? 0))
  if (!Number.isFinite(cost) || cost <= 0) return 0
  return cost
}

export function parseMerchLineSnapshot(raw: unknown, index: number, intakeId: string): MerchIntakeLineSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  const template = coerceMerchIntakeTemplate(data['template'])
  if (!template) return null
  const rubroId = typeof data['rubroId'] === 'string' ? data['rubroId'].trim() : ''
  const rubroName = typeof data['rubroName'] === 'string' ? data['rubroName'].trim() : ''
  if (!rubroId || !rubroName) return null
  const count = asFiniteNumber(data['count'])
  if (count == null || count <= 0) return null
  const packContents = asFiniteNumber(data['packContents'])
  const packTareKg = asFiniteNumber(data['packTareKg'])
  const grossKg = asFiniteNumber(data['grossKg'])
  const netKg = asFiniteNumber(data['netKg'])
  const unitCount = asFiniteNumber(data['unitCount'])
  const kgPerUnit = asFiniteNumber(data['kgPerUnit'])
  const sortOrder = asFiniteNumber(data['sortOrder'])
  const id = typeof data['id'] === 'string' && data['id'].trim()
    ? data['id'].trim()
    : `${intakeId}-l${index + 1}`
  const packLabel = typeof data['packLabel'] === 'string' ? data['packLabel'] : null
  const weightsKg = Array.isArray(data['weightsKg'])
    ? data['weightsKg'].filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
    : parseMerchWeightsJson(typeof data['weightsJson'] === 'string' ? data['weightsJson'] : null)
  return {
    id,
    rubroId,
    rubroName: rubroName.slice(0, MERCH_INTAKE_NAME_MAX),
    template,
    sortOrder: sortOrder != null ? Math.round(sortOrder) : index,
    packLabel,
    count: Math.round(count),
    packContents: packContents != null ? Math.round(packContents) : null,
    packTareKg,
    hasIce: data['hasIce'] === true,
    grossKg,
    netKg,
    unitCount: unitCount != null ? Math.round(unitCount) : null,
    kgPerUnit,
    weightsKg,
    productId: typeof data['productId'] === 'string' && data['productId'].trim() ? data['productId'].trim() : null,
    nameKey: typeof data['nameKey'] === 'string' && data['nameKey'].trim()
      ? data['nameKey'].trim()
      : merchNameKey(rubroName),
    costUnit: data['costUnit'] === 'kg' || data['costUnit'] === 'unit' || data['costUnit'] === 'pack'
      ? data['costUnit']
      : null,
    unitCost: purchaseUnitCostOrZero(data['unitCost']),
    costTotal: Math.max(0, Math.round(asFiniteNumber(data['costTotal']) ?? 0)),
    packCount: (() => {
      const n = asFiniteNumber(data['packCount'])
      return n != null && n > 0 ? Math.round(n) : null
    })(),
    packKg: normalizePackKg(asFiniteNumber(data['packKg'])),
    weighMode: data['weighMode'] === 'each' || data['weighMode'] === 'total' ? data['weighMode'] : null,
    moneyRole: data['moneyRole'] === 'informed' || data['moneyRole'] === 'none'
      ? data['moneyRole']
      : 'payable',
    notForSale: data['notForSale'] === true,
  }
}

export function parseMerchLinesFromUnknown(
  rawLines: unknown,
  fallback: { intakeId: string; category?: unknown; unit?: unknown; quantity?: unknown },
): MerchIntakeLineSnapshot[] {
  if (Array.isArray(rawLines) && rawLines.length > 0) {
    const parsed = rawLines
      .map((row, i) => parseMerchLineSnapshot(row, i, fallback.intakeId))
      .filter((row): row is MerchIntakeLineSnapshot => row != null)
      .slice(0, MERCH_INTAKE_MAX_LINES)
    if (parsed.length > 0) return parsed
  }
  const category = typeof fallback.category === 'string' ? fallback.category : ''
  const unit = coerceMerchIntakeUnit(fallback.unit)
  const quantity = asFiniteNumber(fallback.quantity)
  if (!category || !unit || quantity == null || quantity <= 0) return []
  return [synthesizeLegacyMerchLine({
    intakeId: fallback.intakeId,
    category,
    unit,
    quantity,
  })]
}

export function merchLineToFirestore(line: MerchIntakeLineSnapshot): Record<string, unknown> {
  return {
    id: line.id,
    rubroId: line.rubroId,
    rubroName: line.rubroName,
    template: line.template,
    sortOrder: line.sortOrder,
    packLabel: line.packLabel,
    count: line.count,
    packContents: line.packContents,
    packTareKg: line.packTareKg,
    hasIce: line.hasIce,
    grossKg: line.grossKg,
    netKg: line.netKg,
    unitCount: line.unitCount,
    kgPerUnit: line.kgPerUnit,
    weightsKg: line.weightsKg,
    productId: line.productId,
    nameKey: line.nameKey,
    costUnit: line.costUnit,
    unitCost: line.unitCost,
    costTotal: line.costTotal,
    packCount: line.packCount,
    packKg: line.packKg,
    weighMode: line.weighMode,
    moneyRole: line.moneyRole,
    notForSale: line.notForSale,
  }
}

export function formatMerchIntakeTitle(lines: MerchIntakeLineSnapshot[]): string {
  if (lines.length === 0) return 'Mercadería'
  return lines
    .map(line => `${line.rubroName} · ${formatMerchLineSummary(line.template, line, line.packLabel)}`)
    .join(' · ')
}

/**
 * Entrega ya joineada en SQLite: `cashOut` es `expenses.amount`
 * (0 si fue digital o no hubo gasto) y `oldDebtSettled` es la deuda vieja
 * saldada en ese gasto.
 */
export interface MerchWeekIntakeInput {
  id: string
  providerId: string | null
  providerName: string | null
  createdAt: string
  createdByName: string
  storeId: string
  storeName: string
  notes: string | null
  paidAmount: number
  debtAmount: number
  cashOut: number
  oldDebtSettled: number
  /** Deuda con el proveedor en el local de la visita antes y después de cargarla. Null en visitas viejas. */
  debtBefore?: number | null
  debtAfter?: number | null
  /** false: se guardó sin internet, con un saldo sin confirmar. */
  debtConfirmed?: boolean | null
  lines: MerchIntakeLineSnapshot[]
  /** Última corrección o anulación. Ausente o null si nunca se corrigió. */
  revision?: MerchVisitRevision | null
}

/** Última corrección de una visita: quién, cuándo, por qué y cuánto era. */
export interface MerchVisitRevision {
  reason: string | null
  byName: string | null
  at: string
  /** Anulada: sin renglones y en $0. */
  voided: boolean
  /** Total al confirmarla, antes de la primera corrección. */
  originalTotal: number | null
  /** Renglones al confirmarla, para mostrarlos tachados. Ausente donde no hace falta. */
  originalLines?: MerchIntakeLineSnapshot[] | null
}

export interface MerchWeekRubroTotal {
  rubroId: string
  rubroName: string
  template: MerchIntakeTemplate
  packLabel: string | null
  pieces: number
  packs: number
  netKg: number
  units: number
  qtyLabel: string
}

export interface MerchWeekDelivery {
  id: string
  createdAt: string
  createdByName: string
  storeId: string
  storeName: string
  notes: string | null
  lines: MerchIntakeLineSnapshot[]
  /** Efectivo de esta visita más lo que se usó para deuda vieja. */
  paid: number
  /** Parte de `paid` que canceló deuda de visitas anteriores. */
  oldDebtSettled: number
  cashOut: number
  debt: number
  /**
   * Deuda total con el proveedor en el local de la visita, antes y después
   * (negativo = a favor). Null en visitas anteriores a guardarla.
   */
  debtBefore: number | null
  debtAfter: number | null
  /** false: se guardó sin internet, con un saldo sin confirmar. */
  debtConfirmed: boolean
  revision: MerchVisitRevision | null
}

export interface MerchWeekProviderBlock {
  providerId: string | null
  providerName: string
  paid: number
  cashOut: number
  debt: number
  deliveries: MerchWeekDelivery[]
}

export interface MerchWeekBook {
  rubros: MerchWeekRubroTotal[]
  paid: number
  cashOut: number
  debt: number
  providers: MerchWeekProviderBlock[]
}

function pesos(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n)
}

/** Saldo en pesos enteros; puede ser negativo (a favor). */
function wholePesosOrNull(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n)) return null
  return Math.round(n)
}

function deliveryMoney(row: MerchWeekIntakeInput): { paid: number; cashOut: number; debt: number } {
  return {
    paid: pesos(row.paidAmount) + pesos(row.oldDebtSettled),
    cashOut: pesos(row.cashOut),
    debt: pesos(row.debtAmount),
  }
}

function providerGroupKey(row: MerchWeekIntakeInput): string {
  const id = row.providerId?.trim()
  if (id) return `id:${id}`
  return `name:${merchNameKey(row.providerName ?? '')}`
}

function providerLabel(name: string | null | undefined): string {
  const trimmed = name?.trim()
  return trimmed ? trimmed : 'Sin proveedor'
}

function formatPackHead(count: number, packLabel: string | null): string {
  return formatPackQuantity(count, normalizePackLabel(packLabel) ?? UNKNOWN_PACK_LABEL)
}

function formatWeekRubroQty(total: {
  template: MerchIntakeTemplate
  packLabel: string | null
  pieces: number
  packs: number
  netKg: number
  units: number
}): string {
  if (total.template === 'pieces_weight') {
    const units = total.pieces === 1 ? '1 u' : `${total.pieces} u`
    if (total.netKg > 0) return `${units} · ${formatKg3(total.netKg)}`
    return units
  }
  if (total.template === 'packs') {
    const parts = [formatPackHead(total.packs, total.packLabel)]
    if (total.units > 0) parts.push(`${total.units} u`)
    if (total.netKg > 0) parts.push(`${formatKg3(total.netKg)} neto`)
    return parts.join(' · ')
  }
  if (total.template === 'weight') {
    return total.netKg > 0 ? formatKg3(total.netKg) : '0 kg'
  }
  const n = total.units > 0 ? total.units : total.pieces
  return n === 1 ? '1 u' : `${n} u`
}

interface RubroAcc {
  rubroId: string
  rubroName: string
  template: MerchIntakeTemplate
  packLabel: string | null
  pieces: number
  packs: number
  netKg: number
  units: number
  seenAt: string
}

function addRubroLine(acc: RubroAcc, line: MerchIntakeLineSnapshot, createdAt: string): void {
  if (createdAt >= acc.seenAt) {
    acc.rubroName = line.rubroName
    acc.template = line.template
    acc.packLabel = line.packLabel
    acc.seenAt = createdAt
  }
  if (line.template === 'pieces_weight') acc.pieces += line.count
  if (line.template === 'packs') acc.packs += line.packCount != null && line.packCount > 0 ? line.packCount : line.count
  if (line.template === 'packs' && line.unitCount != null) acc.units += line.unitCount
  if (line.template === 'count') acc.units += line.unitCount != null ? line.unitCount : line.count
  if (line.netKg != null && Number.isFinite(line.netKg)) acc.netKg = roundKg(acc.netKg + line.netKg)
}

/**
 * Arma el libro de la semana: un renglón por rubro (sin promediar kg/u)
 * y un bloque por proveedor que tuvo al menos una entrega.
 */
export function buildMerchWeekBook(rows: MerchWeekIntakeInput[]): MerchWeekBook {
  const rubros = new Map<string, RubroAcc>()
  const providers = new Map<string, {
    providerId: string | null
    providerName: string
    paid: number
    cashOut: number
    debt: number
    latestAt: string
    deliveries: MerchWeekDelivery[]
  }>()

  let paid = 0
  let cashOut = 0
  let debt = 0

  for (const row of rows) {
    const money = deliveryMoney(row)
    paid += money.paid
    cashOut += money.cashOut
    debt += money.debt

    for (const line of row.lines) {
      const existing = rubros.get(line.rubroId)
      if (!existing) {
        const acc: RubroAcc = {
          rubroId: line.rubroId,
          rubroName: line.rubroName,
          template: line.template,
          packLabel: line.packLabel,
          pieces: 0,
          packs: 0,
          netKg: 0,
          units: 0,
          seenAt: '',
        }
        addRubroLine(acc, line, row.createdAt)
        rubros.set(line.rubroId, acc)
      } else {
        addRubroLine(existing, line, row.createdAt)
      }
    }

    const key = providerGroupKey(row)
    const delivery: MerchWeekDelivery = {
      id: row.id,
      createdAt: row.createdAt,
      createdByName: row.createdByName,
      storeId: row.storeId,
      storeName: row.storeName,
      notes: row.notes,
      lines: [...row.lines].sort((a, b) => a.sortOrder - b.sortOrder),
      paid: money.paid,
      oldDebtSettled: pesos(row.oldDebtSettled),
      cashOut: money.cashOut,
      debt: money.debt,
      debtBefore: wholePesosOrNull(row.debtBefore),
      debtAfter: wholePesosOrNull(row.debtAfter),
      debtConfirmed: row.debtConfirmed !== false,
      revision: row.revision ?? null,
    }
    const block = providers.get(key)
    if (!block) {
      providers.set(key, {
        providerId: row.providerId?.trim() || null,
        providerName: providerLabel(row.providerName),
        paid: money.paid,
        cashOut: money.cashOut,
        debt: money.debt,
        latestAt: row.createdAt,
        deliveries: [delivery],
      })
    } else {
      block.paid += money.paid
      block.cashOut += money.cashOut
      block.debt += money.debt
      block.deliveries.push(delivery)
      if (row.createdAt >= block.latestAt) {
        block.latestAt = row.createdAt
        block.providerName = providerLabel(row.providerName)
        block.providerId = row.providerId?.trim() || block.providerId
      }
    }
  }

  const rubroTotals: MerchWeekRubroTotal[] = [...rubros.values()].map(acc => ({
    rubroId: acc.rubroId,
    rubroName: acc.rubroName,
    template: acc.template,
    packLabel: acc.packLabel,
    pieces: acc.pieces,
    packs: acc.packs,
    netKg: acc.netKg,
    units: acc.units,
    qtyLabel: formatWeekRubroQty(acc),
  }))
  rubroTotals.sort((a, b) => a.rubroName.localeCompare(b.rubroName, 'es'))

  const providerBlocks: MerchWeekProviderBlock[] = [...providers.values()].map(block => ({
    providerId: block.providerId,
    providerName: block.providerName,
    paid: block.paid,
    cashOut: block.cashOut,
    debt: block.debt,
    deliveries: [...block.deliveries].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }))
  providerBlocks.sort((a, b) => a.providerName.localeCompare(b.providerName, 'es'))

  return { rubros: rubroTotals, paid, cashOut, debt, providers: providerBlocks }
}

function linePriceIsInVisitTotal(line: { moneyRole?: MerchIntakeLineSnapshot['moneyRole'] | null }): boolean {
  return line.moneyRole !== 'informed' && line.moneyRole !== 'none'
}

/**
 * Oculta el precio de las líneas que `hideLine` marca.
 * Si ese precio entraba al total de la visita, sale del pago de esta visita y de la deuda.
 * El pago de deuda anterior no se toca. El costo informado (la media res anotada) tampoco.
 */
export function redactMerchWeekBook<T extends MerchWeekBook>(
  book: T,
  hideLine: (line: MerchIntakeLineSnapshot) => boolean,
): T {
  let paid = 0
  let debt = 0
  const providers = book.providers.map(provider => {
    let providerPaid = 0
    let providerDebt = 0
    const deliveries = provider.deliveries.map(delivery => {
      let hiddenFromTotal = 0
      const lines = delivery.lines.map(line => {
        if (!hideLine(line)) return line
        if (linePriceIsInVisitTotal(line)) {
          hiddenFromTotal += Math.max(0, Math.round(line.costTotal))
        }
        return { ...line, unitCost: 0, costTotal: 0, moneyRole: 'none' as const }
      })
      const oldDebt = Math.max(0, delivery.oldDebtSettled)
      const visitPaid = Math.max(0, delivery.paid - oldDebt)
      const fromVisit = Math.min(visitPaid, hiddenFromTotal)
      const nextPaid = visitPaid - fromVisit + oldDebt
      const nextDebt = Math.max(0, delivery.debt - (hiddenFromTotal - fromVisit))
      providerPaid += nextPaid
      providerDebt += nextDebt
      return { ...delivery, lines, paid: nextPaid, oldDebtSettled: oldDebt, debt: nextDebt }
    })
    paid += providerPaid
    debt += providerDebt
    return { ...provider, deliveries, paid: providerPaid, debt: providerDebt }
  })
  return { ...book, providers, paid, debt }
}

export interface OldDebtIntakeRef {
  id: string
  expenseId: string | null
}

export interface OldDebtPaymentRef {
  amount: number
  expenseId: string | null
}

/**
 * Cuánto de deuda anterior corresponde a cada visita.
 * El pago y la visita comparten `expenseId`. Sin ese id no hay unión:
 * dos visitas del mismo proveedor en el mismo turno no se adivinan.
 */
export function oldDebtByIntake(
  intakes: readonly OldDebtIntakeRef[],
  payments: readonly OldDebtPaymentRef[],
): Map<string, number> {
  const totals = new Map<string, number>()
  const byExpense = new Map<string, string>()
  for (const intake of intakes) {
    if (intake.expenseId && !byExpense.has(intake.expenseId)) {
      byExpense.set(intake.expenseId, intake.id)
    }
  }
  for (const payment of payments) {
    if (!payment.expenseId) continue
    const intakeId = byExpense.get(payment.expenseId)
    if (!intakeId) continue
    const pesos = Math.round(payment.amount)
    if (pesos <= 0) continue
    totals.set(intakeId, (totals.get(intakeId) ?? 0) + pesos)
  }
  return totals
}

/**
 * Lo pagado de la mercadería de la visita.
 * `paid` del libro suma la deuda anterior; acá se resta para que
 * pagado de la visita + quedó debiendo = mercadería recibida.
 */
export function visitMerchandisePaid(paid: number, oldDebtSettled: number): number {
  const total = Number.isFinite(paid) ? Math.round(paid) : 0
  const oldDebt = Number.isFinite(oldDebtSettled) ? Math.max(0, Math.round(oldDebtSettled)) : 0
  return Math.max(0, total - oldDebt)
}
