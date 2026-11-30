/**
 * El cierre se lee. «Corregir cierre» queda a la vista: no es una acción del menú.
 */
import { useState } from 'react'
import { CollapseReveal } from './ui'
import ShiftCloseAmountsForm from './ShiftCloseAmountsForm'
import { formatARS } from '../lib/datetime'

interface Props {
  /** Valor guardado. Null = no se escribió. El formulario arranca de acá, así un guardado no inventa el cálculo. */
  cashLeft: number | null
  /** Lo que se lee. Si falta el guardado, puede ser el cálculo. */
  shownCashLeft?: number | null
  withdrawn: number | null
  onSubmit: (patch: { cashLeft?: number; withdrawn?: number }, reason: string) => Promise<void>
}

function amountText(value: number | null): string {
  return value == null ? 'sin anotar' : formatARS(value)
}

export default function ShiftCloseCorrection({ cashLeft, shownCashLeft, withdrawn, onSubmit }: Props) {
  const [editing, setEditing] = useState(false)
  const shown = shownCashLeft !== undefined ? shownCashLeft : cashLeft

  return (
    <div className="space-y-3">
      <div className="flex min-w-0 items-start gap-2">
        <dl className="min-w-0 flex-1 space-y-1.5">
          <AmountFact label="Quedó en la caja" value={amountText(shown)} />
          <AmountFact label="Se retiró" value={amountText(withdrawn)} />
        </dl>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm text-ink hover:bg-hover"
        >
          Corregir cierre
        </button>
      </div>
      <CollapseReveal open={editing}>
        {editing && (
          <ShiftCloseAmountsForm
            mode="correct"
            initialCashLeft={cashLeft}
            initialWithdrawn={withdrawn}
            submitLabel="Guardar"
            requireReason
            onSubmit={async (patch, reason) => {
              await onSubmit(patch, reason ?? '')
              setEditing(false)
            }}
          />
        )}
      </CollapseReveal>
    </div>
  )
}

function AmountFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <dt className="min-w-0 flex-1 truncate text-sm text-muted" title={label}>{label}</dt>
      <dd className="shrink-0 text-sm font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  )
}
