/**
 * Campo «Número de PLU» de la ventana de producto.
 *
 * Mientras se escribe dice si el número está libre o quién lo tiene, y sugiere
 * los primeros libres del bloque de la categoría. Los datos salen de la lista
 * de productos que ya está en pantalla: no hace lecturas nuevas.
 */
import { forwardRef, useId, useMemo } from 'react'
import { PLU_BLOCKS, isValidPlu, pluBlockOf, suggestFreePlus } from '@carniceria/shared'
import { Button } from '../ui'
import type { AdminProductRow } from '../../types/hw-api'

export type PluStatus =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'own'; plu: number }
  | { kind: 'free'; plu: number }
  | { kind: 'taken'; plu: number; ownerName: string }

/** Estado del número escrito, contra los productos activos del catálogo. */
export function pluStatusOf(
  raw: string,
  catalogProducts: readonly Pick<AdminProductRow, 'id' | 'name' | 'pluNumber'>[],
  ownProductId?: string,
  ownPlu?: number | null,
): PluStatus {
  if (raw === '') return { kind: 'empty' }
  const plu = Number(raw)
  if (!Number.isInteger(plu) || !isValidPlu(plu)) return { kind: 'invalid' }
  if (ownPlu === plu) return { kind: 'own', plu }
  const owner = catalogProducts.find(p => p.pluNumber === plu && p.id !== ownProductId)
  return owner ? { kind: 'taken', plu, ownerName: owner.name } : { kind: 'free', plu }
}

interface PluFieldProps {
  value: string
  onChange: (value: string) => void
  category: AdminProductRow['category']
  /** Productos activos del catálogo. Sin lista, el campo funciona como antes (sin avisos). */
  catalogProducts?: readonly AdminProductRow[]
  /** Producto que se está editando (su propio número no cuenta como ocupado). */
  ownProductId?: string
  ownPlu?: number | null
  /** Error al guardar: borde rojo y explicación debajo. */
  error?: string | null
  /** Abre el mapa de números para elegir uno libre. */
  onOpenMap?: () => void
  className: string
}

const PluField = forwardRef<HTMLInputElement, PluFieldProps>(function PluField(
  { value, onChange, category, catalogProducts, ownProductId, ownPlu, error, onOpenMap, className },
  ref,
) {
  const statusId = useId()
  const hasCatalog = catalogProducts !== undefined
  const status = useMemo(
    () => pluStatusOf(value, catalogProducts ?? [], ownProductId, ownPlu),
    [value, catalogProducts, ownProductId, ownPlu],
  )
  const suggestions = useMemo(() => {
    if (!catalogProducts) return []
    const occupied = new Set<number>()
    for (const p of catalogProducts) {
      if (p.pluNumber != null && p.id !== ownProductId) occupied.add(p.pluNumber)
    }
    return suggestFreePlus(category, occupied)
  }, [catalogProducts, category, ownProductId])
  const suggestBlock = PLU_BLOCKS.find(b => b.suggestFor === category)
  const showSuggestions = hasCatalog
    && suggestions.length > 0
    && (status.kind === 'empty' || status.kind === 'invalid' || status.kind === 'taken')

  const blockLabel = status.kind === 'free' || status.kind === 'own'
    ? pluBlockOf(status.plu)?.label
    : undefined

  let message: { text: string; tone: 'muted' | 'success' | 'danger' } | null = null
  if (error) {
    message = { text: error, tone: 'danger' }
  } else if (status.kind === 'invalid') {
    message = { text: 'Tiene que ser un número del 1 al 999.', tone: 'danger' }
  } else if (hasCatalog) {
    if (status.kind === 'empty') message = { text: 'Sin número: no se carga en la balanza.', tone: 'muted' }
    else if (status.kind === 'own') message = { text: `Es su número actual${blockLabel ? ` · ${blockLabel}` : ''}.`, tone: 'muted' }
    else if (status.kind === 'free') message = { text: `Libre${blockLabel ? ` · ${blockLabel}` : ''}`, tone: 'success' }
    else message = { text: `Ocupado por ${status.ownerName}`, tone: 'danger' }
  }

  const invalid = Boolean(error) || status.kind === 'invalid' || (hasCatalog && status.kind === 'taken')
  const toneClass = message?.tone === 'danger'
    ? 'text-danger'
    : message?.tone === 'success'
      ? 'text-success-ink'
      : 'text-subtle'

  return (
    <div>
      <label className="mb-1 block text-xs text-muted" htmlFor={`${statusId}-input`}>
        Número de PLU (1–999, opcional)
      </label>
      <div className="flex min-w-0 gap-2">
        <input
          ref={ref}
          id={`${statusId}-input`}
          type="text"
          inputMode="numeric"
          value={value}
          onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 3))}
          aria-invalid={invalid || undefined}
          aria-describedby={message ? statusId : undefined}
          className={`${className} min-w-0 flex-1 ${invalid ? '!border-danger' : ''}`}
          placeholder="Sin asignar"
        />
        {onOpenMap && (
          <Button variant="secondary" className="shrink-0" onClick={onOpenMap}>
            Ver números
          </Button>
        )}
      </div>
      {message && (
        <p id={statusId} className={`mt-1 truncate text-xs ${toneClass}`} title={message.text}>
          {message.text}
        </p>
      )}
      {showSuggestions && suggestBlock && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">Libres en {suggestBlock.label}:</span>
          {suggestions.map(n => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(String(n))}
              aria-label={`Usar el ${n}`}
              className="rounded-md border border-line-strong bg-panel px-2 py-0.5 text-xs tabular-nums text-ink transition-colors hover:bg-hover"
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  )
})

export default PluField
