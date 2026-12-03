/**
 * Entrega parcial: un jefe retira plata de la caja antes del cierre.
 * Se resta de la caja en el momento y, al cerrar, se suma a lo entregado a los dueños.
 * Se puede anular mientras el turno esté abierto, con motivo.
 */
import { useEffect, useRef, useState } from 'react'
import { SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import NumericInput from '../components/NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Button, Modal } from '../components/ui'
import type { PartialDeliveryRow } from '../types/hw-api'

interface Props {
  onCancel: () => void
  /** Tras guardar o anular: refresca el saldo de caja. */
  onSaved: () => void
}

const NOTES_MAX = 120

function fieldClass(invalid: boolean): string {
  return [
    'w-full rounded-xl border bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none',
    invalid ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent',
  ].join(' ')
}

export default function PartialDeliveryModal({ onCancel, onSaved }: Props) {
  const [amountRaw, setAmountRaw] = useState('')
  const [notes, setNotes] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [rows, setRows] = useState<PartialDeliveryRow[]>([])
  const [voidingId, setVoidingId] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState<string | null>(null)
  const [voiding, setVoiding] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const voidReasonRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    amountRef.current?.focus()
    void loadRows()
  }, [])

  useEffect(() => {
    if (voidingId) voidReasonRef.current?.focus()
  }, [voidingId])

  async function loadRows() {
    const r = await window.hw.listPartialDeliveries()
    if (r.ok) setRows(r.data)
  }

  async function handleSubmit() {
    const amount = parseNumericInput(amountRaw)
    if (!amount || amount <= 0) {
      setAmountError('Escribí cuánta plata se llevan. Tiene que ser más que cero.')
      amountRef.current?.focus()
      return
    }

    setSaving(true)
    setError(null)
    const r = await window.hw.addPartialDelivery({
      amount: Math.round(amount),
      notes: notes.trim() || undefined,
    })
    setSaving(false)
    if (!r.ok) {
      setError(r.error)
      return
    }
    onSaved()
    onCancel()
  }

  function startVoid(id: string) {
    setVoidingId(id)
    setVoidReason('')
    setVoidError(null)
  }

  async function confirmVoid() {
    if (!voidingId) return
    if (voidReason.trim().length < SHIFT_REVISION_REASON_MIN) {
      setVoidError(`Escribí por qué se anula (al menos ${SHIFT_REVISION_REASON_MIN} letras). Queda anotado.`)
      voidReasonRef.current?.focus()
      return
    }
    setVoiding(true)
    const r = await window.hw.voidPartialDelivery({ id: voidingId, reason: voidReason.trim() })
    setVoiding(false)
    if (!r.ok) {
      setVoidError(r.error)
      return
    }
    setVoidingId(null)
    await loadRows()
    onSaved()
  }

  const busy = saving || voiding
  const activeTotal = rows.filter(r => !r.voidedAt).reduce((acc, r) => acc + r.amount, 0)

  return (
    <Modal
      open
      onClose={onCancel}
      closeOnOverlay={!busy}
      closeOnEscape={!busy && !voidingId}
      title="Entrega parcial"
      size="sm"
      footer={(
        <>
          <Button variant="secondary" className="mr-auto" onClick={onCancel} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void handleSubmit()} loading={saving} disabled={voiding}>
            {saving ? 'Guardando…' : 'Registrar entrega'}
          </Button>
        </>
      )}
    >
      <p className="mb-4 text-sm text-muted">
        Plata que se lleva un jefe antes del cierre. Se resta de la caja ahora y, al cerrar,
        se suma a lo entregado a los dueños.
      </p>

      <div className="mb-4 space-y-1">
        <label className="text-sm text-muted" htmlFor="partial-amount">Monto que se lleva ($)</label>
        <NumericInput
          id="partial-amount"
          ref={amountRef}
          value={amountRaw}
          onChange={v => { setAmountRaw(v); setAmountError(null); setError(null) }}
          onKeyDown={e => { if (e.key === 'Enter') void handleSubmit() }}
          placeholder="0"
          className={fieldClass(Boolean(amountError))}
          aria-invalid={Boolean(amountError)}
        />
        {amountError && <p className="text-xs text-danger">{amountError}</p>}
      </div>

      <div className="space-y-1">
        <label className="text-sm text-muted" htmlFor="partial-notes">A quién se le entregó o aclaración (opcional)</label>
        <input
          id="partial-notes"
          type="text"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') void handleSubmit() }}
          placeholder="Ej.: se la llevó Juan"
          maxLength={NOTES_MAX}
          className={fieldClass(false)}
        />
      </div>

      {error && <p className="mt-3 text-sm text-danger">{error}</p>}

      {rows.length > 0 && (
        <section className="mt-5 border-t border-line pt-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-medium text-ink">Entregas de este turno</h3>
            <span className="text-sm tabular-nums text-muted">{formatARS(activeTotal)}</span>
          </div>
          <ul className="space-y-2">
            {rows.map(row => {
              const voided = Boolean(row.voidedAt)
              return (
                <li key={row.id} className="rounded-xl border border-line bg-raised px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className={`tabular-nums text-sm ${voided ? 'text-subtle line-through' : 'text-ink'}`}>
                      {formatARS(row.amount)}
                    </span>
                    <span className="text-xs text-muted">
                      {toLocalTime(row.createdAt)}
                      {row.createdByName ? ` · ${row.createdByName}` : ''}
                    </span>
                    {!voided && voidingId !== row.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-auto"
                        onClick={() => startVoid(row.id)}
                        disabled={busy}
                      >
                        Anular
                      </Button>
                    )}
                  </div>
                  {row.notes && (
                    <p className={`mt-0.5 text-xs ${voided ? 'text-subtle line-through' : 'text-muted'}`}>{row.notes}</p>
                  )}
                  {voided && (
                    <p className="mt-0.5 text-xs text-subtle">
                      Anulada{row.voidedByName ? ` por ${row.voidedByName}` : ''}{row.voidedReason ? `: ${row.voidedReason}` : ''}
                    </p>
                  )}
                  {voidingId === row.id && (
                    <div className="mt-2 space-y-1">
                      <label className="text-xs text-muted" htmlFor={`void-${row.id}`}>Motivo de la anulación</label>
                      <input
                        id={`void-${row.id}`}
                        ref={voidReasonRef}
                        type="text"
                        value={voidReason}
                        onChange={e => { setVoidReason(e.target.value); setVoidError(null) }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') void confirmVoid()
                          if (e.key === 'Escape') { e.stopPropagation(); setVoidingId(null) }
                        }}
                        placeholder="Ej.: la cargué dos veces"
                        maxLength={200}
                        className={fieldClass(Boolean(voidError))}
                        aria-invalid={Boolean(voidError)}
                      />
                      {voidError && <p className="text-xs text-danger">{voidError}</p>}
                      <div className="flex justify-end gap-2 pt-1">
                        <Button variant="secondary" size="sm" onClick={() => setVoidingId(null)} disabled={voiding}>
                          Volver
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => void confirmVoid()} loading={voiding}>
                          Anular entrega
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </Modal>
  )
}
