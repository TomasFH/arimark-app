/**
 * Ingresos del turno abierto, con «Corregir» (importe) y «Anular».
 *
 * - `caja`: aportes. Va dentro de «Plata en la caja», en la línea
 *   «Ingresos de efectivo».
 * - `sobre`: Efectivo por digital. Va en la ventana que se abre al tocar
 *   «en sobre».
 *
 * Corregir deja el original tachado y suma uno nuevo con el importe correcto.
 * Los dos piden motivo.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { SHIFT_REVISION_REASON_MIN, isSobreAparte } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Button } from './ui'
import type { ShiftInjectRow } from '../types/hw-api'

export type ShiftInjectKind = 'caja' | 'sobre'

interface Props {
  kind: ShiftInjectKind
  /** Tras corregir o anular: refresca la caja y el sobre. */
  onChanged: () => void
  /**
   * Arriba de la lista, con el total vigente. Solo se muestra si hay ingresos
   * de este tipo (anulados incluidos).
   */
  renderHeader?: (activeTotal: number) => ReactNode
  /** Clases extra para la lista (sangría, borde). */
  listClassName?: string
  /** Mientras carga o si no hay ingresos de este tipo. */
  empty?: ReactNode
}

type Editing = { id: string; mode: 'correct' | 'void' }

function fieldClass(invalid: boolean): string {
  return [
    'w-full rounded-lg border bg-input px-2.5 py-1.5 text-sm text-ink placeholder:text-subtle focus:outline-none',
    invalid ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent',
  ].join(' ')
}

function ofKind(kind: ShiftInjectKind) {
  return (row: ShiftInjectRow) => (kind === 'sobre') === isSobreAparte(row.injectReason)
}

export default function ShiftInjectList({ kind, onChanged, renderHeader, listClassName, empty = null }: Props) {
  const [rows, setRows] = useState<ShiftInjectRow[] | null>(null)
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
    if (r.ok) setRows(r.data.filter(ofKind(kind)))
  }

  function start(id: string, mode: Editing['mode']) {
    setEditing({ id, mode })
    setAmountRaw('')
    setReason('')
    setAmountError(null)
    setReasonError(null)
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    setEditing(null)
  }

  async function confirm() {
    if (!editing || !rows) return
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
      reasonRef.current?.focus()
      return
    }
    setEditing(null)
    await load()
    onChanged()
  }

  if (rows === null) return <>{empty}</>
  if (rows.length === 0) return <>{empty}</>

  const activeTotal = rows.reduce((sum, r) => (r.voidedAt ? sum : sum + r.amount), 0)

  return (
    <div>
      {renderHeader?.(activeTotal)}
      <ul className={listClassName ? `space-y-1.5 ${listClassName}` : 'space-y-1.5'}>
        {rows.map(row => {
          const voided = Boolean(row.voidedAt)
          const isEditing = editing?.id === row.id
          return (
            <li key={row.id} className="text-xs">
              <div className="flex items-center gap-2">
                <span className="shrink-0 tabular-nums text-muted">{toLocalTime(row.createdAt)}</span>
                <span
                  className={`min-w-0 flex-1 truncate ${voided ? 'text-subtle line-through' : 'text-muted'}`}
                  title={row.notes ?? undefined}
                >
                  {row.notes ?? ''}
                </span>
                <span className={`shrink-0 tabular-nums ${voided ? 'text-subtle line-through' : 'text-ink'}`}>
                  {formatARS(row.amount)}
                </span>
              </div>
              {voided && (
                <p className="mt-0.5 text-subtle">
                  Anulado{row.voidedByName ? ` por ${row.voidedByName}` : ''}{row.voidedReason ? `: ${row.voidedReason}` : ''}
                </p>
              )}
              {!voided && !isEditing && (
                <div className="mt-0.5 flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => start(row.id, 'correct')} disabled={busy}>
                    Corregir
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => start(row.id, 'void')} disabled={busy}>
                    Anular
                  </Button>
                </div>
              )}
              {isEditing && (
                <div className="mt-2 space-y-2 rounded-lg border border-line bg-raised p-2.5">
                  {editing.mode === 'correct' && (
                    <div className="space-y-1">
                      <label className="text-muted" htmlFor={`inject-amount-${row.id}`}>Importe correcto ($)</label>
                      <NumericInput
                        id={`inject-amount-${row.id}`}
                        ref={amountRef}
                        value={amountRaw}
                        onChange={v => { setAmountRaw(v); setAmountError(null) }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') void confirm()
                          cancelOnEscape(e)
                        }}
                        placeholder="0"
                        className={fieldClass(Boolean(amountError))}
                        aria-invalid={Boolean(amountError)}
                      />
                      {amountError && <p className="text-danger">{amountError}</p>}
                    </div>
                  )}
                  <div className="space-y-1">
                    <label className="text-muted" htmlFor={`inject-reason-${row.id}`}>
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
                        cancelOnEscape(e)
                      }}
                      placeholder={editing.mode === 'correct' ? 'Ej.: solo pudo transferir $100.000' : 'Ej.: lo cargué dos veces'}
                      maxLength={200}
                      className={fieldClass(Boolean(reasonError))}
                      aria-invalid={Boolean(reasonError)}
                    />
                    {reasonError && <p className="text-danger">{reasonError}</p>}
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
    </div>
  )
}
