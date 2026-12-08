/**
 * Ficha de un producto al costado del mapa de números.
 * Muestra lo que ya trae la lista del catálogo y los precios de cada local.
 */
import { pluBlockOf } from '@carniceria/shared'
import { Button, ModalCloseButton } from '../ui'
import type { AdminProductRow } from '../../types/hw-api'

export interface PluPanelStoreInfo {
  storeId: string
  storeName: string
  /** undefined = todavía cargando. */
  price: number | null | undefined
  available: boolean | undefined
}

interface PluProductPanelProps {
  product: AdminProductRow
  /** Número con los cambios sin guardar. */
  plu: number | null
  savedPlu: number | null
  categoryLabel: string
  baseProductName?: string | null
  stores: PluPanelStoreInfo[]
  moving: boolean
  onMove: () => void
  onCancelMove: () => void
  onEdit: () => void
  onClose: () => void
}

function fmtPrice(price: number | null | undefined, unit: AdminProductRow['unit']): string {
  if (price === undefined) return 'Cargando…'
  if (price === null) return 'Sin precio'
  if (price === 0) return 'Precio abierto ($0)'
  return `$${price.toLocaleString('es-AR')} ${unit === 'kg' ? 'el kilo' : 'la unidad'}`
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 py-2">
      <dt className="shrink-0 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-sm text-ink" title={value}>{value}</dd>
    </div>
  )
}

export default function PluProductPanel({
  product,
  plu,
  savedPlu,
  categoryLabel,
  baseProductName,
  stores,
  moving,
  onMove,
  onCancelMove,
  onEdit,
  onClose,
}: PluProductPanelProps) {
  const block = plu !== null ? pluBlockOf(plu) : null
  const changed = plu !== savedPlu
  const pack = product.unit === 'unit' && product.purchasePackContents
    ? `${product.purchasePackLabel || 'Cajón'} de ${product.purchasePackContents}`
    : null

  return (
    <aside className="flex h-full min-h-0 flex-col" aria-label={`Ficha de ${product.name}`}>
      <div className="flex items-start gap-2 px-5 pt-4">
        <div className="min-w-0 flex-1">
          <p className="text-3xl font-semibold tabular-nums leading-tight text-ink">
            {plu ?? <span className="text-xl text-muted">Sin número</span>}
          </p>
          <h2 className="mt-1 line-clamp-2 text-lg font-semibold leading-snug text-ink" title={product.name}>
            {product.name}
          </h2>
          <p className="mt-0.5 truncate text-xs text-muted">
            {block ? `Bloque ${block.label}` : 'No se carga en la balanza'}
          </p>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>

      {changed && (
        <p className="mx-5 mt-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
          Cambio sin guardar: antes {savedPlu === null ? 'no tenía número' : `era el ${savedPlu}`}.
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        <dl className="mt-3 divide-y divide-line border-y border-line">
          <Row label="Categoría" value={categoryLabel} />
          <Row label="Se vende" value={product.unit === 'kg' ? 'Por kilo' : 'Por unidad'} />
          {pack && <Row label="Envase del proveedor" value={pack} />}
          {baseProductName && <Row label="Oferta de" value={baseProductName} />}
        </dl>

        <h3 className="mt-4 text-xs font-medium text-muted">{stores.length > 1 ? 'Precio en cada local' : 'Precio'}</h3>
        <ul className="mt-1 divide-y divide-line">
          {stores.map(s => (
            <li key={s.storeId} className="py-2">
              <div className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm text-ink" title={s.storeName}>{s.storeName}</span>
                <span className="shrink-0 text-sm tabular-nums text-ink">{fmtPrice(s.price, product.unit)}</span>
              </div>
              {s.available === false && (
                <p className="text-xs text-muted">Oculto en este local</p>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-2 border-t border-line px-5 py-4">
        {moving ? (
          <>
            <p className="text-sm text-ink">
              Tocá un número libre para moverlo{savedPlu !== null || plu !== null ? ', o otro producto para intercambiarlos' : ''}.
            </p>
            <Button variant="secondary" fullWidth onClick={onCancelMove}>
              No mover
            </Button>
          </>
        ) : (
          <>
            <Button fullWidth onClick={onMove}>
              {plu === null ? 'Darle número' : 'Mover'}
            </Button>
            <Button variant="secondary" fullWidth onClick={onEdit}>
              Editar ficha
            </Button>
          </>
        )}
      </div>
    </aside>
  )
}
