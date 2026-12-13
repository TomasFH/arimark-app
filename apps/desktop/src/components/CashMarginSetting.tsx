/**
 * «Margen de la caja (todos los locales): $1.000 · Cambiar». Solo los jefes.
 * Hasta ese monto, un faltante o sobrante cuenta como «Dio bien».
 */
import { useEffect, useRef, useState } from 'react'
import NumericInput from './NumericInput'
import { Button } from './ui'
import { formatARS, toLocalDateTime } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import type { CashMarginView } from '../types/hw-api'

export default function CashMarginSetting() {
  const [view, setView] = useState<CashMarginView | null>(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.hw.getCashMargin().then(r => {
      if (r.ok) setView(r.data)
    })
  }, [])

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  function startEdit() {
    setText(formatNumericInputValue(String(view?.margin ?? '')))
    setError(null)
    setEditing(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const margin = parseNumericInput(text)
    if (margin == null) {
      setError('Escribí un monto en pesos.')
      inputRef.current?.focus()
      return
    }
    setSaving(true)
    const r = await window.hw.setCashMargin({ margin })
    setSaving(false)
    if (!r.ok) { setError(r.error); return }
    setView(r.data)
    setEditing(false)
  }

  if (!view) return null

  const who = view.updatedBy && view.updatedAt
    ? `Cambiado por ${view.updatedBy} el ${toLocalDateTime(view.updatedAt)}`
    : undefined

  if (!editing) {
    return (
      <div className="mb-4 flex min-w-0 items-center gap-2 text-sm" data-testid="cash-margin">
        <span className="min-w-0 truncate text-muted" title={who}>Margen de la caja (todos los locales):</span>
        <span className="shrink-0 font-medium tabular-nums text-ink">{formatARS(view.margin)}</span>
        <span className="text-muted">·</span>
        <button
          type="button"
          onClick={startEdit}
          className="shrink-0 rounded-md px-1 text-ink underline decoration-line underline-offset-2 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          Cambiar
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={save} className="mb-4 space-y-1" data-testid="cash-margin">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <label htmlFor="cash-margin-input" className="shrink-0 text-muted">Margen de la caja: $</label>
        <NumericInput
          id="cash-margin-input"
          ref={inputRef}
          value={text}
          onChange={value => { setText(value); setError(null) }}
          aria-invalid={error ? true : undefined}
          className={`w-28 rounded-lg border bg-panel px-2 py-1 text-right tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 ${
            error ? 'border-danger' : 'border-line'
          }`}
        />
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancelar</Button>
      </div>
      {error
        ? <p className="text-xs text-danger">{error}</p>
        : <p className="text-xs text-muted">Hasta ese monto, faltar o sobrar cuenta como «Dio bien».</p>}
    </form>
  )
}
