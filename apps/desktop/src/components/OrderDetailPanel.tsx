import {
  isPickupDueSoon,
  isPickupOutsideHoursOnDate,
  formatOrderQty,
  formatOrderQtyHint,
  type StoreHoursSource,
} from '@carniceria/shared'
import { ActionMenu, Button } from './ui'
import { PriorityBolt } from './OrderListRow'
import { formatARS, todayLocalYmd, toLocalDateTime } from '../lib/datetime'
import { DEPOSIT_METHOD_LABELS, estimatedBudgetTotal, paymentsForOrder } from '../lib/orderCreateDraft'
import { isOrderOverdue, pickupTurnLabel, shortDateLabel, splitItemsText } from '../lib/orderDayGroups'
import type { OrderSortContext } from '../lib/orderListSort'
import type { BudgetCartLine, DepositMethod, OrderRow, OrderStatus } from '../types/hw-api'

const PAY_CHIP: Record<DepositMethod, string> = {
  cash: 'bg-pay-cash-soft text-pay-cash',
  debit: 'bg-pay-debit-soft text-pay-debit',
  wallet: 'bg-pay-wallet-soft text-pay-wallet',
  credit: 'bg-pay-credit-soft text-pay-credit',
}

interface Props {
  order: OrderRow | null
  isAdmin: boolean
  /** Botón «Listo» y «Listo por» (apagados por ahora, ver ORDER_READY_STATE_ENABLED). */
  showReadyState: boolean
  hours: StoreHoursSource | null
  sortCtx: OrderSortContext
  onRequestStatusChange: (order: OrderRow, status: OrderStatus) => void
  onCharge: (order: OrderRow) => void
  onEdit?: () => void
  onCancel?: () => void
  onHardDelete?: () => void
}

function lineSubtotal(line: BudgetCartLine): number | null {
  return line.estimatedQty > 0 ? Math.round(line.unitPrice * line.estimatedQty) : null
}

function SectionTitle({ children }: { children: string }) {
  return <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">{children}</h4>
}

export default function OrderDetailPanel({
  order, isAdmin, showReadyState, hours, sortCtx,
  onRequestStatusChange, onCharge, onEdit, onCancel, onHardDelete,
}: Props) {
  if (!order) {
    return (
      <aside className="flex min-h-0 items-center justify-center border-l border-line bg-panel text-sm text-muted" aria-label="Detalle del pedido">
        Elegí un pedido
      </aside>
    )
  }

  const todayYmd = sortCtx.todayYmd || todayLocalYmd()
  const late = isOrderOverdue(order, todayYmd)
  const turn = pickupTurnLabel(order, hours)
  const whenParts = [
    shortDateLabel(order.pickupDate),
    order.pickupTime,
    turn ? turn.toLowerCase() : null,
  ].filter(Boolean).join(' · ')
  const dueSoon = (order.status === 'pending' || order.status === 'ready') && isPickupDueSoon({
    pickupDate: order.pickupDate,
    pickupTime: order.pickupTime,
    todayYmd,
    nowMinutes: sortCtx.nowMinutes,
  })
  const outsideHours = (order.status === 'pending' || order.status === 'ready') && isPickupOutsideHoursOnDate(order, hours)

  const lines = order.budgetItems && order.budgetItems.length > 0 ? order.budgetItems : null
  const total = estimatedBudgetTotal(order.budgetItems ?? [])
  const payments = paymentsForOrder(order)
  const canCharge = order.status === 'pending' || order.status === 'ready'

  return (
    <aside id={`order-${order.id}`} className="flex min-h-0 flex-col border-l border-line bg-panel" aria-label="Detalle del pedido">
      <div className="border-b border-line px-5 pb-3.5 pt-[18px]">
        <div className="flex min-w-0 items-center gap-2">
          {order.priority && <PriorityBolt />}
          <h3 className="min-w-0 flex-1 break-words text-lg font-[650] leading-tight text-ink" title={order.customerName}>
            {order.customerName}
          </h3>
        </div>
        <p className={`mt-1 text-[13px] ${late ? 'text-danger-ink' : 'text-muted'}`}>
          {late ? `Vencido · ${whenParts}` : whenParts.charAt(0).toUpperCase() + whenParts.slice(1)}
        </p>
        {(dueSoon || outsideHours) && (
          <p className="mt-1 text-xs text-warning">
            {outsideHours ? 'Fuera de horario del local' : 'Retiro próximo'}
          </p>
        )}
        {showReadyState && (
          <p className="mt-1 text-xs text-muted">
            {order.status === 'ready' ? 'Listo' : order.status === 'pending' ? 'Pendiente' : order.status === 'delivered' ? 'Entregado' : 'Cancelado'}
          </p>
        )}
      </div>

      <div className="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-3.5">
        <section>
          <SectionTitle>Productos</SectionTitle>
          {lines ? (
            <ul className="grid gap-1.5 text-sm tabular-nums text-ink">
              {lines.map((line, i) => {
                const hint = formatOrderQtyHint(line)
                const qty = hint ? `${formatOrderQty(line)} ${hint}` : formatOrderQty(line)
                const sub = lineSubtotal(line)
                return (
                  <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5">
                    <span className="min-w-0 break-words">{line.name} · {qty}</span>
                    <span>{sub != null ? formatARS(sub) : ''}</span>
                    <small className="col-span-full text-xs text-muted">
                      {formatARS(line.unitPrice)}/{line.unit === 'kg' ? 'kg' : 'u'}
                    </small>
                  </li>
                )
              })}
            </ul>
          ) : (
            <ul className="grid gap-1 text-sm text-ink">
              {splitItemsText(order.items).map((text, i) => <li key={i} className="break-words">{text}</li>)}
            </ul>
          )}
        </section>

        {(total > 0 || order.depositAmount > 0) && (
          <section>
            <SectionTitle>Plata</SectionTitle>
            <div className="grid gap-1 text-sm tabular-nums text-ink">
              {total > 0 && (
                <div className="flex justify-between"><span className="text-muted">Total estimado</span><span>{formatARS(total)}</span></div>
              )}
              <div className="flex justify-between">
                <span className="text-muted">Seña</span>
                {order.depositAmount > 0
                  ? <span>− {formatARS(order.depositAmount)}</span>
                  : <span className="text-subtle">no dejó</span>}
              </div>
              {payments.length > 0 && (
                <div className="flex flex-wrap justify-end gap-1">
                  {payments.map(p => (
                    <span key={p.method} className={`inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-md px-[7px] text-xs font-medium ${PAY_CHIP[p.method]}`}>
                      {DEPOSIT_METHOD_LABELS[p.method]} {formatARS(p.amount)}
                    </span>
                  ))}
                </div>
              )}
              {total > 0 && (
                <div className="mt-0.5 flex justify-between border-t border-line pt-1.5 text-[17px] font-[650]">
                  <span>Resta cobrar</span><span>{formatARS(Math.max(0, total - order.depositAmount))}</span>
                </div>
              )}
            </div>
          </section>
        )}

        {(order.phone || order.notes) && (
          <section className="grid gap-1 text-sm">
            {order.phone && <p className="text-muted">Tel <span className="text-ink">{order.phone}</span></p>}
            {order.notes && <p className="break-words text-muted">Notas <span className="text-ink">{order.notes}</span></p>}
          </section>
        )}

        <div className="grid gap-0.5 text-xs text-subtle">
          {order.createdBy && (
            <span>Registró {order.createdBy}{order.createdAt ? ` · ${toLocalDateTime(order.createdAt)}` : ''}</span>
          )}
          {showReadyState && order.readyByName && order.readyAt && (
            <span className="text-success-ink">Listo por <span className="font-medium">{order.readyByName}</span> · {toLocalDateTime(order.readyAt)}</span>
          )}
          {order.status === 'delivered' && (order.updatedBy || order.updatedAt) && (
            <span className="text-success-ink">
              Cobrado por <span className="font-medium">{order.updatedBy ?? '—'}</span>
              {order.updatedAt ? ` · ${toLocalDateTime(order.updatedAt)}` : ''}
            </span>
          )}
          {order.status !== 'delivered' && order.updatedBy && <span>Última modificación: {order.updatedBy}</span>}
        </div>
      </div>

      {canCharge && (
        <div className="flex gap-2 border-t border-line px-5 py-3.5">
          {showReadyState && order.status === 'pending' && (
            <Button size="md" variant="secondary" onClick={() => onRequestStatusChange(order, 'ready')}>Listo</Button>
          )}
          <Button size="md" className="flex-1" onClick={() => onCharge(order)}>
            Cobrar <span aria-hidden className="text-[13px] font-medium opacity-75">↵</span>
          </Button>
          <ActionMenu
            items={[
              ...(showReadyState && order.status === 'ready'
                ? [{ id: 'undo', label: 'Deshacer', onSelect: () => onRequestStatusChange(order, 'pending') }]
                : []),
              ...(onEdit ? [{ id: 'edit', label: 'Editar', onSelect: onEdit }] : []),
              ...(onCancel ? [{ id: 'cancel', label: 'Cancelar pedido', danger: true, onSelect: onCancel }] : []),
            ]}
          />
        </div>
      )}
      {order.status === 'cancelled' && isAdmin && onHardDelete && (
        <div className="border-t border-line px-5 py-3.5">
          <Button size="sm" variant="danger" onClick={onHardDelete} title="Eliminar permanentemente">
            Eliminar permanentemente
          </Button>
        </div>
      )}
    </aside>
  )
}
