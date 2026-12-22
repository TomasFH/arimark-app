import type { Weekday } from './storeHours'

export interface CashDiscountRule {
  /** Mínimo de la mercadería pagada en efectivo, antes del descuento (pesos enteros). */
  minAmount: number
  /** 0 = apagado; 1–100 = porcentaje entero. */
  percent: number
}

/** Turno de caja. En SQLite/POS el de la tarde es `evening`. */
export type CashDiscountShiftKind = 'morning' | 'afternoon' | 'evening'

/**
 * Días que comparten min + % por turno.
 * Un día sin bloque usa la regla general del local.
 * Un día en un bloque con 0 % apaga el descuento en ese turno.
 */
export interface CashDiscountBlock {
  days: Weekday[]
  morning: CashDiscountRule
  afternoon: CashDiscountRule
}

export interface CashDiscountQuote {
  eligible: boolean
  discountAmount: number
  discountPercent: number
  /** itemTotal − discount si aplica; si no, itemTotal. */
  discountedTotal: number
  /** Mercadería sobre la que se calculó el %. 0 si no hay descuento. */
  discountBase: number
  /**
   * Lo que hay que cobrar ahora.
   * Con descuento: discountedTotal − seña.
   * Sin descuento: itemTotal − seña (comportamiento legado).
   */
  amountDue: number
}

export function normalizeCashDiscountRule(
  minAmount: unknown,
  percent: unknown,
): CashDiscountRule {
  const min = typeof minAmount === 'number' && Number.isFinite(minAmount)
    ? Math.max(0, Math.round(minAmount))
    : 0
  const pct = typeof percent === 'number' && Number.isFinite(percent)
    ? Math.min(100, Math.max(0, Math.round(percent)))
    : 0
  return { minAmount: min, percent: pct }
}

export function roundCashDiscount(itemTotal: number, percent: number): number {
  if (percent <= 0 || itemTotal <= 0) return 0
  return Math.round((itemTotal * percent) / 100)
}

/**
 * Mercadería (precio de lista) que cubre un pago en efectivo ya descontado.
 * $36.000 al 10% cubren $40.000. No pasa del total de la compra.
 */
export function goodsCoveredByCash(cashTendered: number, percent: number, itemTotal: number): number {
  const cash = Math.max(0, Math.round(cashTendered))
  const total = Math.max(0, Math.round(itemTotal))
  if (cash <= 0 || percent <= 0 || percent >= 100 || total <= 0) return 0
  // Si alcanza para la compra entera ya descontada, cubre todo: sin esto el redondeo deja $1 suelto.
  if (cash >= total - roundCashDiscount(total, percent)) return total
  const goods = Math.round(cash / (1 - percent / 100))
  return Math.min(total, goods)
}

export function remainderIncludesCash(
  payments: Array<{ paymentMethod: string; amount: number }>,
): boolean {
  return payments.some(p => p.paymentMethod === 'cash' && p.amount > 0)
}

/** Mercadería que no quedó cubierta por una seña digital. */
function goodsPayableInCash(input: {
  itemTotal: number
  depositAmount: number
  depositDigitalAmount: number
}): number {
  const digital = Math.min(Math.max(0, input.depositAmount), Math.max(0, input.depositDigitalAmount))
  return Math.max(0, Math.round(input.itemTotal) - Math.round(digital))
}

/**
 * ¿Puede llegar al mínimo lo que se paga en efectivo? La seña digital ya cubrió
 * su parte sin descuento: cuenta el resto de la compra. No mira el mix del saldo
 * (eso va en `remainderIncludesCash`).
 */
export function cashDiscountPreconditions(input: {
  rule: CashDiscountRule
  itemTotal: number
  isDebt: boolean
  depositAmount: number
  depositDigitalAmount: number
}): boolean {
  if (input.isDebt) return false
  if (input.rule.percent <= 0) return false
  const payableInCash = goodsPayableInCash(input)
  return payableInCash > 0 && payableInCash >= input.rule.minAmount
}

export function quoteCashDiscount(input: {
  rule: CashDiscountRule
  itemTotal: number
  isDebt?: boolean
  depositAmount?: number
  depositDigitalAmount?: number
  remainderIncludesCash: boolean
  /**
   * Pesos que paga ahora en efectivo, cuando el resto va por un medio digital.
   * El % sale solo de la mercadería que ese efectivo cubre, y solo si esa
   * mercadería llega al mínimo. La seña en efectivo se suma: también es
   * efectivo, aunque el resto se pague todo digital (cashAmount 0).
   * Sin este dato, el saldo va todo en efectivo: descuenta el ticket entero
   * menos la seña digital.
   */
  cashAmount?: number
  /**
   * Descuento de esta venta fuera de la regla del local.
   * Va sobre toda la compra: ignora mínimo, efectivo y seña digital. El fiado sigue sin descuento.
   */
  force?: boolean
}): CashDiscountQuote {
  const itemTotal = Math.round(input.itemTotal)
  const deposit = Math.max(0, Math.round(input.depositAmount ?? 0))
  const isDebt = input.isDebt === true
  const depositDigital = Math.min(deposit, Math.max(0, Math.round(input.depositDigitalAmount ?? 0)))
  const pre = cashDiscountPreconditions({
    rule: input.rule,
    itemTotal,
    isDebt,
    depositAmount: deposit,
    depositDigitalAmount: depositDigital,
  })
  const payableInCash = goodsPayableInCash({ itemTotal, depositAmount: deposit, depositDigitalAmount: depositDigital })
  const forced = input.force === true && !isDebt && input.rule.percent > 0
  const cashTendered = input.cashAmount
  let discountBase = forced ? itemTotal : payableInCash
  let eligible = forced || (pre && input.remainderIncludesCash)
  if (!forced && typeof cashTendered === 'number') {
    const goods = goodsCoveredByCash(
      Math.max(0, cashTendered) + deposit - depositDigital,
      input.rule.percent,
      payableInCash,
    )
    eligible = pre && goods >= input.rule.minAmount
    discountBase = eligible ? goods : 0
  }
  // La seña ya se cobró: el descuento baja lo que falta, nunca por debajo de $0.
  const discountAmount = eligible
    ? Math.min(roundCashDiscount(discountBase, input.rule.percent), Math.max(0, itemTotal - deposit))
    : 0
  const discountedTotal = eligible ? Math.max(0, itemTotal - discountAmount) : itemTotal
  const amountDue = Math.max(0, (eligible ? discountedTotal : itemTotal) - deposit)
  return {
    eligible,
    discountAmount,
    discountPercent: eligible ? input.rule.percent : 0,
    discountedTotal,
    discountBase: eligible ? discountBase : 0,
    amountDue,
  }
}

/**
 * El menor efectivo con el que el descuento sale solo en un cobro dividido,
 * además de la seña. 0 si alcanza con la seña en efectivo.
 * Busca con `quoteCashDiscount`, así nunca dice algo distinto de lo que se cobra.
 * null si no hay descuento o mínimo, o si no se puede alcanzar: la venta no llega,
 * o no llega sin la parte que cubrió una seña digital.
 */
export function minCashForDiscount(input: {
  rule: CashDiscountRule
  itemTotal: number
  depositAmount?: number
  depositDigitalAmount?: number
}): { cash: number; quote: CashDiscountQuote } | null {
  if (input.rule.minAmount <= 0) return null
  const quoteWith = (cash: number) =>
    quoteCashDiscount({ ...input, remainderIncludesCash: true, cashAmount: cash })
  let low = 0
  let high = Math.round(input.itemTotal)
  if (high < low || !quoteWith(high).eligible) return null
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (quoteWith(middle).eligible) high = middle
    else low = middle + 1
  }
  const quote = quoteWith(low)
  return low <= quote.amountDue ? { cash: low, quote } : null
}

/** Marca corta del historial. Solo si el tilde de excepción estuvo activo. */
export function exceptionalDiscountLabel(percent: number): string {
  const pct = typeof percent === 'number' && Number.isFinite(percent)
    ? Math.min(100, Math.max(0, Math.round(percent)))
    : 0
  return `descuento aparte ${pct}%`
}

/**
 * `sale.total` persistido: lo que valió la venta. Con descuento, ítems ya
 * descontados; si no, ítems. La seña de un pedido va adentro (desde 2026-12-04):
 * es la clienta pagando por adelantado esta misma venta. Lo que se cobra ahora
 * es `quote.amountDue`, que sí resta la seña.
 */
export function saleTotalFromQuote(quote: CashDiscountQuote, itemTotal: number): number {
  if (quote.eligible) return quote.discountedTotal
  return Math.max(0, Math.round(itemTotal))
}

function uniqueSortedDays(days: Weekday[]): Weekday[] {
  return [...new Set(days)]
    .filter((d): d is Weekday => d === 0 || d === 1 || d === 2 || d === 3 || d === 4 || d === 5 || d === 6)
    .sort((a, b) => a - b)
}

function parseRuleFields(raw: unknown): CashDiscountRule {
  if (!raw || typeof raw !== 'object') return { minAmount: 0, percent: 0 }
  const rec = raw as Record<string, unknown>
  return normalizeCashDiscountRule(rec.minAmount, rec.percent)
}

export function emptyDiscountBlock(days: Weekday[] = []): CashDiscountBlock {
  return {
    days: uniqueSortedDays(days),
    morning: { minAmount: 0, percent: 0 },
    afternoon: { minAmount: 0, percent: 0 },
  }
}

export function parseCashDiscountSchedule(raw: unknown): CashDiscountBlock[] {
  let value: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try {
      value = JSON.parse(trimmed) as unknown
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  const out: CashDiscountBlock[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const daysRaw = Array.isArray(rec.days) ? rec.days : []
    const days = uniqueSortedDays(
      daysRaw.filter((d): d is Weekday =>
        d === 0 || d === 1 || d === 2 || d === 3 || d === 4 || d === 5 || d === 6,
      ),
    )
    out.push({
      days,
      morning: parseRuleFields(rec.morning),
      afternoon: parseRuleFields(rec.afternoon),
    })
  }
  return out
}

export function serializeCashDiscountSchedule(schedule: CashDiscountBlock[]): string | null {
  const cleaned = schedule
    .map(block => ({
      days: uniqueSortedDays(block.days),
      morning: normalizeCashDiscountRule(block.morning.minAmount, block.morning.percent),
      afternoon: normalizeCashDiscountRule(block.afternoon.minAmount, block.afternoon.percent),
    }))
    .filter(block => block.days.length > 0)
  if (cleaned.length === 0) return null
  return JSON.stringify(cleaned)
}

export function resolveCashDiscountRule(input: {
  fallback: CashDiscountRule
  schedule: CashDiscountBlock[]
  weekday: Weekday
  shiftType: CashDiscountShiftKind
}): CashDiscountRule {
  const fallback = normalizeCashDiscountRule(input.fallback.minAmount, input.fallback.percent)
  const block = input.schedule.find(b => b.days.includes(input.weekday))
  if (!block) return fallback
  const slot = input.shiftType === 'morning' ? block.morning : block.afternoon
  return normalizeCashDiscountRule(slot.minAmount, slot.percent)
}

export function toggleDayInDiscountSchedule(
  schedule: CashDiscountBlock[],
  blockIndex: number,
  day: Weekday,
): CashDiscountBlock[] {
  if (!schedule[blockIndex]) return schedule
  return schedule.map((block, i) => {
    const without = block.days.filter(d => d !== day)
    if (i !== blockIndex) return { ...block, days: without }
    const already = block.days.includes(day)
    return {
      ...block,
      days: already ? without : uniqueSortedDays([...without, day]),
    }
  })
}

export function addDiscountBlock(schedule: CashDiscountBlock[]): CashDiscountBlock[] {
  return [...schedule, emptyDiscountBlock()]
}

export function removeDiscountBlock(
  schedule: CashDiscountBlock[],
  blockIndex: number,
): CashDiscountBlock[] {
  return schedule.filter((_, i) => i !== blockIndex)
}

export function updateDiscountBlockSlot(
  schedule: CashDiscountBlock[],
  blockIndex: number,
  slot: 'morning' | 'afternoon',
  patch: Partial<CashDiscountRule>,
): CashDiscountBlock[] {
  return schedule.map((block, i) => {
    if (i !== blockIndex) return block
    const current = slot === 'morning' ? block.morning : block.afternoon
    const next = normalizeCashDiscountRule(
      patch.minAmount ?? current.minAmount,
      patch.percent ?? current.percent,
    )
    return slot === 'morning'
      ? { ...block, morning: next }
      : { ...block, afternoon: next }
  })
}

/**
 * Descuento de los vales en mercadería de los empleados, carniceros y cajeras (regla del local).
 * Se llama «butcher» por historia: al principio era solo para carniceros.
 * Si el total del vale llega a `minAmount` va `percentAbove`; si no, `percentBelow`.
 * Todo en 0 = sin descuento. No hay valores fijos: los cargan las cajeras o los jefes.
 */
export interface ButcherValeDiscountRule {
  minAmount: number
  percentAbove: number
  percentBelow: number
}

export interface ButcherValeDiscountQuote {
  /** % aplicado (0 = sin descuento). */
  percent: number
  /** Pesos descontados. */
  discountAmount: number
  /** Lo que se descuenta del sueldo: total de la mercadería menos el descuento. */
  total: number
}

function clampPercent(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, Math.round(value)))
    : 0
}

export function normalizeButcherValeDiscountRule(
  minAmount: unknown,
  percentAbove: unknown,
  percentBelow: unknown,
): ButcherValeDiscountRule {
  const min = typeof minAmount === 'number' && Number.isFinite(minAmount)
    ? Math.max(0, Math.round(minAmount))
    : 0
  return { minAmount: min, percentAbove: clampPercent(percentAbove), percentBelow: clampPercent(percentBelow) }
}

export function quoteButcherValeDiscount(rule: ButcherValeDiscountRule, itemTotal: number): ButcherValeDiscountQuote {
  const total = Math.max(0, Math.round(itemTotal))
  const normalized = normalizeButcherValeDiscountRule(rule.minAmount, rule.percentAbove, rule.percentBelow)
  const percent = total >= normalized.minAmount ? normalized.percentAbove : normalized.percentBelow
  const discountAmount = roundCashDiscount(total, percent)
  return { percent: discountAmount > 0 ? percent : 0, discountAmount, total: total - discountAmount }
}
