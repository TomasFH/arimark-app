/**
 * Precio de una sola venta: un PLU con lista en 0 (precio especial) o un
 * ticket sin PLU al que se le eligió el producto. En los dos casos el código
 * trae solo el importe, y con este precio salen los kilos.
 * No escribe el catálogo. Cerrar no agrega la línea.
 */

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { floorTicketPesos, searchProductsByQuery } from '@carniceria/shared'
import NumericInput from './NumericInput'
import { Button, Modal } from './ui'
import { buildItemFromBarcode } from '../lib/barcodeItem'
import { formatARS, formatKg } from '../lib/datetime'
import { formatIntegerWithDots, parseNumericInput } from '../lib/numericInput'
import { useCloseAfterBlur } from '../lib/useCloseAfterBlur'
import type { ProductRow } from '../types/hw-api'

interface Props {
  product: ProductRow
  /** Importe del ticket, en pesos. */
  ticketTotal: number
  /** Cortes de la lista. Elegir uno no cambia el peso. */
  cuts?: ProductRow[]
  onConfirm: (unitPrice: number, cut?: ProductRow | null) => void
  onClose: () => void
  /** Precio ya escrito (el de lista): si coincide con el del papel, alcanza con Enter. */
  initialPrice?: number | null
}

function kilosUsables(weightKg: number): boolean {
  return Math.round(weightKg * 1000) / 1000 > 0
}

export default function OpenPriceModal({ product, ticketTotal, cuts = [], onConfirm, onClose, initialPrice }: Props) {
  const [priceRaw, setPriceRaw] = useState(() => (
    initialPrice != null && initialPrice > 0 ? formatIntegerWithDots(String(Math.round(initialPrice))) : ''
  ))
  const [cut, setCut] = useState<ProductRow | null>(null)
  const [cutQuery, setCutQuery] = useState('')
  const [cutOpen, setCutOpen] = useState(false)
  const closeAfterBlur = useCloseAfterBlur()
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const perUnit = product.unit === 'unit'
  const priceLabel = perUnit ? 'Precio por unidad ($)' : 'Precio por kilo ($)'

  useEffect(() => {
    // Con el precio de lista puesto, queda todo marcado: escribir lo reemplaza.
    const timer = window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const typed = parseNumericInput(priceRaw)
  const preview = typed != null && typed > 0
    ? buildItemFromBarcode(product.pluNumber, ticketTotal, product, typed)
    : null
  const detail = preview == null
    ? ''
    : preview.unit === 'unit'
      ? `${Math.round(preview.weightKg)} u. × ${formatARS(preview.unitPrice)}/u.`
      : `${formatKg(preview.weightKg)} @ ${formatARS(preview.unitPrice)}/kg`

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (typed == null || typed <= 0) {
      setError('Ingresá un precio entero mayor a cero.')
      inputRef.current?.focus()
      return
    }
    const item = buildItemFromBarcode(product.pluNumber, ticketTotal, product, typed)
    if (product.unit === 'kg' && !kilosUsables(item.weightKg)) {
      setError('Ese precio no deja kilos en el ticket. Ingresá un precio menor.')
      inputRef.current?.focus()
      return
    }
    setError('')
    onConfirm(typed, cut)
  }

  const cutMatches = searchProductsByQuery(
    cuts.filter(row => row.id !== product.id && row.unit === 'kg' && row.price != null && row.price > 0),
    cutQuery,
    { nameOf: row => row.name, pluOf: row => row.pluNumber },
  ).slice(0, 8)

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Precio de esta venta"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="open-price-form">
            Agregar
          </Button>
        </>
      )}
    >
      <form id="open-price-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-ink" title={product.name}>
            {product.name}
          </p>
          <p className="mt-1 text-xs text-muted">Vale solo para este ticket.</p>
        </div>

        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted">Total del ticket</span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">
            {formatARS(floorTicketPesos(ticketTotal))}
          </span>
        </div>

        <div>
          <label htmlFor={inputId} className="mb-1 block text-xs text-muted">
            {priceLabel}
          </label>
          <NumericInput
            id={inputId}
            ref={inputRef}
            value={priceRaw}
            onChange={value => {
              setPriceRaw(value)
              setError('')
            }}
            autoComplete="off"
            placeholder=""
            className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
          />
          {error && (
            <p className="mt-1.5 text-xs text-danger" role="alert">
              {error}
            </p>
          )}
        </div>

        {!perUnit && cuts.length > 0 && (
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-muted" htmlFor={`${inputId}-cut`}>
              Corte (opcional)
            </label>
            {cut ? (
              <div className="flex min-w-0 items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-sm text-ink" title={cut.name}>{cut.name}</p>
                <button
                  type="button"
                  className="shrink-0 text-xs text-muted hover:text-ink"
                  onClick={() => { setCut(null); setCutQuery('') }}
                >
                  Quitar
                </button>
              </div>
            ) : (
              <div className="relative">
                <input
                  id={`${inputId}-cut`}
                  type="text"
                  value={cutQuery}
                  maxLength={40}
                  autoComplete="off"
                  placeholder="Vacío, asado…"
                  onChange={event => { setCutQuery(event.target.value); setCutOpen(true) }}
                  onFocus={() => setCutOpen(true)}
                  onBlur={() => closeAfterBlur(() => setCutOpen(false))}
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                />
                {cutOpen && cutMatches.length > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-line bg-panel">
                    {cutMatches.map(row => (
                      <li key={row.id}>
                        <button
                          type="button"
                          className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left hover:bg-hover"
                          onMouseDown={() => { setCut(row); setCutQuery(''); setCutOpen(false) }}
                        >
                          <span className="min-w-0 flex-1 truncate text-sm text-ink" title={row.name}>{row.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {preview && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5">
            <p className="min-w-0 truncate text-xs text-muted" title={detail}>
              {detail}
            </p>
            <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">
              {formatARS(preview.subtotal)}
            </p>
          </div>
        )}
      </form>
    </Modal>
  )
}
