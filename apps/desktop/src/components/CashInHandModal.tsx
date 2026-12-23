/**
 * La cuenta de la plata que tiene que haber en la caja ahora: cambio inicial,
 * más lo que entró en efectivo, menos los gastos. Lo digital no está en la caja.
 * El sobre aparte tampoco: se ve aparte, al lado de la caja.
 * Las entregas parciales a los dueños ya salieron: se restan.
 * Los aportes se ven uno por uno, con Corregir y Anular.
 */
import { formatARS } from '../lib/datetime'
import type { ShiftSummary } from '../types/hw-api'
import { Button, Modal } from './ui'
import ShiftInjectList from './ShiftInjectList'

export type CashInHandSummary = Pick<
  ShiftSummary,
  'openingCash' | 'totalCashSales' | 'totalCashDebtPayments' | 'totalCashDeposits' | 'totalCashInjects' | 'totalExpenses' | 'cashInHand'
> & Partial<Pick<ShiftSummary, 'partialDeliveredTotal'>>

function Row({ label, value, sign }: { label: string; value: number; sign?: '+' | '−' }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 truncate text-muted" title={label}>{label}</span>
      <span className="shrink-0 tabular-nums text-ink">
        {sign ? `${sign} ` : ''}{formatARS(value)}
      </span>
    </div>
  )
}

export default function CashInHandModal({
  summary,
  onClose,
  onChanged,
}: {
  summary: CashInHandSummary
  onClose: () => void
  /** Tras corregir o anular un aporte: refresca la caja. */
  onChanged: () => void
}) {
  const injectsRow = summary.totalCashInjects > 0
    ? <Row label="Ingresos de efectivo" value={summary.totalCashInjects} sign="+" />
    : null
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Plata en la caja"
      footer={<Button className="ml-auto" onClick={onClose}>Cerrar</Button>}
    >
      <div className="space-y-2 text-sm">
        <Row label="Cambio inicial" value={summary.openingCash} />
        <Row label="Ventas en efectivo" value={summary.totalCashSales} sign="+" />
        {summary.totalCashDebtPayments > 0 && (
          <Row label="Cobros de fiado en efectivo" value={summary.totalCashDebtPayments} sign="+" />
        )}
        {summary.totalCashDeposits > 0 && (
          <Row label="Señas en efectivo" value={summary.totalCashDeposits} sign="+" />
        )}
        <ShiftInjectList
          dense
          kind="caja"
          onChanged={onChanged}
          empty={injectsRow}
          renderHeader={total => <Row label="Ingresos de efectivo" value={total} sign="+" />}
          listClassName="my-1 ml-3 border-y border-line"
        />
        <Row label="Gastos" value={summary.totalExpenses} sign="−" />
        {(summary.partialDeliveredTotal ?? 0) > 0 && (
          <Row label="Entregas parciales" value={summary.partialDeliveredTotal ?? 0} sign="−" />
        )}
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
          <span className="font-semibold text-ink">Tiene que haber en la caja</span>
          <span className="shrink-0 text-lg font-bold tabular-nums text-success-ink">{formatARS(summary.cashInHand)}</span>
        </div>
        <p className="text-xs text-muted">Lo cobrado con débito, billetera o crédito no está en la caja.</p>
      </div>
    </Modal>
  )
}
