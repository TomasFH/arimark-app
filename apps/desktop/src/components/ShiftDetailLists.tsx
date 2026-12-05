/**
 * Listas del detalle de un turno, compartidas entre «Consultar turno» (turno
 * abierto) y el Historial (turno cerrado): fiados, señas, vales y entregas
 * parciales. Solo muestran; no corrigen nada.
 */
import type { ReactNode } from 'react'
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

const isPayment = (d: HistoryDebtRow) => d.eventType === 'partial_payment' || d.eventType === 'paid'

/**
 * Fiados del turno en dos bloques que no se mezclan: los que se crearon y los
 * cobros. Las cancelaciones y reaperturas, si hubo, van en un tercero.
 */
export function DebtBlocks({ debts }: { debts: readonly HistoryDebtRow[] }) {
  const created = debts.filter(d => d.eventType === 'created')
  const payments = debts.filter(isPayment)
  const others = debts.filter(d => d.eventType === 'cancelled' || d.eventType === 'reopened')
  const sum = (rows: readonly HistoryDebtRow[]) => rows.reduce((acc, d) => acc + Math.abs(d.amount), 0)

  return (
    <div className="space-y-8">
      <Block title="Fiados creados" count={created.length} total={sum(created)} emptyText="No se fió nada en este turno.">
        {created.map(d => (
          <Row key={d.id} title={d.customerName} time={toLocalTime(d.createdAt)} detail={<Truncated text={d.notes} />} amount={d.amount} />
        ))}
      </Block>
      <Block title="Cobros de fiado" count={payments.length} total={sum(payments)} emptyText="No se cobró ningún fiado en este turno.">
        {payments.map(d => (
          <Row
            key={d.id}
            title={d.customerName}
            time={toLocalTime(d.createdAt)}
            detail={<Truncated text={d.eventType === 'paid' ? (d.notes ?? 'Saldó la deuda') : d.notes} />}
            aside={d.paymentMethod ? (
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${METHOD_CHIP[d.paymentMethod]}`}>
                {METHOD_LABEL[d.paymentMethod]}
              </span>
            ) : null}
            amount={Math.abs(d.amount)}
          />
        ))}
      </Block>
      {others.length > 0 && (
        <Block title="Cancelados o reabiertos" count={others.length} total={sum(others)} emptyText="">
          {others.map(d => (
            <Row
              key={d.id}
              title={d.customerName}
              time={toLocalTime(d.createdAt)}
              detail={<Truncated text={d.notes} />}
              aside={<span className="rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-muted">
                {d.eventType === 'cancelled' ? 'Cancelado' : 'Reabierto'}
              </span>}
              amount={Math.abs(d.amount)}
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
