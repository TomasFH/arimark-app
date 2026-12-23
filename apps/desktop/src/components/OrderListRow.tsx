import type { StoreHoursSource } from '@carniceria/shared'
import { estimatedBudgetTotal } from '../lib/orderCreateDraft'
import { formatARS } from '../lib/datetime'
import {
  allProductsText,
  extraProductCount,
  firstProductText,
  pickupWhen,
  shortDateLabel,
} from '../lib/orderDayGroups'
import type { OrderRow, OrderStatus } from '../types/hw-api'

/** Rejilla compartida por el encabezado y los renglones de la lista. */
export const ORDER_ROW_GRID = 'grid grid-cols-[calc(6.5rem*var(--letter))_minmax(calc(8.75rem*var(--letter)),1fr)_minmax(calc(13.75rem*var(--letter)),1.4fr)_calc(6.5rem*var(--letter))] items-center gap-3'

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  ready: 'Listo',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
}

const STATUS_CHIP: Record<OrderStatus, string> = {
  pending: 'border border-line bg-app text-muted',
  ready: 'bg-success-soft text-success-ink',
  delivered: 'bg-success-soft text-success-ink',
  cancelled: 'border border-line bg-app text-muted',
}

interface Props {
  order: OrderRow
  selected: boolean
  /** Vencido: en la primera columna va la fecha en lugar del turno. */
  late: boolean
  isNew: boolean
  /** Etiquetas «Listo / Pendiente» (apagadas por ahora, ver ORDER_READY_STATE_ENABLED). */
  showReadyState: boolean
  hours: StoreHoursSource | null
  onSelect: () => void
}

export default function OrderListRow({ order, selected, late, isNew, showReadyState, hours, onSelect }: Props) {
  const when = pickupWhen(order, hours)
  const total = estimatedBudgetTotal(order.budgetItems ?? [])
  const more = extraProductCount(order)
  const first = firstProductText(order)
  const closed = order.status === 'delivered' || order.status === 'cancelled'

  return (
    <div
      id={`order-row-${order.id}`}
      data-order-row={order.id}
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={`${ORDER_ROW_GRID} min-h-12 cursor-pointer border-l-[3px] border-t border-t-line py-1.5 pl-2.5 pr-2 first:border-t-0 ${
        selected ? 'border-l-accent bg-accent-soft' : 'border-l-transparent hover:bg-hover'
      } ${order.status === 'cancelled' ? 'opacity-60' : ''} ${isNew ? 'ring-2 ring-inset ring-accent' : ''}`}
    >
      <div className="text-sm tabular-nums text-ink">
        {when.main}
        <small className="block text-2xs leading-tight text-muted">
          {late || closed ? shortDateLabel(order.pickupDate) : when.sub}
        </small>
      </div>
      <div className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
        {order.priority && <PriorityBolt />}
        <span className="min-w-0 flex-1 truncate" title={order.customerName}>{order.customerName}</span>
        {showReadyState && (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[order.status]}`}>
            {STATUS_LABELS[order.status]}
          </span>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted" title={allProductsText(order)}>
        <span className="min-w-0 break-words">{first}</span>
        {more > 0 && (
          <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line bg-app px-[7px] text-xs font-medium text-muted">
            +{more} más
          </span>
        )}
      </div>
      <div className="text-right font-semibold tabular-nums text-ink">{total > 0 ? formatARS(total) : ''}</div>
    </div>
  )
}

export function PriorityBolt() {
  return (
    <span className="inline-flex shrink-0 text-warning" title="Prioritario">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" role="img" aria-label="Prioritario">
        <path d="M9.2 1 3 9.2h4.3L6.4 15 13 6.6H8.6L9.2 1z" />
      </svg>
    </span>
  )
}
