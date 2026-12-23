/**
 * Mapa de números PLU (1 a 999), agrupado en los bloques fijos del catálogo.
 *
 * Solo dibuja: qué número tiene cada producto llega en `assignment` y lo que pasa
 * al tocar un casillero lo decide quien lo usa (Catálogo para mover e intercambiar,
 * ventana de producto para elegir un número libre).
 */
import { useMemo, useState } from 'react'
import {
  PLU_BLOCKS,
  blockUsage,
  buildBlockLayout,
  parsePluQuery,
  pluBlockOf,
} from '@carniceria/shared'
import type { PluAssignment, PluBlock, PluLayoutItem } from '@carniceria/shared'
import { Button } from '../ui'
import type { AdminProductRow } from '../../types/hw-api'

/**
 * none: tocar un producto lo selecciona; los libres solo informan.
 * move: hay un producto «en mano»; un libre lo mueve y otro producto los intercambia.
 * pick: se elige un número libre (ventana de producto).
 */
export type PluMapTargetMode = 'none' | 'move' | 'pick'

interface PluMapProps {
  products: readonly AdminProductRow[]
  /** productId → número, con los cambios sin guardar ya aplicados. */
  assignment: PluAssignment
  /** Números guardados, para marcar los que cambiaron. */
  baseAssignment?: PluAssignment
  /** Texto del buscador: un número lleva a ese número; un texto resalta productos. */
  query: string
  selectedId?: string | null
  targetMode: PluMapTargetMode
  /** Producto que se está moviendo (modo move) o editando (modo pick). */
  activeId?: string | null
  onNumberClick?: (plu: number) => void
  onProductClick?: (productId: string) => void
  /** Franja «Sin número (N)» arriba del mapa. */
  showUnnumbered?: boolean
  /** Bloque que arranca abierto (p. ej. el de la categoría del producto). */
  initialOpenBlockId?: string | null
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const TILE_BASE =
  'flex h-[calc(4rem*var(--letter))] min-w-0 flex-col justify-center rounded-lg border px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-accent'

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M7.5 4.5 13 10l-5.5 5.5" />
    </svg>
  )
}

export default function PluMap({
  products,
  assignment,
  baseAssignment,
  query,
  selectedId,
  targetMode,
  activeId,
  onNumberClick,
  onProductClick,
  showUnnumbered = true,
  initialOpenBlockId = null,
}: PluMapProps) {
  const [openBlocks, setOpenBlocks] = useState<Set<string>>(
    () => new Set(initialOpenBlockId ? [initialOpenBlockId] : []),
  )
  const [expandedRuns, setExpandedRuns] = useState<Set<number>>(new Set())

  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products])

  const ownerByPlu = useMemo(() => {
    const map = new Map<number, string>()
    for (const [productId, plu] of assignment) {
      if (plu !== null && byId.has(productId)) map.set(plu, productId)
    }
    return map
  }, [assignment, byId])
  const occupied = useMemo(() => new Set(ownerByPlu.keys()), [ownerByPlu])

  const unnumbered = useMemo(
    () => products
      .filter(p => (assignment.get(p.id) ?? null) === null)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [products, assignment],
  )

  const focusNumber = parsePluQuery(query)
  const textQuery = focusNumber === null ? normalize(query.trim()) : ''
  const matches = useMemo(() => {
    if (!textQuery) return null
    return new Set(products.filter(p => normalize(p.name).includes(textQuery)).map(p => p.id))
  }, [products, textQuery])

  function isBlockOpen(block: PluBlock): boolean {
    if (openBlocks.has(block.id)) return true
    if (focusNumber !== null && focusNumber >= block.from && focusNumber <= block.to) return true
    if (matches && matches.size > 0) {
      for (const [plu, productId] of ownerByPlu) {
        if (plu >= block.from && plu <= block.to && matches.has(productId)) return true
      }
    }
    return false
  }

  function toggleBlock(id: string) {
    setOpenBlocks(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleRun(runStart: number) {
    setExpandedRuns(prev => {
      const next = new Set(prev)
      if (next.has(runStart)) next.delete(runStart)
      else next.add(runStart)
      return next
    })
  }

  const activeName = activeId ? byId.get(activeId)?.name : undefined
  const freeIsTarget = targetMode !== 'none'
  const productIsTarget = targetMode === 'move'

  // ---- Casilleros ----

  function renderProductTile(productId: string, plu: number) {
    const product = byId.get(productId)
    if (!product) return null
    const before = baseAssignment?.get(productId) ?? null
    const changed = baseAssignment !== undefined && before !== plu
    const isSelected = selectedId === productId
    const isActive = activeId === productId
    const dimmed = matches !== null && !matches.has(productId)
    const isMatch = matches !== null && matches.has(productId)
    const swapTarget = productIsTarget && !isActive
    const pickOwn = targetMode === 'pick' && isActive
    const clickable = targetMode === 'none' || swapTarget || pickOwn

    let tone = 'border-line bg-raised hover:bg-hover'
    if (changed) tone = 'border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-warning-soft hover:brightness-[0.98]'
    if (isSelected || isActive) tone = 'border-line-accent bg-accent-soft'
    if (swapTarget) tone = `${tone} border-dashed hover:border-line-accent`

    const label = targetMode === 'move' && !isActive
      ? `${plu} · ${product.name}: intercambiar con ${activeName ?? 'el producto elegido'}`
      : targetMode === 'pick'
        ? (isActive ? `${plu}: su número actual` : `${plu}: ocupado por ${product.name}`)
        : `${plu} · ${product.name}`

    return (
      <button
        key={`p-${plu}`}
        type="button"
        data-plu={plu}
        onClick={() => {
          if (targetMode === 'pick') { if (pickOwn) onNumberClick?.(plu); return }
          onProductClick?.(productId)
        }}
        disabled={!clickable}
        aria-label={label}
        aria-pressed={targetMode === 'none' ? isSelected : undefined}
        title={product.name}
        className={`${TILE_BASE} ${tone} ${dimmed ? 'opacity-40' : ''} ${isMatch ? 'ring-2 ring-line-accent' : ''} disabled:cursor-default disabled:hover:bg-raised`}
      >
        <span className="flex items-baseline gap-1.5 text-xs tabular-nums">
          <span className="font-semibold text-ink">{plu}</span>
          {changed && (
            <span className="text-warning">{before === null ? 'antes sin número' : `antes ${before}`}</span>
          )}
          {pickOwn && <span className="text-muted">su número</span>}
        </span>
        <span className="truncate text-sm font-medium text-ink">{product.name}</span>
      </button>
    )
  }

  function renderFreeTile(plu: number) {
    const isFocus = focusNumber === plu
    const hint = targetMode === 'move' ? 'Mover acá' : targetMode === 'pick' ? 'Elegir' : 'libre'
    return (
      <button
        key={`f-${plu}`}
        type="button"
        data-plu={plu}
        disabled={!freeIsTarget}
        onClick={() => onNumberClick?.(plu)}
        aria-label={freeIsTarget ? `${plu} libre: ${hint.toLowerCase()}` : `${plu} libre`}
        className={`${TILE_BASE} border-dashed ${
          freeIsTarget
            ? 'border-line-strong bg-panel hover:border-line-accent hover:bg-accent-soft'
            : 'border-line bg-panel'
        } ${isFocus ? 'ring-2 ring-line-accent' : ''} ${matches ? 'opacity-40' : ''} disabled:cursor-default`}
      >
        <span className="text-xs font-semibold tabular-nums text-muted">{plu}</span>
        <span className={`text-sm ${freeIsTarget ? 'font-medium text-ink' : 'text-subtle'}`}>{hint}</span>
      </button>
    )
  }

  function renderItem(item: PluLayoutItem) {
    switch (item.kind) {
      case 'used': {
        const productId = ownerByPlu.get(item.plu)
        return productId ? renderProductTile(productId, item.plu) : null
      }
      case 'free':
        return renderFreeTile(item.plu)
      case 'run':
        return (
          <button
            key={`r-${item.from}`}
            type="button"
            disabled={!item.expandable}
            onClick={() => toggleRun(item.from)}
            aria-label={`Del ${item.from} al ${item.to}: ${item.count} libres${item.expandable ? '. Tocá para verlos uno por uno' : ''}`}
            className={`${TILE_BASE} col-span-2 border-dashed border-line bg-panel ${
              item.expandable ? 'hover:border-line-strong hover:bg-hover' : 'cursor-default'
            } ${matches ? 'opacity-40' : ''}`}
          >
            <span className="text-xs font-semibold tabular-nums text-muted">
              {item.from} a {item.to}
            </span>
            <span className="truncate text-sm text-subtle">
              {item.count} libres · {item.expandable ? 'tocá para verlos' : 'buscá el número arriba'}
            </span>
          </button>
        )
      case 'collapse':
        return (
          <button
            key={`c-${item.runStart}`}
            type="button"
            onClick={() => toggleRun(item.runStart)}
            className={`${TILE_BASE} items-start border-transparent bg-transparent text-sm text-muted hover:bg-hover hover:text-ink`}
          >
            Plegar {item.from} a {item.to}
          </button>
        )
    }
  }

  // ---- Lo que dice el buscador ----

  let searchLine: { text: string; tone: 'ink' | 'muted' } | null = null
  if (focusNumber !== null) {
    const owner = ownerByPlu.get(focusNumber)
    const block = pluBlockOf(focusNumber)
    searchLine = owner
      ? { text: `El ${focusNumber} lo tiene ${byId.get(owner)?.name ?? 'otro producto'}.`, tone: 'ink' }
      : { text: `El ${focusNumber} está libre${block ? ` · ${block.label}` : ''}.`, tone: 'ink' }
  } else if (matches !== null) {
    searchLine = matches.size === 0
      ? { text: 'Ningún producto tiene ese nombre.', tone: 'muted' }
      : { text: matches.size === 1 ? '1 producto resaltado.' : `${matches.size} productos resaltados.`, tone: 'muted' }
  } else if (query.trim() !== '') {
    searchLine = { text: 'Para ir a un número, escribí del 1 al 999.', tone: 'muted' }
  }
  const focusFree = focusNumber !== null && !ownerByPlu.has(focusNumber)

  return (
    <div className="space-y-3">
      {searchLine && (
        <div className="flex min-h-10 flex-wrap items-center gap-3 rounded-lg border border-line bg-raised px-4 py-2" role="status">
          <p className={`min-w-0 flex-1 truncate text-sm ${searchLine.tone === 'ink' ? 'text-ink' : 'text-muted'}`} title={searchLine.text}>
            {searchLine.text}
          </p>
          {focusFree && freeIsTarget && focusNumber !== null && (
            <Button size="sm" onClick={() => onNumberClick?.(focusNumber)}>
              {targetMode === 'move' && activeName ? `Mover ${activeName} al ${focusNumber}` : `Elegir el ${focusNumber}`}
            </Button>
          )}
        </div>
      )}

      {showUnnumbered && unnumbered.length > 0 && (
        <section className="rounded-xl border border-line bg-panel" aria-label="Productos sin número">
          <h3 className="px-4 pt-3 text-sm font-semibold text-ink">
            Sin número <span className="font-normal text-muted tabular-nums">({unnumbered.length})</span>
          </h3>
          <p className="px-4 text-xs text-muted">No se cargan en la balanza hasta que tengan número.</p>
          <div className="flex flex-wrap gap-2 p-4 pt-2">
            {unnumbered.map(p => {
              const isSelected = selectedId === p.id || activeId === p.id
              const dimmed = matches !== null && !matches.has(p.id)
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={targetMode !== 'none'}
                  onClick={() => onProductClick?.(p.id)}
                  aria-pressed={targetMode === 'none' ? isSelected : undefined}
                  title={p.name}
                  className={`h-10 max-w-[calc(16rem*var(--letter))] truncate rounded-lg border px-3 text-sm font-medium text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-accent disabled:cursor-default ${
                    isSelected ? 'border-line-accent bg-accent-soft' : 'border-line bg-raised hover:bg-hover'
                  } ${dimmed ? 'opacity-40' : ''}`}
                >
                  {p.name}
                </button>
              )
            })}
          </div>
        </section>
      )}

      <div className="space-y-2">
        {PLU_BLOCKS.map(block => {
          const open = isBlockOpen(block)
          const usage = blockUsage(block, occupied)
          const panelId = `plu-block-${block.id}`
          return (
            <section key={block.id} className="overflow-hidden rounded-xl border border-line bg-panel">
              <h3>
                <button
                  type="button"
                  onClick={() => toggleBlock(block.id)}
                  aria-expanded={open}
                  aria-controls={panelId}
                  className="flex h-[calc(3.5rem*var(--letter))] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-accent"
                >
                  <Chevron open={open} />
                  <span className="min-w-0 truncate text-sm font-semibold text-ink">{block.label}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{block.from} a {block.to}</span>
                  <span className="ml-auto shrink-0 text-xs tabular-nums text-muted">
                    <span className="text-ink">{usage.used} en uso</span> · {usage.free} libres
                  </span>
                </button>
              </h3>
              {open && (
                <div
                  id={panelId}
                  className="grid grid-cols-[repeat(auto-fill,minmax(calc(9.5rem*var(--letter)),1fr))] gap-2 border-t border-line p-3"
                >
                  {buildBlockLayout(block, occupied, { expandedRuns, focus: focusNumber }).map(renderItem)}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
