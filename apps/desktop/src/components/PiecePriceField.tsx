/**
 * Lo que los jefes pagaron por una entrega de medias reses o delantero.
 * El mismo control en el Resumen y en Mercadería recibida: «Cargar precio»
 * (o el precio, para cambiarlo) abre una ventana chica con la entrega a la vista.
 * No sale de la caja.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { formatARS } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import MoneyField from './MoneyField'
import NumericInput from './NumericInput'
import { Button, Modal } from './ui'

/** Guarda el precio (null lo saca). Devuelve qué falló, o null si se guardó. */
export type SavePiecePrice = (lineId: string, amount: number | null) => Promise<string | null>

/** Guarda en la app y avisa cómo quedó, para que la pantalla no vuelva a leer. */
export async function savePiecePrice(
  lineId: string,
  amount: number | null,
  onSaved: (lineId: string, costTotal: number) => void,
): Promise<string | null> {
  const result = await window.hw.setMediaResDeliveryPaid({ lineId, amount })
  if (!result.ok) return result.error ?? 'No se pudo guardar el precio.'
  onSaved(lineId, result.data.costTotal)
  return null
}

/** «7 medias reses», «1 delantero». */
export function piecesText(kind: 'media_res' | 'delantero', count: number): string {
  if (kind === 'delantero') return `${count} ${count === 1 ? 'delantero' : 'delanteros'}`
  return `${count} ${count === 1 ? 'media res' : 'medias reses'}`
}

interface Props {
  lineId: string
  /** 0 o null = todavía no se cargó. */
  cost: number | null
  /** Proveedor de la entrega. */
  providerName: string
  /** Qué trajo: «7 medias reses». */
  pieces: string
  /** Cuándo: «23/12». */
  day: string
  /** Kilos de la entrega, para decir a cuánto sale el kilo. */
  kg: number | null
  onSave: SavePiecePrice
}

export default function PiecePriceField({ cost, pieces, providerName, day, ...rest }: Props) {
  const [editing, setEditing] = useState(false)
  const priced = cost != null && cost > 0
  const label = `${pieces} de ${providerName}, ${day}`
  return (
    <>
      {priced ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Cambiar el precio de ${label}: ${formatARS(cost)}`}
          title="Cambiar el precio"
          className="-mr-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 font-medium tabular-nums text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {formatARS(cost)}
          <svg className="h-3.5 w-3.5 shrink-0 text-muted" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 13l.6-2.6 7-7 2 2-7 7L3 13z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Cargar precio de ${label}`}
          data-missing-price=""
          className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-warning/50 bg-warning-soft px-3 text-xs font-semibold text-warning transition-colors hover:border-warning hover:bg-warning/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-warning/50"
        >
          Cargar precio
        </button>
      )}
      {editing && (
        <PriceWindow {...rest} cost={cost} pieces={pieces} providerName={providerName} day={day} onClose={() => setEditing(false)} />
      )}
    </>
  )
}

function PriceWindow({ lineId, cost, providerName, pieces, day, kg, onSave, onClose }: Props & { onClose: () => void }) {
  const priced = cost != null && cost > 0
  const [raw, setRaw] = useState(priced ? formatNumericInputValue(String(Math.round(cost))) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const formId = useId()
  const fieldId = useId()
  const hintId = useId()
  const parsed = parseNumericInput(raw)
  const amount = parsed != null && parsed > 0 ? parsed : null

  useEffect(() => {
    // Corre después de que la ventana toma el foco.
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    // Los eventos de la ventana suben hasta la pantalla que la abrió.
    event.stopPropagation()
    if (saving) return
    // Vacío solo sirve para sacar un precio que ya estaba.
    if (amount == null && !priced) {
      setError('Escribí cuánto se pagó.')
      inputRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    const failed = await onSave(lineId, amount)
    if (failed) {
      setSaving(false)
      setError(failed)
      return
    }
    onClose()
  }

  // A cuánto sale el kilo: un cero de más o de menos salta a la vista.
  const hint = amount == null
    ? (priced ? 'Queda sin precio.' : null)
    : kg != null && kg > 0 ? `Sale ${formatARS(Math.round(amount / kg))} el kilo` : null

  return (
    <Modal
      open
      onClose={() => { if (!saving) onClose() }}
      title={priced ? 'Cambiar precio' : 'Cargar precio'}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving}>Guardar</Button>
        </>
      )}
    >
      <form id={formId} className="text-left" onSubmit={event => { void submit(event) }}>
        <p className="break-words text-base font-semibold text-ink">{providerName}</p>
        <p className="text-sm tabular-nums text-muted">
          {[day, pieces, kg != null && kg > 0 ? `${kg.toLocaleString('es-AR')} kg` : null].filter(Boolean).join(' · ')}
        </p>
        <label htmlFor={fieldId} className="mt-4 block text-sm text-muted">Cuánto se pagó en total</label>
        <div className="mt-1 text-xl font-semibold">
          <MoneyField>
            <NumericInput
              ref={inputRef}
              id={fieldId}
              value={raw}
              disabled={saving}
              onChange={value => { setRaw(value); setError(null) }}
              aria-invalid={error != null}
              aria-describedby={hintId}
              placeholder="0"
              className={`h-12 w-full min-w-0 rounded-xl border bg-input px-3 tabular-nums text-ink placeholder:text-subtle focus:outline-none focus-visible:ring-2 !pl-8 ${error ? 'border-danger focus-visible:ring-danger/40' : 'border-line focus-visible:ring-accent/40'}`}
            />
          </MoneyField>
        </div>
        <div id={hintId} className="mt-1.5 min-h-[1.25rem] text-sm tabular-nums">
          {error
            ? <p className="text-danger-ink" role="alert">{error}</p>
            : hint && <p className="text-muted">{hint}</p>}
        </div>
      </form>
    </Modal>
  )
}
