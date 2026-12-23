/**
 * Un bloque del carrito: un ticket con sus productos, lo que todavía no tiene
 * total escaneado, o las bolsas del botón. Sin totales escaneados, el carrito
 * se ve como siempre (sin títulos).
 */
import type { ReactNode } from 'react'
import type { CartSection } from '../lib/cartTickets'
import { formatARS } from '../lib/datetime'

interface Props<T> {
  section: CartSection<T>
  /** Hay al menos un total escaneado: se muestran los títulos. */
  grouped: boolean
  onRemoveTotal: (totalId: string) => void
  renderLine: (line: T) => ReactNode
}

function productCount(n: number): string {
  return `${n} producto${n === 1 ? '' : 's'}`
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted">{children}</p>
}

export default function CartSectionBlock<T>({ section, grouped, onRemoveTotal, renderLine }: Props<T>) {
  if (section.kind === 'loose') {
    return (
      <div>
        {grouped && <SectionTitle>Sin total escaneado</SectionTitle>}
        {section.lines.map(renderLine)}
      </div>
    )
  }
  if (section.kind === 'bags') {
    return (
      <div>
        <SectionTitle>Bolsas del botón · no van en ningún ticket</SectionTitle>
        {section.lines.map(renderLine)}
      </div>
    )
  }

  const { ticket, total } = section
  const ok = ticket.status !== 'mismatch'
  const brand = total.brand === 'kretz' ? 'Kretz' : 'Systel'
  return (
    <div className="mb-1 rounded-xl border border-line">
      <div
        className={
          ok
            ? 'flex min-w-0 items-start gap-2 rounded-t-xl px-3 py-2'
            : 'flex min-w-0 items-start gap-2 rounded-t-xl bg-warning-soft px-3 py-2'
        }
        data-ticket-status={ticket.status}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            Ticket {ticket.ticketNo} · {ok ? `${productCount(section.lines.length)} · ` : ''}{formatARS(total.amount)}
            <span className="ml-1.5 text-xs font-normal text-muted">{brand}</span>
          </p>
          {ticket.status === 'exact' && (
            <p className="text-xs text-success-ink">La suma de los productos coincide con el ticket.</p>
          )}
          {ticket.status === 'rounding' && (
            <p className="text-xs text-success-ink">
              Coincide. El ticket dice {formatARS(total.amount - ticket.linesSum)} más por el redondeo de la balanza.
            </p>
          )}
          {ticket.status === 'mismatch' && (
            <p className="text-xs text-ink">
              Lo escaneado antes suma {formatARS(ticket.linesSum)} y el ticket dice {formatARS(total.amount)}: falta escanear algo. Esos productos quedan abajo, sin total.
            </p>
          )}
          {ticket.splitByApp && (
            <p className="text-xs text-muted">
              Había más de una manera de separar los productos: la app eligió una.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onRemoveTotal(total.id)}
          className="shrink-0 rounded-lg px-1.5 py-1 text-xs text-muted transition-colors hover:bg-hover hover:text-danger"
          title="Quitar este total. Los productos quedan en la venta."
        >
          Quitar total
        </button>
      </div>
      {section.lines.map(renderLine)}
    </div>
  )
}
