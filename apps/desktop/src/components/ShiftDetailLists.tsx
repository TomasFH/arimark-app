/**
 * Listas del detalle de un turno, compartidas entre «Consultar turno» (turno
 * abierto) y el Historial (turno cerrado): fiados, señas, vales y entregas
 * parciales. Solo muestran, salvo los fiados en «Consultar turno»: ahí
 * cada fiado y cada cobro se puede anular (`actions`).
 */
import { useState, type ReactNode } from 'react'
import { Button, CollapseReveal } from './ui'
import { activeTotal, buildDebtBlocks, type DebtBlockRow } from '../lib/shiftDebtBlocks'
import { formatARS, toLocalTime } from '../lib/datetime'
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

/** «Débito $5.000 · Efectivo $2.000» con lo que se cobró de seña. */
export function depositBreakdown(dep: HistoryOrderRow): string | null {
  const payments = dep.depositPayments && dep.depositPayments.length > 0
    ? dep.depositPayments
    : dep.depositMethod && dep.depositAmount > 0
      ? [{ method: dep.depositMethod, amount: dep.depositAmount }]
      : []
  if (payments.length === 0) return null
  return payments
    .map(p => `${METHOD_LABEL[p.method as DebtPaymentMethod] ?? p.method} ${formatARS(p.amount)}`)
    .join(' · ')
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

/** Bloque con título, cantidad y total. */
function Block({ title, count, total, emptyText, children }: {
  title: string
  count: number
  total: number
  emptyText: string
  children: ReactNode
}) {
  return (
    <section aria-label={title}>
      {/* Mayúsculas espaciadas y negrita, en tono neutro con línea gruesa debajo: se distingue de las
          pestañas (texto gris corrido), del título del modal (grande) y de los renglones (texto normal). */}
      <header className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
          {title} <span className="font-normal normal-case tracking-normal text-subtle">· {count}</span>
        </h3>
        {count > 0 && <span className="text-xs tabular-nums text-muted">Total {formatARS(total)}</span>}
      </header>
      {count === 0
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
  return <span className="shrink-0 rounded-full bg-hover px-1.5 py-px text-[10px] font-medium text-subtle">Anulado</span>
}

function MethodChip({ method }: { method: DebtPaymentMethod | null }) {
  if (!method) return null
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${METHOD_CHIP[method]}`}>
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
      <Block title="Fiados creados" count={created.length} total={activeTotal(created)} emptyText="No se fió nada en este turno.">
        {created.map(row => (
          <DebtRowView
            key={row.key}
            row={row}
            detail={<Truncated text={row.notes} />}
            action={actions && row.saleId ? { label: 'Anular fiado', onClick: () => actions.onCancelFiado(row) } : null}
          />
        ))}
      </Block>
      <Block title="Cobros de fiado" count={payments.length} total={activeTotal(payments)} emptyText="No se cobró ningún fiado en este turno.">
        {payments.map(row => (
          <DebtRowView
            key={row.key}
            row={row}
            detail={<Truncated text={row.eventType === 'paid' ? (row.notes ?? 'Saldó la deuda') : row.notes} />}
            action={actions ? { label: 'Anular cobro', onClick: () => actions.onVoidPayment(row) } : null}
          />
        ))}
      </Block>
      {others.length > 0 && (
        <Block title="Cancelados" count={others.length} total={activeTotal(others)} emptyText="">
          {others.map(row => (
            <Row
              key={row.key}
              title={row.customerName}
              time={toLocalTime(row.createdAt)}
              detail={<Truncated text={row.notes} />}
              aside={<span className="rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-muted">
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

export function DepositList({ deposits }: { deposits: readonly HistoryOrderRow[] }) {
  if (deposits.length === 0) return <Empty>Sin señas en este turno.</Empty>
  return (
    <ul className="divide-y divide-line">
      {deposits.map(dep => {
        const breakdown = depositBreakdown(dep)
        return (
          <li key={dep.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <p className="truncate text-ink" title={dep.customerName}>{dep.customerName}</p>
              <div className="flex min-w-0 gap-3 text-xs text-muted">
                <span className="shrink-0 tabular-nums">{toLocalTime(dep.createdAt)}</span>
                <Truncated text={dep.items} />
              </div>
              {breakdown && <p className="truncate text-[10px] text-muted" title={breakdown}>{breakdown}</p>}
            </div>
            <div className="shrink-0 text-right">
              <p className="font-medium tabular-nums text-ink">{formatARS(dep.depositAmount)}</p>
              {dep.status === 'cancelled' && <p className="text-[10px] text-danger">Pedido anulado</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function ValeList({ vales }: { vales: readonly HistoryValeRow[] }) {
  if (vales.length === 0) return <Empty>Sin vales en este turno.</Empty>
  return (
    <ul className="divide-y divide-line">
      {vales.map(vale => {
        const what = vale.items && vale.items.length > 0
          ? vale.items.map(i => i.productName).join(', ')
          : vale.description || 'Adelanto en efectivo'
        return (
          <Row
            key={vale.id}
            title={vale.employeeName}
            time={toLocalTime(vale.createdAt)}
            detail={<Truncated text={what} />}
            aside={vale.cancelledAt ? <span className="text-[10px] text-danger">Anulado</span> : null}
            amount={vale.amount}
            struck={Boolean(vale.cancelledAt)}
          />
        )
      })}
    </ul>
  )
}

export function PartialDeliveryList({ deliveries }: { deliveries: readonly PartialDeliveryRow[] }) {
  if (deliveries.length === 0) return <Empty>Sin entregas parciales en este turno.</Empty>
  return (
    <ul className="divide-y divide-line">
      {deliveries.map(d => {
        const voided = Boolean(d.voidedAt)
        const who = d.notes ?? (d.createdByName ? `Registró ${d.createdByName}` : null)
        return (
          <li key={d.id} className="py-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <span className="shrink-0 tabular-nums text-muted">{toLocalTime(d.createdAt)}</span>
                <span className={`truncate ${voided ? 'text-muted line-through' : 'text-ink'}`} title={who ?? undefined}>{who ?? 'Entrega parcial'}</span>
              </div>
              <span className={`shrink-0 font-medium tabular-nums ${voided ? 'text-muted line-through' : 'text-ink'}`}>{formatARS(d.amount)}</span>
            </div>
            {voided && (
              <p className="mt-0.5 text-xs text-subtle">
                Anulada{d.voidedByName ? ` por ${d.voidedByName}` : ''}{d.voidedReason ? `: ${d.voidedReason}` : ''}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
