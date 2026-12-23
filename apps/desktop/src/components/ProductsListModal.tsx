/**
 * Catálogo en overlay sobre el POS: misma tabla compacta de consulta,
 * con alta/edición/precio/disponibilidad y carga a la balanza.
 * El carrito del turno no se pierde (el CashierScreen sigue montado).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AdminProductRow, StoreRow } from '../types/hw-api'
import { catalogPendingGap, catalogPendingLabel, compareWithCatalogPending } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'
import { useAvailabilityToggle } from '../lib/useAvailabilityToggle'
import CatalogToggle from './CatalogToggle'
import KretzSyncModal from './KretzSyncModal'
import { ModalCloseButton, ModalLayer } from './ui'
import {
  ProductFormModal,
  PriceModal,
  PriceHistoryModal,
} from '../routes/AdminScreen'

type SortKey = 'pluNumber' | 'name' | 'category' | 'price' | 'available'

const CATEGORY_LABELS: Record<string, string> = {
  beef_cut: 'Vacuno',
  poultry:  'Pollo/Aves',
  pork:     'Cerdo',
  other:    'Otros',
  bags:     'Bolsas',
}

const UNIT_LABELS: Record<string, string> = {
  kg:   'por kg',
  unit: 'por unidad',
}

function ProductsListColgroup() {
  return (
    <colgroup>
      <col className="w-14" />
      <col />
      <col className="w-24" />
      <col className="w-24" />
      <col className="w-20" />
      <col className="w-16" />
      <col className="w-16" />
    </colgroup>
  )
}

interface Props {
  storeId: string
  storeName?: string | null
  onClose: () => void
  /** Lleva a la pantalla completa del Catálogo (precios en tanda y mapa de números). */
  onOpenFullCatalog?: () => void
}

export default function ProductsListModal({ storeId, storeName, onClose, onOpenFullCatalog }: Props) {
  const [products, setProducts] = useState<AdminProductRow[]>([])
  const [stores, setStores] = useState<StoreRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('pluNumber')
  const [sortAsc, setSortAsc] = useState(true)
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  const [editProduct, setEditProduct] = useState<AdminProductRow | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [priceProduct, setPriceProduct] = useState<AdminProductRow | null>(null)
  const [historyProduct, setHistoryProduct] = useState<AdminProductRow | null>(null)
  const [showSync, setShowSync] = useState(false)

  const { toggleAvailability, isAvailabilityPending, hasAvailabilityPending } = useAvailabilityToggle(
    storeId,
    setProducts,
    msg => setError(msg ?? ''),
  )

  const loadProducts = useCallback(async (opts?: { silent?: boolean }) => {
    if (!storeId) return
    if (opts?.silent && hasAvailabilityPending()) return
    if (!opts?.silent) setLoading(true)
    const r = await window.hw.getAllProducts(storeId)
    if (r.ok) {
      setProducts(r.data)
      if (!opts?.silent) setError('')
    } else if (!opts?.silent) {
      setError(r.error)
    }
    if (!opts?.silent) setLoading(false)
  }, [storeId, hasAvailabilityPending])

  useEffect(() => {
    void loadProducts()
    window.hw.getStores().then(r => {
      if (!r.ok) {
        setStores([{ id: storeId, name: storeName || 'Este local' }])
        return
      }
      const own = r.data.filter(s => s.id === storeId)
      setStores(own.length > 0 ? own : [{ id: storeId, name: storeName || 'Este local' }])
    })
    setTimeout(() => searchRef.current?.focus(), 50)
  }, [loadProducts, storeId, storeName])

  useEffect(() => {
    const unsub = window.hw.onCatalogSyncUpdated?.((payload?: { storeId?: string }) => {
      if (payload?.storeId && payload.storeId !== storeId) return
      void loadProducts({ silent: true })
    })
    return () => { unsub?.() }
  }, [storeId, loadProducts])

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortAsc(prev => !prev)
    else { setSortKey(key); setSortAsc(true) }
  }

  const filtered = products.filter(p => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      p.name.toLowerCase().includes(q) ||
      String(p.pluNumber ?? '').startsWith(q) ||
      (CATEGORY_LABELS[p.category] ?? '').toLowerCase().includes(q)
    )
  })

  const sorted = [...filtered].sort((a, b) => compareWithCatalogPending(
    a,
    b,
    row => catalogPendingGap(row),
    (left, right) => {
      let cmp = 0
      if (sortKey === 'pluNumber') cmp = (left.pluNumber ?? 0) - (right.pluNumber ?? 0)
      else if (sortKey === 'name') cmp = left.name.localeCompare(right.name, 'es-AR')
      else if (sortKey === 'category') cmp = left.category.localeCompare(right.category)
      else if (sortKey === 'price') cmp = (left.price ?? 0) - (right.price ?? 0)
      else if (sortKey === 'available') cmp = Number(left.available) - Number(right.available)
      return sortAsc ? cmp : -cmp
    },
  ))

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <span className="text-subtle ml-1">↕</span>
    return <span className="text-accent ml-1">{sortAsc ? '↑' : '↓'}</span>
  }

  const formStores = stores.length > 0 ? stores : [{ id: storeId, name: storeName || 'Este local' }]

  return (
    <ModalLayer
      onClose={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
    >
      <div className="flex flex-col bg-panel border border-line rounded-xl shadow-2xl w-full max-w-4xl max-h-[80vh]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-ink">Catálogo de productos</h2>
            <p className="text-2xs text-muted mt-0.5 truncate" title={storeName ?? undefined}>
              {sorted.length} producto{sorted.length !== 1 ? 's' : ''}
              {storeName ? ` · ${storeName}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenFullCatalog && (
              <button
                type="button"
                onClick={onOpenFullCatalog}
                title="Subir o bajar varios precios de una vez y ordenar los números de PLU"
                className="rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-hover"
              >
                Editar precios y números
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSync(true)}
              className="rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-hover"
            >
              Cargar en balanza
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)]"
            >
              + Nuevo producto
            </button>
            <ModalCloseButton onClick={onClose} />
          </div>
        </div>

        <div className="px-5 py-2 border-b border-line">
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar por nombre, PLU o categoría…"
            className="w-full rounded-md border border-line bg-input px-3 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
          />
        </div>

        {error && (
          <div className="mx-5 mt-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
          {loading && (
            <p className="py-8 text-center text-xs text-muted">Cargando catálogo…</p>
          )}
          {!loading && sorted.length === 0 && (
            <p className="py-8 text-center text-xs text-muted">
              {search ? 'Sin resultados para esa búsqueda.' : 'No hay productos cargados.'}
            </p>
          )}
          {!loading && sorted.length > 0 && (
            <>
              <div className="shrink-0 [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
                  <ProductsListColgroup />
                  <thead>
                    <tr>
                      <th
                        className="bg-panel px-5 py-2 text-left font-semibold text-muted cursor-pointer hover:text-ink select-none shadow-[0_1px_0_0] shadow-[var(--border)]"
                        onClick={() => handleSort('pluNumber')}
                      >
                        PLU <SortIcon col="pluNumber" />
                      </th>
                      <th
                        className="bg-panel px-3 py-2 text-left font-semibold text-muted cursor-pointer hover:text-ink select-none shadow-[0_1px_0_0] shadow-[var(--border)]"
                        onClick={() => handleSort('name')}
                      >
                        Producto <SortIcon col="name" />
                      </th>
                      <th
                        className="bg-panel px-3 py-2 text-right font-semibold text-muted cursor-pointer hover:text-ink select-none shadow-[0_1px_0_0] shadow-[var(--border)]"
                        onClick={() => handleSort('price')}
                      >
                        Precio <SortIcon col="price" />
                      </th>
                      <th
                        className="bg-panel px-3 py-2 text-left font-semibold text-muted cursor-pointer hover:text-ink select-none shadow-[0_1px_0_0] shadow-[var(--border)]"
                        onClick={() => handleSort('category')}
                      >
                        Cat. <SortIcon col="category" />
                      </th>
                      <th className="bg-panel px-3 py-2 text-right font-semibold text-muted shadow-[0_1px_0_0] shadow-[var(--border)]">
                        Unidad
                      </th>
                      <th
                        className="bg-panel px-2 py-2 text-center font-semibold text-muted cursor-pointer hover:text-ink select-none shadow-[0_1px_0_0] shadow-[var(--border)]"
                        onClick={() => handleSort('available')}
                      >
                        Disp. <SortIcon col="available" />
                      </th>
                      <th className="bg-panel px-3 py-2 shadow-[0_1px_0_0] shadow-[var(--border)]" />
                    </tr>
                  </thead>
                </table>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
                  <ProductsListColgroup />
                  <tbody>
                    {sorted.map((p, i) => {
                      const rowBg = i % 2 === 0
                        ? 'bg-panel group-hover:bg-hover'
                        : 'bg-app group-hover:bg-hover'
                      return (
                        <tr key={p.id} className="group">
                          <td className={`border-t border-line px-5 py-2 font-bold text-accent tabular-nums ${rowBg}`}>
                            {p.pluNumber ?? <span className="text-subtle font-normal">—</span>}
                          </td>
                          <td className={`min-w-0 border-t border-line px-3 py-2 text-ink ${rowBg}`}>
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
                              {catalogPendingLabel(catalogPendingGap(p)) && (
                                <span
                                  className="shrink-0 text-2xs text-subtle"
                                  title={catalogPendingLabel(catalogPendingGap(p)) ?? undefined}
                                >
                                  {catalogPendingLabel(catalogPendingGap(p))}
                                </span>
                              )}
                            </span>
                          </td>
                          <td className={`border-t border-line px-3 py-2 text-right ${rowBg}`}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setPriceProduct(p)}
                                className="tabular-nums text-ink"
                                title="Cambiar precio"
                              >
                                {p.price != null ? formatARS(p.price) : <span className="text-muted font-normal">—</span>}
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistoryProduct(p)}
                                className="text-subtle hover:text-ink"
                                title="Ver historial de precios"
                              >
                                ↓
                              </button>
                            </div>
                          </td>
                          <td className={`border-t border-line px-3 py-2 text-muted ${rowBg}`}>{CATEGORY_LABELS[p.category] ?? p.category}</td>
                          <td className={`border-t border-line px-3 py-2 text-right text-muted ${rowBg}`}>{UNIT_LABELS[p.unit] ?? p.unit}</td>
                          <td className={`border-t border-line px-2 py-2 text-center ${rowBg}`}>
                            <CatalogToggle
                              checked={p.available}
                              disabled={isAvailabilityPending(p.id)}
                              onChange={() => void toggleAvailability(p)}
                            />
                          </td>
                          <td className={`border-t border-line px-3 py-2 text-right ${rowBg}`}>
                            <button
                              type="button"
                              onClick={() => setEditProduct(p)}
                              className="rounded px-1.5 py-0.5 text-2xs text-ink hover:bg-hover hover:text-ink"
                            >
                              Editar
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-line px-5 py-2">
          <p className="text-2xs text-subtle">
            Los cambios de precio aplican al próximo ítem del ticket, no a lo que ya está cargado.
            Tras actualizar precios, usá «Cargar en balanza» en esta misma pantalla.
          </p>
        </div>
      </div>

      {showCreate && (
        <ProductFormModal
          storeId={storeId}
          stores={formStores}
          catalogProducts={products}
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); void loadProducts({ silent: true }) }}
        />
      )}
      {editProduct && (
        <ProductFormModal
          storeId={storeId}
          stores={formStores}
          catalogProducts={products}
          product={editProduct}
          onClose={() => setEditProduct(null)}
          onSaved={() => { setEditProduct(null); void loadProducts({ silent: true }) }}
        />
      )}
      {priceProduct && (
        <PriceModal
          product={priceProduct}
          storeId={storeId}
          onClose={() => setPriceProduct(null)}
          onSaved={() => { setPriceProduct(null); void loadProducts({ silent: true }) }}
        />
      )}
      {historyProduct && (
        <PriceHistoryModal
          product={historyProduct}
          storeId={storeId}
          onClose={() => setHistoryProduct(null)}
        />
      )}
      {showSync && (
        <KretzSyncModal
          storeId={storeId}
          store={formStores.find(s => s.id === storeId)}
          onClose={() => setShowSync(false)}
        />
      )}
    </ModalLayer>
  )
}
