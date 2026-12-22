/**
 * «Quedó en la caja» y «Se retiró».
 * Un campo vacío no se manda. Un cero tipeado se manda como 0.
 */
import { useRef, useState } from 'react'
import { SHIFT_REVISION_REASON_MAX, amountPatch, isShiftRevisionReasonValid } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { Button } from './ui'
import { parseNumericInput } from '../lib/numericInput'
import { cashAmountToInput } from '../lib/billCountUi'

interface Props {
  mode: 'close' | 'correct'
  initialCashLeft?: number | null
  initialWithdrawn?: number | null
  submitLabel: string
  disabled?: boolean
  /** Pide un motivo obligatorio (corregir el cierre de un turno ya cerrado). */
  requireReason?: boolean
  onSubmit: (patch: { cashLeft?: number; withdrawn?: number }, reason?: string) => Promise<void> | void
  /** En una ventana: suma «Volver» al lado de guardar. */
  onCancel?: () => void
}

function initialAmount(value: number | null | undefined): string {
  if (value == null) return ''
  return cashAmountToInput(value)
}

const FIELD = 'w-full rounded-lg border border-line bg-input py-2.5 pl-8 pr-3 text-sm text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none'

export default function ShiftCloseAmountsForm({
  mode,
  initialCashLeft = null,
  initialWithdrawn = null,
  submitLabel,
  disabled = false,
  requireReason = false,
  onSubmit,
  onCancel,
}: Props) {
  const [cashLeft, setCashLeft] = useState(() => initialAmount(initialCashLeft))
  const [withdrawn, setWithdrawn] = useState(() => initialAmount(initialWithdrawn))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reason, setReason] = useState('')
  /** Se tocó guardar sin motivo: el campo se marca en rojo. */
  const [reasonMissing, setReasonMissing] = useState(false)
  const reasonRef = useRef<HTMLInputElement>(null)

  async function handleSubmit() {
    const left = parseNumericInput(cashLeft)
    const took = parseNumericInput(withdrawn)
    const patch = amountPatch(left, took)
    if (mode === 'correct' && patch.cashLeft === undefined && patch.withdrawn === undefined) {
      setError('Escribí un monto.')
      return
    }
    if (requireReason && !isShiftRevisionReasonValid(reason)) {
      setReasonMissing(true)
      reasonRef.current?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      if (requireReason) await onSubmit(patch, reason.trim())
      else await onSubmit(patch)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block min-w-0 space-y-1" htmlFor="cash-left">
          <span className="block truncate text-sm font-medium text-ink" title="Quedó en la caja">Quedó en la caja</span>
          <span className="relative block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden="true">$</span>
            <NumericInput
              id="cash-left"
              value={cashLeft}
              onChange={setCashLeft}
              disabled={disabled || saving}
              className={FIELD}
            />
          </span>
        </label>
        <label className="block min-w-0 space-y-1" htmlFor="cash-withdrawn">
          <span className="block truncate text-sm font-medium text-ink" title="Se retiró">Se retiró</span>
          <span className="relative block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden="true">$</span>
            <NumericInput
              id="cash-withdrawn"
              value={withdrawn}
              onChange={setWithdrawn}
              disabled={disabled || saving}
              className={FIELD}
            />
          </span>
        </label>
      </div>
      {requireReason && (
        <div className="space-y-1">
          <label htmlFor="close-correction-reason" className="block text-sm font-medium text-ink">
            Motivo <span className="text-danger">(obligatorio)</span>
          </label>
          <input
            id="close-correction-reason"
            ref={reasonRef}
            type="text"
            value={reason}
            onChange={e => {
              setReason(e.target.value)
              if (reasonMissing) setReasonMissing(false)
            }}
            maxLength={SHIFT_REVISION_REASON_MAX}
            disabled={disabled || saving}
            aria-invalid={reasonMissing}
            placeholder="ej. se contó mal un billete"
            className={`w-full rounded-lg border bg-input px-3 py-2.5 text-sm text-ink placeholder:text-subtle focus:outline-none ${
              reasonMissing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'
            }`}
          />
          <p className={`text-[11px] ${reasonMissing ? 'text-danger' : 'text-subtle'}`}>
            Contá por qué se corrige el cierre.
          </p>
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className={onCancel ? 'flex items-center justify-between gap-2 pt-1' : undefined}>
        {onCancel && <Button variant="secondary" onClick={onCancel} disabled={saving}>Volver</Button>}
        <Button type="button" onClick={() => void handleSubmit()} loading={saving} disabled={disabled}>
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}
