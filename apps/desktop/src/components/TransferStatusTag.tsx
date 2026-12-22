import type { StoreTransferLabel } from '@carniceria/shared'

/** Un color por estado, para distinguirlos sin leer. */
const TONES: Record<StoreTransferLabel, string> = {
  Pendiente: 'border-warning/30 bg-warning-soft text-warning',
  Confirmado: 'border-success/30 bg-success-soft text-success-ink',
  'Con diferencia': 'border-danger/30 bg-danger-soft text-danger-ink',
  Cancelado: 'border-line bg-app text-muted',
}

export default function TransferStatusTag({ label }: { label: StoreTransferLabel }) {
  return (
    <span className={`inline-block shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[label]}`}>
      {label}
    </span>
  )
}
