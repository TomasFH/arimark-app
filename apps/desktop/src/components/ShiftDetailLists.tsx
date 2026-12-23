/**
 * Listas del detalle de un turno, compartidas entre «Consultar turno» (turno
 * abierto) y el Historial (turno cerrado): fiados, señas, vales y entregas
 * parciales. Solo muestran, salvo los fiados en «Consultar turno»: ahí
 * cada fiado y cada cobro se puede anular (`actions`).
 */
import { useState, type ReactNode } from 'react'
import { Button, CollapseReveal } from './ui'
import { newestFirst } from '../lib/newestFirst'
import { activeCount, activeTotal, buildDebtBlocks, type DebtBlockRow } from '../lib/shiftDebtBlocks'
import { formatARS, formatKg, toLocalTime } from '../lib/datetime'
import MovementRow, { DetailAmount, DetailRow, MovementBadge, MovementFooter, MovementHeader, VoidedNote } from './MovementRow'
import type {
  DebtPaymentMethod,
  HistoryDebtRow,
  HistoryOrderRow,
  HistoryValeRow,
  PartialDeliveryRow,
} from '../types/hw-api'

const METHOD_LABEL: Record<DebtPaymentMethod, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera virtual',
  credit: 'Crédito',
}

const METHOD_CHIP: Record<DebtPaymentMethod, string> = {
  cash: 'bg-pay-cash-soft text-pay-cash',
  debit: 'bg-pay-debit-soft text-pay-debit',
  wallet: 'bg-pay-wallet-soft text-pay-wallet',
  credit: 'bg-pay-credit-soft text-pay-credit',
}

/** Renglón base: nombre y detalle a la izquierda, importe a la derecha. */
function Row({ title, time, detail, aside, amount, struck = false }: {
  title: string
  time: string
  detail?: ReactNode
  aside?: ReactNode
  amount: number
  struck?: boolean
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <div className="min-w-0">
        <p className={`truncate ${struck ? 'text-muted line-through' : 'text-ink'}`} title={title}>{title}</p>
        <div className="flex min-w-0 gap-3 text-xs text-muted">
          <span className="shrink-0 tabular-nums">{time}</span>
          {detail}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {aside}
        <span className={`font-medium tabular-nums ${struck ? 'text-muted line-through' : 'text-ink'}`}>{formatARS(amount)}</span>
      </div>
    </li>
  )
}

function Truncated({ text }: { text: string | null | undefined }) {
  if (!text) return null
  return <span className="truncate" title={text}>{text}</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>
}

/** Bloque con título, cantidad y total. Lo anulado se ve, pero no cuenta ni suma. */
function Block({ title, rows, emptyText, children }: {
  title: string
  rows: readonly DebtBlockRow[]
  emptyText: string
  children: ReactNode
}) {
  return (
    <section aria-label={title}>
      {/* Mayúsculas espaciadas y negrita, en tono neutro con línea gruesa debajo: se distingue de las
          pestañas (texto gris corrido), del título del modal (grande) y de los renglones (texto normal). */}
      <header className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
          {title} <span className="font-normal normal-case tracking-normal text-subtle">· {activeCount(rows)}</span>
        </h3>
        {rows.length > 0 && <span className="text-xs tabular-nums text-muted">Total {formatARS(activeTotal(rows))}</span>}
      </header>
      {rows.length === 0
        ? <p className="py-3 text-xs text-muted">{emptyText}</p>
        : <ul className="divide-y divide-line">{children}</ul>}
    </section>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
    >
      <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function VoidedPill() {
  return <span className="shrink-0 rounded-full bg-hover px-1.5 py-px text-2xs font-medium text-subtle">Anulado</span>
}

function MethodChip({ method }: { method: DebtPaymentMethod | null }) {
  if (!method) return null
  return (
    <span className={`rounded px-1.5 py-0.5 text-2xs font-medium ${METHOD_CHIP[method]}`}>
      {METHOD_LABEL[method]}
    </span>
  )
}

/** «Anulado por Ana · 10:20: lo cargué dos veces». */
function VoidNote({ row }: { row: DebtBlockRow }) {
  if (!row.voided) return null
  const { by, at, reason } = row.voided
  return (
    <p className="mt-0.5 text-xs text-subtle">
      Anulado{by ? ` por ${by}` : ''} · {toLocalTime(at)}{reason ? `: ${reason}` : ''}
    </p>
  )
}

export interface DebtBlockActions {
  onVoidPayment: (row: DebtBlockRow) => void
  onCancelFiado: (row: DebtBlockRow) => void
}

/**
 * Un renglón de fiado. Con una acción (turno abierto) y sin anular, se abre al
 * tocarlo y muestra el botón. Si no, queda fijo; lo anulado va tachado con el
 * motivo abajo.
 */
function DebtRowView({ row, detail, action }: {
  row: DebtBlockRow
  detail?: ReactNode
  action?: { label: string; onClick: () => void } | null
}) {
  const [open, setOpen] = useState(false)
  const voided = Boolean(row.voided)
  const struck = voided ? 'text-muted line-through' : 'text-ink'
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <p className={`truncate ${struck}`} title={row.customerName}>{row.customerName}</p>
        <div className="flex min-w-0 gap-3 text-xs text-muted">
          <span className="shrink-0 tabular-nums">{toLocalTime(row.createdAt)}</span>
          {detail}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {voided && <VoidedPill />}
        <MethodChip method={row.paymentMethod} />
        <span className={`font-medium tabular-nums ${struck}`}>{formatARS(row.amount)}</span>
      </div>
    </>
  )

  if (!action || voided) {
    return (
      <li className="py-2 text-sm">
        <div className="flex items-center justify-between gap-3">{body}</div>
        <VoidNote row={row} />
      </li>
    )
  }

  const detailId = `debt-row-${row.key}`
  return (
    <li className="text-sm">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-controls={detailId}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {body}
        <Chevron open={open} />
      </button>
      <CollapseReveal open={open}>
        <div id={detailId} className="flex justify-end pb-2.5 pt-0.5">
          <Button variant="secondary" size="sm" onClick={action.onClick}>{action.label}</Button>
        </div>
      </CollapseReveal>
    </li>
  )
}

/**
 * Fiados del turno en dos bloques que no se mezclan: los que se crearon y los
 * cobros. Las cancelaciones hechas desde Fiados, si hubo, van en un tercero.
 * Con `actions` (turno abierto) cada renglón se puede anular.
 */
export function DebtBlocks({ debts, sales, actions }: {
  debts: readonly HistoryDebtRow[]
  /** Para saber qué fiados quedaron anulados al anular su venta. */
  sales?: readonly { id: string; status: string }[]
  actions?: DebtBlockActions
}) {
  const { created, payments, others } = buildDebtBlocks(debts, sales)

  return (
    <div className="space-y-8">
      <Block title="Fiados creados" rows={created} emptyText="No se fió nada en este turno.">
        {newestFirst(created).map(row => (
          <DebtRowView
            key={row.key}
            row={row}
            detail={<Truncated text={row.notes} />}
            action={actions && row.saleId ? { label: 'Anular fiado', onClick: () => actions.onCancelFiado(row) } : null}
          />
        ))}
      </Block>
      <Block title="Cobros de fiado" rows={payments} emptyText="No se cobró ningún fiado en este turno.">
        {newestFirst(payments).map(row => (
          <DebtRowView
            key={row.key}
            row={row}
            detail={<Truncated text={row.eventType === 'paid' ? (row.notes ?? 'Saldó la deuda') : row.notes} />}
            action={actions ? { label: 'Anular cobro', onClick: () => actions.onVoidPayment(row) } : null}
          />
        ))}
      </Block>
      {others.length > 0 && (
        <Block title="Cancelados" rows={others} emptyText="">
          {newestFirst(others).map(row => (
            <Row
              key={row.key}
              title={row.customerName}
              time={toLocalTime(row.createdAt)}
              detail={<Truncated text={row.notes} />}
              aside={<span className="rounded bg-hover px-1.5 py-0.5 text-2xs font-medium text-muted">
                {row.eventType === 'cancelled' ? 'Cancelado' : 'Reabierto'}
              </span>}
              amount={row.amount}
            />
          ))}
        </Block>
      )}
    </div>
  )
}

/** Una fila abierta por vez. */
function useOpenRow() {
  const [openId, setOpenId] = useState<string | null>(null)
  return { isOpen: (id: string) => openId === id, toggle: (id: string) => setOpenId(prev => (prev === id ? null : id)) }
}

function depositMethods(dep: HistoryOrderRow): Array<{ method: DebtPaymentMethod; amount: number }> {
  if (dep.depositPayments && dep.depositPayments.length > 0) return dep.depositPayments as Array<{ method: DebtPaymentMethod; amount: number }>
  return dep.depositMethod && dep.depositAmount > 0
    ? [{ method: dep.depositMethod as DebtPaymentMethod, amount: dep.depositAmount }]
    : []
}

/** Lo que el renglón no dice: el teléfono, la devolución o cuánto con cada medio. */
function depositHasDetail(dep: HistoryOrderRow): boolean {
  return Boolean(dep.phone || dep.refundedAt) || depositMethods(dep).length > 1
}

export function DepositList({ deposits }: { deposits: readonly HistoryOrderRow[] }) {
  const row = useOpenRow()
  if (deposits.length === 0) return <Empty>Sin señas en este turno.</Empty>
  return (
    <div>
      {/* La seña de un pedido cancelado entró igual, salvo que se haya devuelto en este turno. */}
      <MovementHeader hint={deposits.some(depositHasDetail) ? 'Tocá una seña para ver el detalle.' : ''} total={deposits.reduce((sum, d) => (d.refundedAt ? sum : sum + d.depositAmount), 0)} />
      <ul className="divide-y divide-line">
        {newestFirst(deposits).map(dep => {
          const methods = depositMethods(dep)
          return (
            <MovementRow
              key={dep.id}
              time={toLocalTime(dep.createdAt)}
              title={dep.customerName}
              subtitle={dep.items}
              amount={dep.depositAmount}
              struck={Boolean(dep.refundedAt)}
              hasDetail={depositHasDetail(dep)}
              open={row.isOpen(dep.id)}
              onToggle={() => row.toggle(dep.id)}
              badge={(
                <>
                  {dep.refundedAt
                    ? <MovementBadge>devuelta</MovementBadge>
                    : dep.status === 'cancelled' && <MovementBadge tone="danger">pedido cancelado</MovementBadge>}
                  {methods.map(({ method }) => (
                    <MovementBadge key={method} className={`border-transparent ${METHOD_CHIP[method] ?? 'bg-hover text-muted'}`}>
                      {METHOD_LABEL[method] ?? method}
                    </MovementBadge>
                  ))}
                </>
              )}
            >
              {dep.phone && <DetailRow label="Teléfono" value={dep.phone} />}
              {dep.refundedAt && <VoidedNote word="Devuelta" by={dep.refundedByName} at={dep.refundedAt} />}
              {/* Con un solo medio, el renglón ya dice cuál y cuánto. */}
              {methods.length > 1 && (
                <div className="space-y-1">
                  {methods.map(({ method, amount }) => (
                    <DetailAmount key={method} label={`Seña en ${(METHOD_LABEL[method] ?? method).toLowerCase()}`} value={formatARS(amount)} />
                  ))}
                </div>
              )}
            </MovementRow>
          )
        })}
      </ul>
    </div>
  )
}

export function ValeList({ vales }: { vales: readonly HistoryValeRow[] }) {
  const row = useOpenRow()
  if (vales.length === 0) return <Empty>Sin vales en este turno.</Empty>
  return (
    <div>
      <MovementHeader
        hint="Tocá un vale para ver el detalle."
        total={vales.reduce((sum, v) => (v.cancelledAt ? sum : sum + v.amount), 0)}
      />
      <ul className="divide-y divide-line">
        {newestFirst(vales).map(vale => {
          const items = vale.items ?? []
          const voided = Boolean(vale.cancelledAt)
          const what = items.length > 0
            ? items.map(i => i.productName).join(', ')
            : vale.description || 'Adelanto en efectivo'
          // Los productos van a precio de lista; si el vale tuvo descuento, se dice cuánto.
          const discount = items.reduce((sum, i) => sum + i.subtotal, 0) - vale.amount
          return (
            <MovementRow
              key={vale.id}
              time={toLocalTime(vale.createdAt)}
              title={vale.employeeName}
              subtitle={what}
              hideSubtitleWhenOpen={items.length > 0}
              amount={vale.amount}
              hasDetail={items.length > 0 || voided || Boolean(vale.recordedByName)}
              struck={voided}
              open={row.isOpen(vale.id)}
              onToggle={() => row.toggle(vale.id)}
              badge={voided
                ? <MovementBadge>anulado</MovementBadge>
                : items.length > 0
                  ? <MovementBadge>Mercadería</MovementBadge>
                  : <MovementBadge className={`border-transparent ${METHOD_CHIP.cash}`}>Efectivo</MovementBadge>}
            >
              {items.length > 0 && (
                <div className="space-y-1">
                  {items.map((item, index) => (
                    <DetailAmount
                      key={index}
                      label={`${item.productName} × ${item.unit === 'kg' ? formatKg(item.quantity) : item.quantity}`}
                      value={formatARS(item.subtotal)}
                    />
                  ))}
                  {discount > 0 && <DetailAmount label="Descuento" value={`− ${formatARS(discount)}`} />}
                </div>
              )}
              {items.length > 0 && vale.description && <DetailRow label="Notas" value={vale.description} />}
              {voided && <VoidedNote at={vale.cancelledAt} />}
              <MovementFooter by={vale.recordedByName} />
            </MovementRow>
          )
        })}
      </ul>
    </div>
  )
}

export function PartialDeliveryList({ deliveries }: { deliveries: readonly PartialDeliveryRow[] }) {
  const row = useOpenRow()
  if (deliveries.length === 0) return <Empty>Sin entregas parciales en este turno.</Empty>
  return (
    <div>
      <MovementHeader
        hint="Tocá una entrega para ver el detalle."
        total={deliveries.reduce((sum, d) => (d.voidedAt ? sum : sum + d.amount), 0)}
      />
      <ul className="divide-y divide-line">
        {newestFirst(deliveries).map(d => {
          const voided = Boolean(d.voidedAt)
          return (
            <MovementRow
              key={d.id}
              time={toLocalTime(d.createdAt)}
              title="Entrega parcial"
              subtitle={d.notes}
              amount={d.amount}
              struck={voided}
              open={row.isOpen(d.id)}
              onToggle={() => row.toggle(d.id)}
              badge={voided ? <MovementBadge>anulada</MovementBadge> : null}
            >
              {voided && <VoidedNote word="Anulada" by={d.voidedByName} at={d.voidedAt} reason={d.voidedReason} />}
              <MovementFooter by={d.createdByName ?? 'Usuario desconocido'} />
            </MovementRow>
          )
        })}
      </ul>
    </div>
  )
}
