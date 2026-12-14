/**
 * Precio fuera de la lista en una venta ya guardada: etiqueta de la venta,
 * detalle por producto y la nota de la cajera. En ámbar: es un aviso, no un error.
 * Lo usan Ventas de «Consultar turno» y el Historial.
 */
import { chargedUnitPrice, type SalePriceFlag, type SalePriceOrigin } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'

interface PricedItem {
  unit: 'kg' | 'unit'
  quantity: number
  unitPrice: number
  subtotal: number
  listPrice?: number | null
  priceFlag?: SalePriceFlag | null
  priceOrigin?: SalePriceOrigin | null
}

const ORIGIN_LABEL: Record<SalePriceOrigin, string> = {
  typed: 'escrito a mano',
  order: 'precio del pedido',
  ticket: 'ticket de balanza',
}

const TAG_CLASS = 'rounded border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-warning-soft text-warning px-1.5 py-0.5 text-[10px] font-medium'

export function saleHasPriceFlag(sale: { items: readonly { priceFlag?: SalePriceFlag | null }[] }): boolean {
  return sale.items.some(item => item.priceFlag != null)
}

export function SalePriceChangedTag({ className = '' }: { className?: string }) {
  return (
    <span className={`${TAG_CLASS} ${className}`} title="Algún producto se cobró con un precio distinto al de la lista">
      Precio cambiado
    </span>
  )
}

/** «Lista $10.000/kg → cobrado $9.000/kg · escrito a mano». Nada si se cobró a lista. */
export function ItemPriceNote({ item }: { item: PricedItem }) {
  if (!item.priceFlag) return null
  const per = item.unit === 'kg' ? 'kg' : 'u.'
  const origin = item.priceOrigin ? ` · ${ORIGIN_LABEL[item.priceOrigin]}` : ''
  const charged = chargedUnitPrice(item.quantity, item.subtotal, item.unitPrice)
  const text = item.priceFlag === 'no_list' || item.listPrice == null
    ? `Sin precio de lista · cobrado ${formatARS(charged)}/${per}${origin}`
    : `Lista ${formatARS(item.listPrice)}/${per} → cobrado ${formatARS(charged)}/${per}${origin}`
  return <p className="text-[11px] text-warning">{text}</p>
}

export function SaleNotesLine({ notes }: { notes?: string | null }) {
  const text = notes?.trim()
  if (!text) return null
  return <p className="break-words text-xs text-muted">Nota de la cajera: <span className="text-ink">{text}</span></p>
}

/** Renglón del recargo debajo de los productos: productos + recargo = total. */
export function SaleSurchargeLine({ amount, percent }: { amount?: number; percent?: number }) {
  if (!amount || amount <= 0) return null
  return (
    <div className="flex justify-between text-xs text-muted">
      <span className="min-w-0 flex-1 truncate">Recargo{percent ? ` ${percent}%` : ''}</span>
      <span className="ml-2 shrink-0 tabular-nums text-ink">+{formatARS(amount)}</span>
    </div>
  )
}
