/**
 * Ingresos del turno abierto, con «Corregir» (importe) y «Anular».
 * Va debajo del formulario de Ingreso. Corregir deja el original tachado
 * y suma uno nuevo con el importe correcto. Los dos piden motivo.
 */
import { useEffect, useRef, useState } from 'react'
import { INJECT_REASON_DISPLAY, SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Button } from './ui'
import type { ShiftInjectRow } from '../types/hw-api'

interface Props {
  /** Tras corregir o anular: refresca la caja y el sobre. */
  onChanged: () => void
}

type Editing = { id: string; mode: 'correct' | 'void' }

function fieldClass(invalid: boolean): string {
  return [
    'w-full rounded-xl border bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none',
    invalid ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent',
  ].join(' ')
}

function reasonLabel(row: ShiftInjectRow): string {
  return INJECT_REASON_DISPLAY[row.injectReason] ?? INJECT_REASON_DISPLAY.aporte
}

export default function ShiftInjectList({ onChanged }: Props) {
  const [rows, setRows] = useState<ShiftInjectRow[]>([])
  const [editing, setEditing] = useState<Editing | null>(null)
  const [amountRaw, setAmountRaw] = useState('')
  const [reason, setReason] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)

  useEffect(() => { void load() }, [])

  useEffect(() => {
    if (!editing) return
    if (editing.mode === 'correct') amountRef.current?.focus()
    else reasonRef.current?.focus()
  }, [editing])

  async function load() {
    const r = await window.hw.listShiftInjects()
    if (r.ok) setRows(r.data)
  }

  function start(id: string, mode: Editing['mode']) {
    setEditing({ id, mode })
    setAmountRaw('')
    setReason('')
    setAmountError(null)
    setReasonError(null)
  }

  async function confirm() {
    if (!editing) return
    const row = rows.find(r => r.id === editing.id)
    if (!row) return
    let amount = 0
    if (editing.mode === 'correct') {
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
    const r = editing.mode === 'correct'
      ? await window.hw.correctShiftInject({ id: row.id, amount, reason: reason.trim() })
      : await window.hw.voidShiftInject({ id: row.id, reason: reason.trim() })
    setBusy(false)
    if (!r.ok) {
      setReasonError(r.error)
      return
    }
    setEditing(null)
    await load()
    onChanged()
  }

  if (rows.length === 0) return null

  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="mb-2 text-sm font-medium text-ink">Ingresos de este turno</h3>
      <ul className="space-y-2">
        {rows.map(row => {
          const voided = Boolean(row.voidedAt)
          const isEditing = editing?.id === row.id
          return (
            <li key={row.id} className="rounded-xl border border-line bg-raised px-3 py-2">
              <div className="flex items-center gap-2">
                <span className={`tabular-nums text-sm ${voided ? 'text-subtle line-through' : 'text-ink'}`}>
                  {formatARS(row.amount)}
                </span>
                <span className={`min-w-0 truncate text-xs ${voided ? 'text-subtle' : 'text-muted'}`}>
                  {reasonLabel(row)} · {toLocalTime(row.createdAt)}
                </span>
                {!voided && !isEditing && (
                  <span className="ml-auto flex shrink-0 gap-1">
                    <Button variant="ghost" size="sm" onClick={() => start(row.id, 'correct')} disabled={busy}>
                      Corregir
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => start(row.id, 'void')} disabled={busy}>
                      Anular
                    </Button>
                  </span>
                )}
              </div>
              {row.notes && (
                <p className={`mt-0.5 truncate text-xs ${voided ? 'text-subtle line-through' : 'text-muted'}`} title={row.notes}>
                  {row.notes}
                </p>
              )}
              {voided && (
                <p className="mt-0.5 text-xs text-subtle">
                  Anulado{row.voidedByName ? ` por ${row.voidedByName}` : ''}{row.voidedReason ? `: ${row.voidedReason}` : ''}
                </p>
              )}
              {isEditing && (
                <div className="mt-2 space-y-2">
                  {editing.mode === 'correct' && (
                    <div className="space-y-1">
                      <label className="text-xs text-muted" htmlFor={`inject-amount-${row.id}`}>Importe correcto ($)</label>
                      <NumericInput
                        id={`inject-amount-${row.id}`}
                        ref={amountRef}
                        value={amountRaw}
                        onChange={v => { setAmountRaw(v); setAmountError(null) }}
                        onKeyDown={e => { if (e.key === 'Enter') void confirm() }}
                        placeholder="0"
                        className={fieldClass(Boolean(amountError))}
                        aria-invalid={Boolean(amountError)}
                      />
                      {amountError && <p className="text-xs text-danger">{amountError}</p>}
                    </div>
                  )}
                  <div className="space-y-1">
                    <label className="text-xs text-muted" htmlFor={`inject-reason-${row.id}`}>
                      {editing.mode === 'correct' ? 'Motivo de la corrección' : 'Motivo de la anulación'}
                    </label>
                    <input
                      id={`inject-reason-${row.id}`}
                      ref={reasonRef}
                      type="text"
                      value={reason}
                      onChange={e => { setReason(e.target.value); setReasonError(null) }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') void confirm()
                        if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) }
                      }}
                      placeholder={editing.mode === 'correct' ? 'Ej.: solo pudo transferir $100.000' : 'Ej.: lo cargué dos veces'}
                      maxLength={200}
                      className={fieldClass(Boolean(reasonError))}
                      aria-invalid={Boolean(reasonError)}
                    />
                    {reasonError && <p className="text-xs text-danger">{reasonError}</p>}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(null)} disabled={busy}>
                      Volver
                    </Button>
                    <Button
                      variant={editing.mode === 'correct' ? 'primary' : 'danger'}
                      size="sm"
                      onClick={() => void confirm()}
                      loading={busy}
                    >
                      {editing.mode === 'correct' ? 'Guardar importe' : 'Anular ingreso'}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
