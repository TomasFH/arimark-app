/**
 * Ventana chica, al frente, para corregir el importe de un ingreso o anularlo.
 * Se abre desde la lista de «en caja» o «en sobre». Los dos piden motivo.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { digitalCashSurcharge, INJECT_FIX_REASON_MAX, INJECT_REASON_DISPLAY, SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Button, Modal } from './ui'
import type { ShiftInjectRow } from '../types/hw-api'
import { showAppToast } from './ui/AppToast'

export type InjectFixMode = 'correct' | 'void'

interface Props {
  row: ShiftInjectRow
  mode: InjectFixMode
  onClose: () => void
  /** Tras guardar: la lista se vuelve a leer. */
  onDone: () => void
}

function fieldClass(invalid: boolean): string {
  return [
    'w-full rounded-xl border bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none',
    invalid ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent',
  ].join(' ')
}

export default function InjectFixModal({ row, mode, onClose, onDone }: Props) {
  const correcting = mode === 'correct'
  const [amountRaw, setAmountRaw] = useState('')
  const [reason, setReason] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const atLimit = reason.length >= INJECT_FIX_REASON_MAX
  const amountRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)
  // Se corrige el efectivo; el recargo sigue con el mismo % del original.
  const typedAmount = Math.round(parseNumericInput(amountRaw) ?? 0)
  const fixedSurcharge = correcting && (row.surchargePercent ?? 0) > 0 && typedAmount > 0
    ? digitalCashSurcharge(typedAmount, row.surchargePercent)
    : null

  useEffect(() => {
    if (correcting) amountRef.current?.focus()
    else reasonRef.current?.focus()
  }, [correcting])

  async function confirm() {
    let amount = 0
    if (correcting) {
      amount = Math.round(parseNumericInput(amountRaw) ?? 0)
      if (amount <= 0) {
        setAmountError('Escribí el importe que entró de verdad. Tiene que ser más que cero. Si no entró nada, usá «Anular».')
        amountRef.current?.focus()
        return
      }
      if (amount === row.amount) {
        setAmountError('Es el mismo importe que ya estaba.')
        amountRef.current?.focus()
        return
      }
    }
    if (reason.trim().length < SHIFT_REVISION_REASON_MIN) {
      setReasonError(`Escribí por qué (al menos ${SHIFT_REVISION_REASON_MIN} letras). Queda anotado.`)
      reasonRef.current?.focus()
      return
    }
    setBusy(true)
    const r = correcting
      ? await window.hw.correctShiftInject({ id: row.id, amount, reason: reason.trim() })
      : await window.hw.voidShiftInject({ id: row.id, reason: reason.trim() })
    setBusy(false)
    if (!r.ok) {
      setReasonError(r.error)
      reasonRef.current?.focus()
      return
    }
    showAppToast(correcting ? 'Ingreso corregido' : 'Ingreso anulado', correcting ? 'success' : 'warning')
    onDone()
  }

  function onEnter(e: KeyboardEvent) {
    if (e.key === 'Enter') void confirm()
  }

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="sm"
      title={correcting ? 'Corregir importe' : 'Anular ingreso'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Volver</Button>
          <Button variant={correcting ? 'primary' : 'danger'} onClick={() => void confirm()} loading={busy}>
            {correcting ? 'Guardar importe' : 'Anular ingreso'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-muted" title={row.notes ?? undefined}>
            {INJECT_REASON_DISPLAY[row.injectReason]} · {toLocalTime(row.createdAt)}{row.notes ? ` · ${row.notes}` : ''}
          </span>
          <span className="shrink-0 tabular-nums text-ink">{formatARS(row.amount)}</span>
        </div>
        {correcting && (
          <div className="space-y-1.5">
            <label className="text-xs text-muted" htmlFor="inject-fix-amount">Importe correcto ($)</label>
            <NumericInput
              id="inject-fix-amount"
              ref={amountRef}
              value={amountRaw}
              onChange={v => { setAmountRaw(v); setAmountError(null) }}
              onKeyDown={onEnter}
              placeholder="0"
              className={fieldClass(Boolean(amountError))}
              aria-invalid={Boolean(amountError)}
            />
            {amountError && <p className="text-xs text-danger">{amountError}</p>}
            {!amountError && fixedSurcharge && (
              <p className="text-xs tabular-nums text-muted">
                Acreditar {formatARS(fixedSurcharge.credited)} · recargo {formatARS(fixedSurcharge.surcharge)} ({fixedSurcharge.percent}%)
              </p>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <label className="text-xs text-muted" htmlFor="inject-fix-reason">
            {correcting ? 'Motivo de la corrección' : 'Motivo de la anulación'}
          </label>
          <input
            id="inject-fix-reason"
            ref={reasonRef}
            type="text"
            value={reason}
            onChange={e => { setReason(e.target.value); setReasonError(null) }}
            onKeyDown={onEnter}
            placeholder={correcting ? 'Ej.: solo pudo transferir $100.000' : 'Ej.: lo cargué dos veces'}
            maxLength={INJECT_FIX_REASON_MAX}
            aria-describedby="inject-fix-reason-count"
            className={fieldClass(Boolean(reasonError))}
            aria-invalid={Boolean(reasonError)}
          />
          <div className="flex items-start justify-between gap-3 text-xs">
            <p className="min-w-0 text-danger">{reasonError}</p>
            <p
              id="inject-fix-reason-count"
              className={`shrink-0 tabular-nums ${atLimit ? 'text-danger' : 'text-subtle'}`}
              aria-live="polite"
            >
              {atLimit && 'Límite máximo de caracteres alcanzado · '}
              {reason.length}/{INJECT_FIX_REASON_MAX}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  )
}
