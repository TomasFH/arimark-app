/**
 * Recuadro «Margen de la caja», aparte de las tarjetas de cada local. Solo los jefes.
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

  return (
    <aside className="min-h-52 min-w-0 rounded-2xl border border-line bg-raised p-4" data-testid="cash-margin">
      <p className="text-sm text-muted">Para todos los locales</p>
      <h2 className="text-lg font-semibold text-ink">Margen de la caja</h2>
      {editing ? (
        <form onSubmit={save} className="mt-2 space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="cash-margin-input" className="text-lg text-muted">$</label>
            <NumericInput
              id="cash-margin-input"
              ref={inputRef}
              aria-label="Margen de la caja"
              value={text}
              onChange={value => { setText(value); setError(null) }}
              aria-invalid={error ? true : undefined}
              className={`min-w-0 flex-1 rounded-lg border bg-panel px-3 py-2 text-right text-lg tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 ${
                error ? 'border-danger' : 'border-line'
              }`}
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancelar</Button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-2xl font-semibold tabular-nums text-ink" title={who}>{formatARS(view.margin)}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={startEdit}>Cambiar</Button>
        </>
      )}
      <p className="mt-3 text-sm text-muted">Hasta ese monto, faltar o sobrar cuenta como «Dio bien».</p>
    </aside>
  )
}
