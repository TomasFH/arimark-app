/**
 * Lo que los jefes pagaron por una entrega de medias reses o delantero.
 * El mismo control en el Resumen y en Mercadería recibida: se toca el precio
 * (o «Cargar precio»), se escribe y se guarda ahí mismo. No sale de la caja.
 */
import { useEffect, useRef, useState } from 'react'
import { formatARS } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import NumericInput from './NumericInput'
import { Button } from './ui'

interface Props {
  lineId: string
  /** 0 o null = todavía no se cargó. */
  cost: number | null
  /** De qué entrega es, para quien usa lector de pantalla. */
  label: string
  onSaved: (lineId: string, costTotal: number) => void
}

export default function PiecePriceField({ lineId, cost, label, onSaved }: Props) {
  const priced = cost != null && cost > 0
  const [editing, setEditing] = useState(false)
  const [raw, setRaw] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  function open(): void {
    setRaw(priced ? formatNumericInputValue(String(Math.round(cost))) : '')
    setError(null)
    setEditing(true)
  }

  async function save(): Promise<void> {
    if (saving) return
    const parsed = parseNumericInput(raw)
    const amount = parsed != null && parsed > 0 ? parsed : null
    // Vacío solo sirve para sacar un precio que ya estaba.
    if (amount == null && !priced) {
      setError('Escribí cuánto se pagó.')
      inputRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    const result = await window.hw.setMediaResDeliveryPaid({ lineId, amount })
    setSaving(false)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo guardar el precio.')
      return
    }
    setEditing(false)
    onSaved(lineId, result.data.costTotal)
  }

  if (!editing) {
    return priced ? (
      <button
        type="button"
        onClick={open}
        aria-label={`Cambiar el precio de ${label}: ${formatARS(cost)}`}
        title="Cambiar el precio"
        className="-mx-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium tabular-nums text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {formatARS(cost)}
        <svg className="h-3.5 w-3.5 shrink-0 text-muted" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 13l.6-2.6 7-7 2 2-7 7L3 13z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      </button>
    ) : (
      <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={open} aria-label={`Cargar precio de ${label}`}>
        Cargar precio
      </Button>
    )
  }

  return (
    <span className="inline-flex max-w-full flex-col items-end gap-1">
      <span className="flex items-center gap-1.5">
        <NumericInput
          ref={inputRef}
          autoFocus
          value={raw}
          disabled={saving}
          onChange={value => { setRaw(value); setError(null) }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void save()
            } else if (event.key === 'Escape') {
              // Solo cierra el campo: no tiene que salir de la pantalla.
              event.preventDefault()
              event.stopPropagation()
              setEditing(false)
            }
          }}
          aria-label={`Precio de ${label}`}
          aria-invalid={error != null}
          placeholder="Cuánto se pagó"
          className={`h-8 w-[calc(8rem*var(--letter))] min-w-0 rounded-lg border bg-input px-2 text-right text-sm tabular-nums text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none ${error ? 'border-danger' : 'border-line'}`}
        />
        <Button size="sm" loading={saving} onClick={() => { void save() }}>Guardar</Button>
      </span>
      {error && <span className="max-w-[calc(15rem*var(--letter))] text-right text-xs text-danger-ink" role="alert">{error}</span>}
    </span>
  )
}
