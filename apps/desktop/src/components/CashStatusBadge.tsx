/**
 * Estado de la caja de un turno, con el número al lado.
 * «Dio bien» en gris con tilde; «Faltó» en rojo; «Sobró» en ámbar (sobrar
 * también es un error: no va en verde).
 */
import { shiftCashStatusText, type ShiftCashStatus } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'

const TONE: Record<ShiftCashStatus['kind'], string> = {
  ok: 'border-line bg-raised text-muted',
  short: 'border-danger/30 bg-danger-soft text-danger',
  over: 'border-warning/30 bg-warning-soft text-warning',
}

export default function CashStatusBadge({
  status,
  size = 'sm',
}: {
  status: ShiftCashStatus
  size?: 'sm' | 'md'
}) {
  const text = shiftCashStatusText(status, formatARS)
  const sizing = size === 'md' ? 'px-2.5 py-1 text-sm' : 'px-1.5 py-0.5 text-[11px]'
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border font-medium tabular-nums ${sizing} ${TONE[status.kind]}`}
      data-testid="cash-status"
      data-kind={status.kind}
    >
      {status.kind === 'ok' && <span aria-hidden="true">✓</span>}
      <span className="truncate">{text}</span>
    </span>
  )
}
