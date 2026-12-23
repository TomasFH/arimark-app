/**
 * Buscador de ventas por monto (parte 1 de `docs/CONTROL_DE_TALONES.md`).
 * Va arriba de la lista de ventas de un turno: «Consultar turno» → Ventas y
 * el detalle del turno en el Historial.
 */
import { useMemo, useState } from 'react'
import { saleTicketAmount, saleTicketViews, searchSalesByAmount, type SaleAmountHit, type TicketSale } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS } from '../lib/datetime'

export function useSaleAmountSearch<S extends TicketSale>(sales: readonly S[]) {
  const [text, setText] = useState('')
  const amount = parseNumericInput(text)
  const hits = useMemo(
    // Como la lista de siempre: la última venta arriba. «Exacta» o la diferencia se leen en cada una.
    () => (amount != null && amount > 0
      ? [...searchSalesByAmount(sales, amount)].sort((x, y) => y.sale.createdAt.localeCompare(x.sale.createdAt))
      : []),
    [sales, amount],
  )
  const active = amount != null && amount > 0
  const hitBySale = useMemo(() => new Map(hits.map(hit => [hit.sale.id, hit])), [hits])
  return { text, setText, active, hits, hitBySale }
}

export function SaleAmountSearchField({ value, onChange, active, hits }: {
  value: string
  onChange: (next: string) => void
  active: boolean
  hits: readonly SaleAmountHit<TicketSale>[]
}) {
  const exact = hits.filter(hit => hit.diff === 0).length
  const near = hits.length - exact
  return (
    <div className="flex min-w-0 items-center gap-3">
      <label className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-xs text-muted">Buscar por monto</span>
        <span className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
          <NumericInput
            value={value}
            onChange={onChange}
            placeholder="Monto del ticket"
            aria-label="Buscar ventas por monto del ticket"
            className="h-8 w-40 rounded-lg border border-line bg-input pl-6 pr-2 text-sm tabular-nums text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
          />
        </span>
      </label>
      {active && (
        <>
          <span className="min-w-0 truncate text-xs text-muted">
            {hits.length === 0
              ? 'No hay ventas de ese monto, ni con $10 de diferencia.'
              : [
                exact > 0 ? `${exact} exacta${exact === 1 ? '' : 's'}` : null,
                near > 0 ? `${near} parecida${near === 1 ? '' : 's'} (hasta $10)` : null,
              ].filter(Boolean).join(' · ')}
          </span>
          <button
            type="button"
            onClick={() => onChange('')}
            className="shrink-0 text-xs text-muted transition-colors hover:text-ink"
          >
            Ver todas
          </button>
        </>
      )}
    </div>
  )
}

/**
 * «Ticket $50.343 · cobrado $45.309 (10 % efectivo)», y si coincide exacto o
 * por cuánto. Si la venta vino en varios tickets, dice cuál coincidió.
 */
export function SaleAmountHitLine({ hit }: { hit: SaleAmountHit<TicketSale & { discountPercent?: number }> }) {
  const { sale } = hit
  const views = saleTicketViews(sale)
  const ticketAmount = saleTicketAmount(sale)
  const percent = sale.discountPercent ?? 0
  const charged = Math.round(sale.total) !== ticketAmount
    ? ` · cobrado ${formatARS(sale.total)}${percent > 0 ? ` (${percent} % efectivo)` : ''}`
    : ''
  const several = views.filter(view => view.code != null).length > 1
  return (
    <p className="min-w-0 truncate text-xs text-muted">
      <span className={hit.diff === 0 ? 'font-medium text-success-ink' : 'font-medium text-ink'}>
        {hit.diff === 0 ? 'Exacta' : `${formatARS(hit.diff)} de diferencia`}
      </span>
      {' · '}Ticket {formatARS(ticketAmount)}{charged}
      {several && (
        <>
          {' · '}vino en {views.length} tickets: {views.map(view => formatARS(view.amount)).join(' y ')}
          {hit.ticket?.ticketNo != null && ` (coincide el ${hit.ticket.ticketNo})`}
        </>
      )}
      {hit.byCharged && ' · coincide con lo cobrado, no con el ticket'}
    </p>
  )
}
