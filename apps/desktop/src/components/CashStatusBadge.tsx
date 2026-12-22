/**
 * Estado de la caja de un turno, con el número al lado.
 * «Dio bien» en verde con tilde; «Faltó» en rojo; «Sobró» en ámbar (sobrar
 * también es un error: no va en verde).
 */
import { shiftCashStatusText, type ShiftCashStatus } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'

const TONE: Record<ShiftCashStatus['kind'], string> = {
  ok: 'border-success/30 bg-success-soft text-success-ink',
  short: 'border-danger/30 bg-danger-soft text-danger-ink',
  over: 'border-warning/30 bg-warning-soft text-warning',
}

function sameStatus(a: ShiftCashStatus, b: ShiftCashStatus): boolean {
  return a.kind === b.kind && a.difference === b.difference
}

/**
 * Estado con su historia, para auditar: si una corrección lo cambió, muestra
 * cómo dio al cerrar y cómo quedó («Sobró $10.000 → Corregido: ✓ Dio bien»).
 * Si hubo correcciones que no lo cambiaron, solo marca «corregido».
 */
export function CashStatusWithHistory({
  status,
  original,
  corrected = false,
  size = 'sm',
}: {
  status: ShiftCashStatus
  original?: ShiftCashStatus | null
  corrected?: boolean
  size?: 'sm' | 'md'
}) {
  const text = size === 'md' ? 'text-sm' : 'text-[11px]'
  if (original && !sameStatus(original, status)) {
    return (
      <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1" data-testid="cash-status-history">
        <span className="opacity-70"><CashStatusBadge status={original} size={size} /></span>
        {/* Juntos: si no entran al lado, bajan los dos y la etiqueta sigue a la derecha del texto. */}
        <span className="inline-flex min-w-0 max-w-full items-center gap-x-1.5">
          <span className={`${text} shrink-0 text-muted`}>→ Corregido:</span>
          <CashStatusBadge status={status} size={size} />
        </span>
      </span>
    )
  }
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1">
      <CashStatusBadge status={status} size={size} />
      {corrected && <span className={`${text} text-muted`}>· corregido</span>}
    </span>
  )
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
