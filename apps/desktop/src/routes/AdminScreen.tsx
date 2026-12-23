/**
 * Panel de catálogo de productos.
 *
 * Admin: todos los locales, KRETZ, versiones, retiro global.
 * Cajera: solo su local (precio, visibilidad, KRETZ); puede crear/editar ficha.
 * Versiones y retiro global: solo admin.
 */
import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import {
  KRETZ_MAX_PRICE,
  PRICE_ADJUST_SKIP_LABELS,
  catalogPendingGap,
  catalogPendingLabel,
  compareWithCatalogPending,
  diffPluAssignments,
  movePlu,
  multiKgPackSize,
  planPriceAdjustment,
} from '@carniceria/shared'
import type { PriceAdjustment, PriceAdjustSkipReason } from '@carniceria/shared'
import NumericInput from '../components/NumericInput'
import KretzSyncModal from '../components/KretzSyncModal'
import BulkPriceBar from '../components/catalog/BulkPriceBar'
import PluField, { pluStatusOf } from '../components/catalog/PluField'
import PluMap from '../components/catalog/PluMap'
import PluPickerModal from '../components/catalog/PluPickerModal'
import PluProductPanel from '../components/catalog/PluProductPanel'
import type { PluPanelStoreInfo } from '../components/catalog/PluProductPanel'
import PluMovesConfirmModal from '../components/catalog/PluMovesConfirmModal'
import CatalogToggle from '../components/CatalogToggle'
import { ActionMenu, Button, Modal, ModalCloseButton } from '../components/ui'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import { parseNumericInput, formatNumericInputValue } from '../lib/numericInput'
import { useAvailabilityToggle } from '../lib/useAvailabilityToggle'
import type {
  AdminProductRow,
  StoreRow,
  CreateProductPayload,
  UpdateProductPayload,
  PriceHistoryRow,
  SessionInfo,
  CatalogRevisionRow,
  CatalogAuditRow,
  CatalogAuditAction,
} from '../types/hw-api'

const CATEGORIES: { value: AdminProductRow['category']; label: string }[] = [
  { value: 'beef_cut', label: 'Vacuno' },
  { value: 'poultry',  label: 'Aves' },
  { value: 'pork',     label: 'Cerdo' },
  { value: 'other',    label: 'Otros' },
  { value: 'bags',     label: 'Bolsas' },
]

const CATEGORY_LABELS: Record<AdminProductRow['category'], string> = {
  beef_cut: 'Vacuno',
  poultry:  'Aves',
  pork:     'Cerdo',
  other:    'Otros',
  bags:     'Bolsas',
}

function fmtARS(n: number) {
  return `$${n.toLocaleString('es-AR')}`
}

function CatalogColgroup({ bulk = false }: { bulk?: boolean }) {
  return (
    <colgroup>
      {bulk && <col className="w-12" />}
      <col className="w-16" />
      <col />
      <col className="w-24" />
      <col className="w-20" />
      <col className={bulk ? 'w-52' : 'w-28'} />
      <col className="w-24" />
      <col className={bulk ? 'w-4' : 'w-20'} />
    </colgroup>
  )
}

/** Un «Aplicar» de la barra de precios: se repite igual en otro local. */
interface BulkAdjustStep {
  adjustment: PriceAdjustment
  ids: ReadonlySet<string>
}

interface BulkAdjustNotice {
  /** Si viene de «Repetir en…», el local donde se repitió. */
  repeatedIn?: string
  applied: number
  unchanged: number
  skipped: Array<{ id: string; name: string; reason: PriceAdjustSkipReason }>
  packs: string[]
}

interface BulkHistoryEntry {
  draft: Map<string, string>
  steps: BulkAdjustStep[]
  notice: BulkAdjustNotice | null
}

/** Cuántos pasos atrás guarda «Deshacer». */
const BULK_HISTORY_LIMIT = 50

interface BulkSavedNotice {
  storeId: string
  storeName: string
  count: number
  steps: BulkAdjustStep[]
}

function UndoIcon({ redo = false }: { redo?: boolean }) {
  return (
    <svg
      className={`h-3.5 w-3.5 shrink-0 ${redo ? '-scale-x-100' : ''}`}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M7.5 5 3.5 9l4 4" />
      <path d="M4 9h8a4.5 4.5 0 0 1 0 9h-2" />
    </svg>
  )
}

/** Cuántos nombres se listan en el aviso antes de cortar con «y N más». */
const NOTICE_NAME_LIMIT = 6

/**
 * Aplica un ajuste sobre los precios guardados de los productos tildados.
 * Los que cambian pasan al borrador; los que quedan igual salen del borrador;
 * los salteados no se tocan.
 */
function applyStepToDraft(
  draft: ReadonlyMap<string, string>,
  products: readonly AdminProductRow[],
  step: BulkAdjustStep,
): { draft: Map<string, string>; notice: BulkAdjustNotice } {
  const rows = products
    .filter(p => step.ids.has(p.id))
    .map(p => ({ id: p.id, name: p.name, price: p.price }))
  const plan = planPriceAdjustment(rows, step.adjustment)
  const next = new Map(draft)
  for (const c of plan.changes) next.set(c.id, formatNumericInputValue(String(c.to)))
  for (const u of plan.unchanged) next.delete(u.id)
  return {
    draft: next,
    notice: {
      applied: plan.changes.length,
      unchanged: plan.unchanged.length,
      skipped: plan.skipped.map(s => ({ id: s.id, name: s.name, reason: s.reason })),
      packs: plan.changes.filter(c => multiKgPackSize(c.name) !== null).map(c => c.name),
    },
  }
}

/** Repite todos los «Aplicar» en orden, desde los precios guardados de otro local. */
function replaySteps(
  products: readonly AdminProductRow[],
  steps: readonly BulkAdjustStep[],
  storeName: string,
): { draft: Map<string, string>; notice: BulkAdjustNotice } {
  let draft = new Map<string, string>()
  const skipped = new Map<string, BulkAdjustNotice['skipped'][number]>()
  const packs = new Set<string>()
  for (const step of steps) {
    const result = applyStepToDraft(draft, products, step)
    draft = result.draft
    for (const s of result.notice.skipped) skipped.set(s.id, s)
    for (const name of result.notice.packs) packs.add(name)
  }
  const changedNames = new Set(products.filter(p => draft.has(p.id)).map(p => p.name))
  return {
    draft,
    notice: {
      repeatedIn: storeName,
      applied: draft.size,
      unchanged: 0,
      skipped: [...skipped.values()].filter(s => !draft.has(s.id)),
      packs: [...packs].filter(name => changedNames.has(name)),
    },
  }
}

function namesWithLimit(names: string[]): string {
  if (names.length <= NOTICE_NAME_LIMIT) return names.join(', ')
  const rest = names.length - NOTICE_NAME_LIMIT
  return `${names.slice(0, NOTICE_NAME_LIMIT).join(', ')} y ${rest} más`
}

function BulkAdjustNoticeBox({ notice, onClose }: { notice: BulkAdjustNotice; onClose: () => void }) {
  const skippedByReason = new Map<PriceAdjustSkipReason, string[]>()
  for (const s of notice.skipped) {
    skippedByReason.set(s.reason, [...(skippedByReason.get(s.reason) ?? []), s.name])
  }
  const appliedText = notice.applied === 1 ? '1 precio nuevo' : `${notice.applied} precios nuevos`
  return (
    <div
      role="status"
      className="mx-6 mb-3 flex items-start gap-3 rounded-lg border border-line bg-raised px-4 py-2.5 text-xs text-ink"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p>
          {notice.repeatedIn
            ? `Se repitió el ajuste en ${notice.repeatedIn}: ${appliedText} en la lista. Los retoques a mano no se copian.`
            : `${appliedText} en la lista, resaltados.`}
          {notice.unchanged > 0 && ` ${notice.unchanged} quedaron igual.`}
          {notice.applied > 0 && ' Revisalos y apretá «Guardar».'}
        </p>
        {notice.skipped.length > 0 && (
          <div className="text-warning">
            <p>
              {notice.skipped.length === 1 ? 'Se salteó 1:' : `Se saltearon ${notice.skipped.length}:`}
            </p>
            <ul className="ml-4 list-disc">
              {[...skippedByReason.entries()].map(([reason, names]) => (
                <li key={reason}>
                  {namesWithLimit(names)} — {PRICE_ADJUST_SKIP_LABELS[reason]}
                </li>
              ))}
            </ul>
          </div>
        )}
        {notice.packs.length > 0 && (
          <p className="text-warning">
            Revisá a mano las ofertas de varios kilos, el total del pack puede no quedar redondo: {namesWithLimit(notice.packs)}.
          </p>
        )}
      </div>
      <ModalCloseButton onClick={onClose} />
    </div>
  )
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

/** Elimina diacríticos (tildes, ñ, etc.) y convierte a minúsculas para búsquedas. */
function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

interface Props {
  session: SessionInfo
  onLogout: () => void
  onReturnToHub: () => void
  /** Abre directo en «Editar precios» (el botón «Editar precios y números» de la caja). */
  startInBulk?: boolean
}

export default function AdminScreen({ session, onLogout, onReturnToHub, startInBulk = false }: Props) {
  const isAdmin = session.role === 'admin'
  const [stores, setStores] = useState<StoreRow[]>([])
  const [selectedStoreId, setSelectedStoreId] = useState<string>('')
  const [products, setProducts] = useState<AdminProductRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Modales
  const [editProduct, setEditProduct] = useState<AdminProductRow | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [priceProduct, setPriceProduct] = useState<AdminProductRow | null>(null)
  /** Local de la ventana «Cargar en balanza»; null = cerrada. */
  const [syncStoreId, setSyncStoreId] = useState<string | null>(null)
  const [historyProduct, setHistoryProduct] = useState<AdminProductRow | null>(null)
  
  const [showRevisions, setShowRevisions] = useState(false)
  const [globalDeleteProduct, setGlobalDeleteProduct] = useState<AdminProductRow | null>(null)
  const [globalDeleting, setGlobalDeleting] = useState(false)

  // Edición masiva
  const [bulkMode, setBulkMode] = useState(startInBulk)
  const [bulkDraft, setBulkDraft] = useState<Map<string, string>>(new Map())
  const [bulkSaving, setBulkSaving] = useState(false)
  const [pendingStoreId, setPendingStoreId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkSteps, setBulkSteps] = useState<BulkAdjustStep[]>([])
  const [adjustNotice, setAdjustNotice] = useState<BulkAdjustNotice | null>(null)
  const [savedNotice, setSavedNotice] = useState<BulkSavedNotice | null>(null)
  const [bulkPast, setBulkPast] = useState<BulkHistoryEntry[]>([])
  const [bulkFuture, setBulkFuture] = useState<BulkHistoryEntry[]>([])
  /** Último precio escrito a mano: seguir tecleando en él no suma pasos. */
  const lastEditedIdRef = useRef<string | null>(null)
  const [pendingRepeat, setPendingRepeat] = useState<{ storeId: string; steps: BulkAdjustStep[] } | null>(null)
  /** Local de los productos cargados en pantalla (para no repetir sobre precios de otro). */
  const [productsStoreId, setProductsStoreId] = useState('')

  // Mapa de números
  const [view, setView] = useState<'list' | 'map'>('list')
  /** Números con cambios sin guardar (productId → PLU). null = sin cambios. */
  const [pluDraft, setPluDraft] = useState<Map<string, number | null> | null>(null)
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null)
  const [movingId, setMovingId] = useState<string | null>(null)
  const [moveMessage, setMoveMessage] = useState<string | null>(null)
  const [showMovesConfirm, setShowMovesConfirm] = useState(false)
  const [movesSaving, setMovesSaving] = useState(false)
  const [movesError, setMovesError] = useState<string | null>(null)
  const [movesSavedCount, setMovesSavedCount] = useState<number | null>(null)
  /** Precio y visibilidad en los otros locales, para la ficha del mapa (solo jefes). */
  const [otherStoreRows, setOtherStoreRows] = useState<Record<string, Map<string, AdminProductRow>>>({})

  // Filtro
  const [filterText, setFilterText] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const [sortKey, setSortKey] = useState<'plu' | 'name' | 'category' | 'unit' | 'price' | 'available'>('plu')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  useEffect(() => {
    window.hw.getStores().then(r => {
      const all = r.ok ? r.data : []
      if (!isAdmin && session.storeId) {
        const own = all.filter(s => s.id === session.storeId)
        setStores(own.length > 0 ? own : [{ id: session.storeId, name: 'Este local' }])
        setSelectedStoreId(session.storeId)
        return
      }
      if (all.length > 0) {
        setStores(all)
        setSelectedStoreId(all[0]!.id)
      }
    })
  }, [isAdmin, session.storeId])

  const loadProducts = useCallback(async (storeId: string, opts?: { silent?: boolean }) => {
    if (!storeId) return
    const scrollTop = opts?.silent ? (listRef.current?.scrollTop ?? 0) : null
    if (!opts?.silent) setLoading(true)
    setError(null)
    const r = await window.hw.getAllProducts(storeId)
    if (!r) return
    if (r.ok) {
      setProducts(r.data)
      setProductsStoreId(storeId)
    } else {
      setError(r.error)
    }
    if (!opts?.silent) setLoading(false)
    if (scrollTop !== null) {
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = scrollTop
      })
    }
  }, [])

  const { toggleAvailability, isAvailabilityPending, hasAvailabilityPending } = useAvailabilityToggle(
    selectedStoreId,
    setProducts,
    setError,
  )

  useEffect(() => {
    if (selectedStoreId) void loadProducts(selectedStoreId)
  }, [selectedStoreId, loadProducts])

  useEffect(() => {
    if (!selectedStoreId) return
    const unsub = window.hw.onCatalogSyncUpdated?.((payload?: { storeId?: string }) => {
      if (payload?.storeId && payload.storeId !== selectedStoreId) return
      if (hasAvailabilityPending()) return
      void loadProducts(selectedStoreId, { silent: true })
    })
    return () => { unsub?.() }
  }, [selectedStoreId, loadProducts, hasAvailabilityPending])

  // Al cambiar de local se reemplaza el useEffect que cancelaba automáticamente el modo
  // masivo. Ahora se intercepta el cambio si hay modificaciones pendientes sin guardar.

  const filtered = products.filter(p => {
    const q = normalize(filterText)
    return normalize(p.name).includes(q)
      || String(p.pluNumber ?? '').includes(q)
      || normalize(CATEGORY_LABELS[p.category]).includes(q)
  }).slice().sort((a, b) => compareWithCatalogPending(a, b, row => catalogPendingGap(row), (left, right) => {
    const dir = sortDir === 'asc' ? 1 : -1
    const cmp = (av: string | number | boolean | null, bv: string | number | boolean | null): number => {
      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
      if (typeof av === 'boolean' && typeof bv === 'boolean') return (Number(av) - Number(bv)) * dir
      return String(av).localeCompare(String(bv), 'es') * dir
    }
    switch (sortKey) {
      case 'plu': return cmp(left.pluNumber, right.pluNumber)
      case 'name': return cmp(left.name, right.name)
      case 'category': return cmp(CATEGORY_LABELS[left.category], CATEGORY_LABELS[right.category])
      case 'unit': return cmp(left.unit, right.unit)
      case 'price': return cmp(left.price, right.price)
      case 'available': return cmp(left.available, right.available)
    }
  }))

  function toggleSort(key: typeof sortKey) {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  /** Baja global: el producto deja de existir en el catálogo y libera el PLU. */
  async function confirmGlobalDelete() {
    if (!globalDeleteProduct) return
    setGlobalDeleting(true)
    const r = await window.hw.updateProduct({ id: globalDeleteProduct.id, active: false, pluNumber: null })
    setGlobalDeleting(false)
    if (r.ok) {
      setGlobalDeleteProduct(null)
      setEditProduct(null)
      void loadProducts(selectedStoreId, { silent: true })
    } else {
      setError(r.error)
    }
  }

  

  // ---- Edición masiva ----

  /** Foto del borrador antes de un cambio, para «Deshacer» y «Rehacer». */
  function snapshot(): BulkHistoryEntry {
    return { draft: bulkDraft, steps: bulkSteps, notice: adjustNotice }
  }

  /** Guarda el estado actual como un paso atrás y borra lo que había para rehacer. */
  function pushHistory() {
    setBulkPast(prev => [...prev.slice(-(BULK_HISTORY_LIMIT - 1)), snapshot()])
    setBulkFuture([])
  }

  function restore(entry: BulkHistoryEntry) {
    setBulkDraft(entry.draft)
    setBulkSteps(entry.steps)
    setAdjustNotice(entry.notice)
    lastEditedIdRef.current = null
  }

  function undoBulk() {
    const prev = bulkPast[bulkPast.length - 1]
    if (!prev) return
    setBulkPast(bulkPast.slice(0, -1))
    setBulkFuture(f => [...f, snapshot()])
    restore(prev)
  }

  function redoBulk() {
    const next = bulkFuture[bulkFuture.length - 1]
    if (!next) return
    setBulkFuture(bulkFuture.slice(0, -1))
    setBulkPast(p => [...p, snapshot()])
    restore(next)
  }

  function resetBulkHistory() {
    setBulkPast([])
    setBulkFuture([])
    lastEditedIdRef.current = null
  }

  function handleBulkDraftChange(productId: string, value: string) {
    // Lo que se escribe en un mismo precio cuenta como un solo paso.
    if (lastEditedIdRef.current !== productId) {
      pushHistory()
      lastEditedIdRef.current = productId
    }
    setBulkDraft(prev => {
      const next = new Map(prev)
      next.set(productId, value)
      return next
    })
  }

  function enterBulkMode() {
    setView('list')
    setMovingId(null)
    setBulkMode(true)
    setBulkDraft(new Map())
    setSelectedIds(new Set())
    setBulkSteps([])
    setAdjustNotice(null)
    setSavedNotice(null)
    resetBulkHistory()
  }

  function exitBulkMode() {
    setBulkMode(false)
    setBulkDraft(new Map())
    setSelectedIds(new Set())
    setBulkSteps([])
    setAdjustNotice(null)
    resetBulkHistory()
  }

  /** Guarda el borrador del local en pantalla. Devuelve false si falló (el borrador queda). */
  async function handleBulkSave(): Promise<boolean> {
    const changes: { productId: string; price: number }[] = []
    for (const [productId, raw] of bulkDraft.entries()) {
      const parsed = parseNumericInput(raw)
      if (parsed === null) continue
      const original = products.find(p => p.id === productId)?.price ?? null
      if (parsed === original) continue
      changes.push({ productId, price: parsed })
    }
    if (changes.length === 0) { exitBulkMode(); return true }

    const tooHigh = products.find(p => changes.some(c => c.productId === p.id && c.price > KRETZ_MAX_PRICE))
    if (tooHigh) {
      setError(`El precio de "${tooHigh.name}" pasa de ${fmtARS(KRETZ_MAX_PRICE)}, lo máximo que acepta la balanza. Corregilo antes de guardar.`)
      return false
    }

    const storeId = selectedStoreId
    const steps = bulkSteps
    setBulkSaving(true)
    const r = await window.hw.setProductPrices({ storeId, items: changes })
    setBulkSaving(false)
    if (!r.ok) {
      setError(r.error)
      return false
    }
    setError(null)
    exitBulkMode()
    setSavedNotice({
      storeId,
      storeName: stores.find(s => s.id === storeId)?.name ?? 'este local',
      count: changes.length,
      steps,
    })
    void loadProducts(storeId, { silent: true })
    return true
  }

  const pendingChanges = [...bulkDraft.entries()].filter(([productId, raw]) => {
    const parsed = parseNumericInput(raw)
    if (parsed === null) return false
    const original = products.find(p => p.id === productId)?.price ?? null
    return parsed !== original
  }).length

  // ---- Tildar y ajustar en tanda ----

  const selectedCount = products.reduce((n, p) => (selectedIds.has(p.id) ? n + 1 : n), 0)

  const categoryShortcuts = CATEGORIES.map(c => {
    const inCategory = products.filter(p => p.category === c.value)
    return {
      key: c.value,
      label: c.label,
      count: inCategory.length,
      allSelected: inCategory.length > 0 && inCategory.every(p => selectedIds.has(p.id)),
    }
  })

  function toggleSelected(productId: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(productId)) next.delete(productId)
      else next.add(productId)
      return next
    })
  }

  /** Atajo por categoría: tilda todo lo de esa categoría (ofertas incluidas) o lo destilda. */
  function toggleCategory(key: string) {
    const shortcut = categoryShortcuts.find(c => c.key === key)
    if (!shortcut) return
    const ids = products.filter(p => p.category === key).map(p => p.id)
    setSelectedIds(prev => {
      const next = new Set(prev)
      for (const id of ids) {
        if (shortcut.allSelected) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  function applyAdjustment(adjustment: PriceAdjustment) {
    const step: BulkAdjustStep = {
      adjustment,
      ids: new Set(products.filter(p => selectedIds.has(p.id)).map(p => p.id)),
    }
    const result = applyStepToDraft(bulkDraft, products, step)
    pushHistory()
    lastEditedIdRef.current = null
    setBulkDraft(result.draft)
    setBulkSteps(prev => [...prev, step])
    setAdjustNotice(result.notice)
  }

  function repeatInStore(storeId: string) {
    if (!savedNotice) return
    const steps = savedNotice.steps
    const ids = new Set<string>()
    for (const step of steps) for (const id of step.ids) ids.add(id)
    setSavedNotice(null)
    setBulkMode(true)
    setBulkDraft(new Map())
    setBulkSteps(steps)
    setSelectedIds(ids)
    setAdjustNotice(null)
    resetBulkHistory()
    setPendingRepeat({ storeId, steps })
    setSelectedStoreId(storeId)
  }

  // «Repetir en…»: espera a que estén los precios del otro local y rehace los ajustes.
  useEffect(() => {
    if (!pendingRepeat || loading || productsStoreId !== pendingRepeat.storeId) return
    const storeName = stores.find(s => s.id === pendingRepeat.storeId)?.name ?? 'el otro local'
    const result = replaySteps(products, pendingRepeat.steps, storeName)
    setPendingRepeat(null)
    setBulkDraft(result.draft)
    setAdjustNotice(result.notice)
  }, [pendingRepeat, loading, productsStoreId, products, stores])

  const visibleAllSelected = filtered.length > 0 && filtered.every(p => selectedIds.has(p.id))
  const visibleSomeSelected = filtered.some(p => selectedIds.has(p.id))

  function toggleVisible() {
    setSelectedIds(prev => {
      const next = new Set(prev)
      for (const p of filtered) {
        if (visibleAllSelected) next.delete(p.id)
        else next.add(p.id)
      }
      return next
    })
  }

  const otherStores = isAdmin && savedNotice
    ? stores.filter(s => s.id !== savedNotice.storeId)
    : []

  // ---- Mapa de números: mover e intercambiar ----

  const baseAssignment = useMemo(
    () => new Map(products.map(p => [p.id, p.pluNumber] as const)),
    [products],
  )
  /** Lo guardado más los cambios pendientes (los productos nuevos de otra PC quedan como están). */
  const assignment = useMemo(() => {
    if (!pluDraft) return baseAssignment
    const merged = new Map(baseAssignment)
    for (const [id, plu] of pluDraft) if (merged.has(id)) merged.set(id, plu)
    return merged
  }, [baseAssignment, pluDraft])
  const pluChanges = useMemo(
    () => (pluDraft ? diffPluAssignments(baseAssignment, assignment) : []),
    [pluDraft, baseAssignment, assignment],
  )
  const productById = useMemo(() => new Map(products.map(p => [p.id, p])), [products])
  const nameOf = useCallback((id: string) => productById.get(id)?.name ?? 'Producto', [productById])

  useEffect(() => {
    if (view !== 'map' || !isAdmin || stores.length <= 1) return
    let cancelled = false
    const others = stores.filter(s => s.id !== selectedStoreId)
    void Promise.all(others.map(s => window.hw.getAllProducts(s.id))).then(results => {
      if (cancelled) return
      const next: Record<string, Map<string, AdminProductRow>> = {}
      others.forEach((s, i) => {
        const r = results[i]
        if (r?.ok) next[s.id] = new Map(r.data.map(p => [p.id, p]))
      })
      setOtherStoreRows(next)
    })
    return () => { cancelled = true }
  }, [view, isAdmin, stores, selectedStoreId])

  function moveTo(target: number) {
    if (!movingId) return
    const result = movePlu(assignment, movingId, target)
    if (!result.ok) {
      if (result.reason === 'same_number') setMoveMessage('Ya tiene ese número.')
      else if (result.reason === 'swap_needs_number') {
        setMoveMessage(`${nameOf(movingId)} no tiene número: elegí uno libre.`)
      } else setMoveMessage('No se pudo mover a ese número.')
      return
    }
    setPluDraft(result.next)
    setMovesSavedCount(null)
    setMoveMessage(result.swappedWith
      ? `${nameOf(movingId)} y ${nameOf(result.swappedWith)} intercambiaron números. Falta guardar.`
      : `${nameOf(movingId)} pasa al ${target}. Falta guardar.`)
    setMapSelectedId(movingId)
    setMovingId(null)
  }

  function handleMapProductClick(productId: string) {
    if (movingId) {
      const target = assignment.get(productId) ?? null
      if (target !== null) moveTo(target)
      return
    }
    setMoveMessage(null)
    setMapSelectedId(prev => (prev === productId ? null : productId))
  }

  function discardPluChanges() {
    setPluDraft(null)
    setMovingId(null)
    setMoveMessage(null)
  }

  async function confirmPluChanges() {
    const moves = pluChanges
      .filter((c): c is typeof c & { to: number } => c.to !== null)
      .map(c => ({ productId: c.productId, pluNumber: c.to }))
    if (moves.length === 0) { discardPluChanges(); setShowMovesConfirm(false); return }
    setMovesSaving(true)
    setMovesError(null)
    const r = await window.hw.applyPluMoves({ moves })
    setMovesSaving(false)
    if (!r.ok) {
      setMovesError(r.error)
      return
    }
    setShowMovesConfirm(false)
    setPluDraft(null)
    setMoveMessage(null)
    setMovesSavedCount(r.data.changed)
    void loadProducts(selectedStoreId, { silent: true })
  }

  const mapSelected = mapSelectedId ? productById.get(mapSelectedId) ?? null : null
  const panelStores: PluPanelStoreInfo[] = mapSelected
    ? stores
        .filter(s => isAdmin || s.id === selectedStoreId)
        .map(s => {
          const row = s.id === selectedStoreId ? mapSelected : otherStoreRows[s.id]?.get(mapSelected.id)
          return {
            storeId: s.id,
            storeName: s.name,
            price: row ? row.price : undefined,
            available: row ? row.available : undefined,
          }
        })
    : []

  const catalogOverflow = [
    ...(isAdmin
      ? [{ id: 'revisions', label: 'Versiones', onSelect: () => setShowRevisions(true) }]
      : []),
    { id: 'bulk', label: 'Editar precios', onSelect: enterBulkMode },
    { id: 'sync', label: 'Cargar en balanza', onSelect: () => setSyncStoreId(selectedStoreId) },
  ]

  return (
    <div className="flex flex-col h-screen bg-app text-ink">
      <AdminSectionHeader
        title={isAdmin ? 'Administración — Productos' : 'Catálogo'}
        subtitle={[
          stores.length === 1 ? stores[0]?.name : null,
          loading ? null : `${products.length} producto${products.length !== 1 ? 's' : ''}`,
        ].filter(Boolean).join(' · ') || undefined}
        onBack={onReturnToHub}
        onLogout={onLogout}
      />

      <div className="flex shrink-0 items-center gap-2 px-6 pt-4 pb-3">
        {isAdmin && stores.length > 1 && (
          <label className="flex min-w-0 shrink-0 items-center gap-2">
            <span className="text-xs text-muted">Local</span>
            <select
              value={selectedStoreId}
              onChange={e => {
                const next = e.target.value
                if (bulkMode && pendingChanges > 0) {
                  setPendingStoreId(next)
                } else {
                  exitBulkMode()
                  setPendingRepeat(null)
                  setSelectedStoreId(next)
                }
              }}
              className="rounded-lg border border-line bg-input px-2 py-2 text-xs text-ink"
            >
              {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <input
          type="text"
          placeholder={view === 'map' && !bulkMode ? 'Buscar número o nombre…' : 'Buscar por nombre, PLU o categoría…'}
          aria-label="Buscar"
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-line-accent"
        />

        {!bulkMode && (
          <div
            className="flex shrink-0 gap-1"
            role="group"
            aria-label="Vista"
            title={pluChanges.length > 0 ? 'Guardá o descartá los cambios de número primero' : undefined}
          >
            {(['list', 'map'] as const).map(v => (
              <Button
                key={v}
                size="sm"
                variant={view === v ? 'primary' : 'secondary'}
                aria-pressed={view === v}
                disabled={pluChanges.length > 0 && view !== v}
                onClick={() => { setView(v); setMovingId(null); setMoveMessage(null) }}
              >
                {v === 'list' ? 'Lista' : 'Mapa'}
              </Button>
            ))}
          </div>
        )}

        {!bulkMode && pluChanges.length > 0 ? (
          <>
            <Button variant="secondary" size="sm" onClick={discardPluChanges}>
              Descartar cambios
            </Button>
            <Button size="sm" onClick={() => { setMovesError(null); setMovingId(null); setShowMovesConfirm(true) }}>
              {pluChanges.length === 1 ? 'Guardar 1 cambio' : `Guardar ${pluChanges.length} cambios`}
            </Button>
          </>
        ) : bulkMode ? (
          <>
            <div className="flex shrink-0 gap-1" role="group" aria-label="Deshacer o rehacer">
              <Button
                variant="ghost"
                size="sm"
                onClick={undoBulk}
                disabled={bulkSaving || bulkPast.length === 0}
                title="Volver un paso atrás"
              >
                <UndoIcon />
                Deshacer
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={redoBulk}
                disabled={bulkSaving || bulkFuture.length === 0}
                title="Volver a hacer lo que deshiciste"
              >
                <UndoIcon redo />
                Rehacer
              </Button>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => { exitBulkMode(); setPendingRepeat(null) }}
              disabled={bulkSaving}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={() => void handleBulkSave()}
              loading={bulkSaving}
              disabled={pendingChanges === 0}
            >
              {pendingChanges > 0
                ? `Guardar ${pendingChanges} cambio${pendingChanges !== 1 ? 's' : ''}`
                : 'Sin cambios'}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" onClick={() => setShowCreate(true)}>
              + Nuevo producto
            </Button>
            <ActionMenu items={catalogOverflow} />
          </>
        )}
      </div>

      {bulkMode && (
        <div className="mx-6 mb-3">
          <p className="mb-2 text-xs text-muted">
            Escribí los precios en la lista, o tildá productos y subilos o bajalos de una vez. Nada cambia hasta que apretás «Guardar».
          </p>
          <BulkPriceBar
            selectedCount={selectedCount}
            categories={categoryShortcuts}
            onToggleCategory={toggleCategory}
            onClearSelection={() => setSelectedIds(new Set())}
            onApply={applyAdjustment}
          />
        </div>
      )}

      {bulkMode && adjustNotice && (
        <BulkAdjustNoticeBox notice={adjustNotice} onClose={() => setAdjustNotice(null)} />
      )}

      {!bulkMode && savedNotice && (
        <div
          role="status"
          className="mx-6 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line-accent bg-accent-soft px-4 py-2.5 text-xs text-ink"
        >
          <p className="min-w-0 flex-1">
            {savedNotice.count === 1 ? 'Precio guardado' : `${savedNotice.count} precios guardados`} en {savedNotice.storeName}.
            {' '}Para que la balanza cobre los nuevos, cargala.
          </p>
          <Button size="sm" onClick={() => setSyncStoreId(savedNotice.storeId)}>
            Cargar en balanza
          </Button>
          {savedNotice.steps.length > 0 && otherStores.map(s => (
            <Button key={s.id} size="sm" variant="secondary" onClick={() => repeatInStore(s.id)}>
              Repetir en {s.name}
            </Button>
          ))}
          <ModalCloseButton onClick={() => setSavedNotice(null)} />
        </div>
      )}

      {!bulkMode && movesSavedCount !== null && (
        <div
          role="status"
          className="mx-6 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line-accent bg-accent-soft px-4 py-2.5 text-xs text-ink"
        >
          <p className="min-w-0 flex-1">
            {movesSavedCount === 1 ? 'Número cambiado.' : `${movesSavedCount} números cambiados.`}
            {' '}Para que la balanza los use, cargala en cada local.
          </p>
          <Button size="sm" onClick={() => setSyncStoreId(selectedStoreId)}>
            Cargar en balanza
          </Button>
          <ModalCloseButton onClick={() => setMovesSavedCount(null)} />
        </div>
      )}

      {error && (
        <div className="mx-6 mb-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 px-6 pb-4">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-line-strong border-t-transparent" />
            </div>
          ) : view === 'map' && !bulkMode ? (
            <div className="flex h-full min-h-0">
              <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-app p-4 [scrollbar-gutter:stable]">
                {movingId && (
                  <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex items-center gap-3 border-b border-line-accent bg-accent-soft px-4 py-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-ink" title={nameOf(movingId)}>
                      Moviendo <span className="font-semibold">{nameOf(movingId)}</span>
                      {(assignment.get(movingId) ?? null) !== null ? ` (${assignment.get(movingId)})` : ''}.
                      {' '}Tocá un número libre{(assignment.get(movingId) ?? null) !== null ? ' o un producto para intercambiar' : ''}.
                    </p>
                    <Button size="sm" variant="secondary" onClick={() => setMovingId(null)}>
                      No mover
                    </Button>
                  </div>
                )}
                {moveMessage && !movingId && (
                  <p role="status" className="mb-3 rounded-lg border border-line bg-panel px-4 py-2 text-sm text-ink">
                    {moveMessage}
                  </p>
                )}
                {moveMessage && movingId && (
                  <p role="alert" className="mb-3 rounded-lg bg-warning-soft px-4 py-2 text-sm text-warning">
                    {moveMessage}
                  </p>
                )}
                <PluMap
                  products={products}
                  assignment={assignment}
                  baseAssignment={baseAssignment}
                  query={filterText}
                  selectedId={mapSelectedId}
                  targetMode={movingId ? 'move' : 'none'}
                  activeId={movingId}
                  onNumberClick={moveTo}
                  onProductClick={handleMapProductClick}
                />
              </div>
              <div className="w-80 shrink-0 border-l border-line bg-panel">
                {mapSelected ? (
                  <PluProductPanel
                    product={mapSelected}
                    plu={assignment.get(mapSelected.id) ?? null}
                    savedPlu={mapSelected.pluNumber}
                    categoryLabel={CATEGORY_LABELS[mapSelected.category]}
                    baseProductName={mapSelected.baseProductId ? productById.get(mapSelected.baseProductId)?.name ?? null : null}
                    stores={panelStores}
                    moving={movingId === mapSelected.id}
                    onMove={() => { setMoveMessage(null); setMovingId(mapSelected.id) }}
                    onCancelMove={() => setMovingId(null)}
                    onEdit={() => setEditProduct(mapSelected)}
                    onClose={() => { setMapSelectedId(null); setMovingId(null) }}
                  />
                ) : (
                  <div className="space-y-4 px-5 py-6">
                    <p className="text-sm text-ink">Tocá un producto para ver su ficha, moverlo o cambiarle el número.</p>
                    <ul className="space-y-2 text-xs text-muted" aria-label="Referencias">
                      <li className="flex items-center gap-2">
                        <span className="h-5 w-8 shrink-0 rounded border border-line bg-raised" aria-hidden />
                        Número en uso
                      </li>
                      <li className="flex items-center gap-2">
                        <span className="h-5 w-8 shrink-0 rounded border border-dashed border-line-strong bg-panel" aria-hidden />
                        Número libre
                      </li>
                      <li className="flex items-center gap-2">
                        <span className="h-5 w-8 shrink-0 rounded border border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-warning-soft" aria-hidden />
                        Cambio sin guardar
                      </li>
                    </ul>
                    <p className="text-xs text-muted">Nada cambia hasta que apretás «Guardar».</p>
                  </div>
                )}
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <p className="mt-16 text-center text-sm text-muted">
              {filterText ? 'Sin resultados para esa búsqueda.' : 'No hay productos cargados.'}
            </p>
          ) : (
            <>
              <div className="shrink-0 [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
                  <CatalogColgroup bulk={bulkMode} />
                  <thead>
                    <tr className="text-left text-ink">
                      {bulkMode && (
                        <th className="bg-raised py-2.5 pl-4">
                          <input
                            type="checkbox"
                            aria-label={filterText ? 'Tildar todo lo que se ve' : 'Tildar todo'}
                            title={filterText ? 'Tildar todo lo que se ve' : 'Tildar todo'}
                            checked={visibleAllSelected}
                            ref={el => { if (el) el.indeterminate = !visibleAllSelected && visibleSomeSelected }}
                            onChange={toggleVisible}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                        </th>
                      )}
                      {([
                        { key: 'plu' as const, label: 'PLU' },
                        { key: 'name' as const, label: 'Nombre' },
                        { key: 'category' as const, label: 'Categoría' },
                        { key: 'unit' as const, label: 'Unidad' },
                        { key: 'price' as const, label: 'Precio', cls: 'text-right' },
                        { key: 'available' as const, label: 'Disponible', cls: 'text-center' },
                      ]).map(col => (
                        <th
                          key={col.key}
                          className={`bg-raised px-3 py-2.5 font-medium ${bulkMode ? '' : 'first:pl-4'} ${col.cls ?? ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort(col.key)}
                            className="inline-flex items-center gap-1 hover:text-ink"
                          >
                            {col.label}
                            {sortKey === col.key && (
                              <span className="text-2xs text-muted">{sortDir === 'asc' ? '↑' : '↓'}</span>
                            )}
                          </button>
                        </th>
                      ))}
                      <th className="bg-raised px-3 py-2.5 pr-4" />
                    </tr>
                  </thead>
                </table>
              </div>
              <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
                  <CatalogColgroup bulk={bulkMode} />
                  <tbody>
                {filtered.map((p, i) => {
                  const draftRaw = bulkDraft.get(p.id)
                  const draftParsed = draftRaw !== undefined ? parseNumericInput(draftRaw) : null
                  const isChanged = draftParsed !== null && draftParsed !== (p.price ?? null)
                  const rowBg = isChanged
                    ? 'bg-accent-soft group-hover:bg-accent-soft'
                    : i % 2 === 0
                      ? 'bg-panel group-hover:bg-hover'
                      : 'bg-app group-hover:bg-hover'

                  return (
                    <tr key={p.id} className="group">
                      {bulkMode && (
                        <td className={`border-t border-line py-2.5 pl-4 ${rowBg}`}>
                          <input
                            type="checkbox"
                            aria-label={`Tildar ${p.name}`}
                            checked={selectedIds.has(p.id)}
                            onChange={() => toggleSelected(p.id)}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                        </td>
                      )}
                      <td className={`border-t border-line px-3 py-2.5 font-bold tabular-nums text-accent ${bulkMode ? '' : 'pl-4'} ${rowBg}`}>
                        {p.pluNumber ?? <span className="font-normal text-subtle">—</span>}
                      </td>
                      <td className={`min-w-0 border-t border-line px-3 py-2.5 font-medium ${rowBg}`}>
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="line-clamp-2 min-w-0 flex-1 break-words" title={p.name}>{p.name}</span>
                          {bulkMode && p.baseProductId && (
                            <span className="shrink-0 rounded border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-warning-soft px-1 py-0.5 text-2xs font-medium text-warning">
                              oferta
                            </span>
                          )}
                          {catalogPendingLabel(catalogPendingGap(p)) && (
                            <span className="shrink-0 text-2xs font-normal text-subtle" title={catalogPendingLabel(catalogPendingGap(p)) ?? undefined}>
                              {catalogPendingLabel(catalogPendingGap(p))}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className={`border-t border-line px-3 py-2.5 text-muted ${rowBg}`}>
                        {CATEGORY_LABELS[p.category]}
                      </td>
                      <td className={`border-t border-line px-3 py-2.5 text-muted ${rowBg}`}>
                        {p.unit === 'kg' ? 'kg' : 'unidad'}
                      </td>
                      <td className={`border-t border-line px-3 py-1.5 text-right ${rowBg}`}>
                        {bulkMode ? (
                          <div className="flex items-center justify-end gap-2">
                            {isChanged && p.price != null && (
                              <span className="tabular-nums text-xs text-subtle line-through" title="Precio guardado">
                                {fmtARS(p.price)}
                              </span>
                            )}
                            <NumericInput
                              value={draftRaw ?? (p.price != null ? formatNumericInputValue(String(p.price)) : '')}
                              onChange={v => handleBulkDraftChange(p.id, v)}
                              aria-label={`Precio de ${p.name}`}
                              className={`w-28 rounded border bg-raised px-2 py-1 text-right text-sm text-ink focus:outline-none focus:ring-1 ${isChanged ? 'border-line-accent focus:ring-accent/40' : 'border-line-strong focus:ring-accent/30'}`}
                              placeholder="—"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setPriceProduct(p)}
                              className="tabular-nums text-ink hover:text-success-ink transition-colors"
                              title="Cambiar precio"
                            >
                              {p.price != null ? fmtARS(p.price) : <span className="text-xs text-muted">Sin precio</span>}
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryProduct(p)}
                              className="text-xs text-muted hover:text-ink transition-colors"
                              title="Ver historial de precios"
                            >
                              ↓
                            </button>
                          </div>
                        )}
                      </td>
                      <td className={`border-t border-line px-3 py-2.5 text-center ${rowBg}`}>
                        <CatalogToggle
                          checked={p.available}
                          disabled={isAvailabilityPending(p.id)}
                          onChange={() => void toggleAvailability(p)}
                        />
                      </td>
                      <td className={`border-t border-line px-3 py-2.5 pr-4 text-right ${rowBg}`}>
                        {!bulkMode && (
                          <button
                            type="button"
                            onClick={() => setEditProduct(p)}
                            className="rounded-lg px-2 py-1 text-xs text-ink hover:bg-hover hover:text-ink transition-colors"
                          >
                            Editar
                          </button>
                        )}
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
      </div>

      {/* Modales */}
      {showCreate && (
        <ProductFormModal storeId={selectedStoreId} stores={stores} catalogProducts={products} onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); void loadProducts(selectedStoreId, { silent: true }) }} />
      )}
      {editProduct && (
        <ProductFormModal
          storeId={selectedStoreId}
          stores={stores}
          product={editProduct}
          catalogProducts={products}
          allowGlobalDelete={isAdmin}
          onClose={() => setEditProduct(null)}
          onSaved={() => { setEditProduct(null); void loadProducts(selectedStoreId, { silent: true }) }}
          onRequestGlobalDelete={isAdmin ? () => setGlobalDeleteProduct(editProduct) : undefined}
        />
      )}
      {priceProduct && (
        <PriceModal product={priceProduct} storeId={selectedStoreId} onClose={() => setPriceProduct(null)} onSaved={() => { setPriceProduct(null); void loadProducts(selectedStoreId, { silent: true }) }} />
      )}
      {showMovesConfirm && pluChanges.length > 0 && (
        <PluMovesConfirmModal
          changes={pluChanges}
          nameOf={nameOf}
          saving={movesSaving}
          error={movesError}
          onConfirm={() => void confirmPluChanges()}
          onCancel={() => setShowMovesConfirm(false)}
        />
      )}
      {syncStoreId && (
        <KretzSyncModal storeId={syncStoreId} store={stores.find(s => s.id === syncStoreId)} onClose={() => setSyncStoreId(null)} />
      )}
      {historyProduct && (
        <PriceHistoryModal product={historyProduct} storeId={selectedStoreId} onClose={() => setHistoryProduct(null)} />
      )}
      {isAdmin && globalDeleteProduct && (
        <GlobalDeleteProductModal
          product={globalDeleteProduct}
          deleting={globalDeleting}
          onConfirm={() => void confirmGlobalDelete()}
          onCancel={() => { if (!globalDeleting) setGlobalDeleteProduct(null) }}
        />
      )}
      {isAdmin && showRevisions && selectedStoreId && (
        <CatalogRevisionsModal
          storeId={selectedStoreId}
          storeName={stores.find(s => s.id === selectedStoreId)?.name ?? ''}
          onClose={() => setShowRevisions(false)}
          onRestored={() => { setShowRevisions(false); void loadProducts(selectedStoreId, { silent: true }) }}
        />
      )}
      {pendingStoreId && (
        <UnsavedChangesModal
          pendingChanges={pendingChanges}
          onSave={() => void handleBulkSave().then(saved => {
            if (saved) setSelectedStoreId(pendingStoreId)
            setPendingStoreId(null)
          })}
          onDiscard={() => {
            exitBulkMode()
            setPendingRepeat(null)
            setSelectedStoreId(pendingStoreId)
            setPendingStoreId(null)
          }}
          onCancel={() => setPendingStoreId(null)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modal crear/editar producto
// ---------------------------------------------------------------------------

interface ProductFormModalProps {
  storeId: string
  stores: StoreRow[]
  product?: AdminProductRow
  /** Productos activos del catálogo: el campo PLU avisa libres y ocupados al instante. */
  catalogProducts?: readonly AdminProductRow[]
  onClose: () => void
  onSaved: () => void
  /** Solo admin en edición: abre la confirmación de baja global (libera el PLU). */
  onRequestGlobalDelete?: () => void
  allowGlobalDelete?: boolean
}

const AUDIT_ACTION_LABELS: Record<CatalogAuditAction, string> = {
  create: 'Alta',
  update_identity: 'Ficha',
  hide_store: 'Oculto',
  show_store: 'Visible',
  retire_global: 'Retiro',
  restore_revision: 'Versión',
}

function CatalogAuditBlock({ productId, storeId, rowBg = 'bg-raised' }: { productId: string; storeId: string; rowBg?: string }) {
  const [rows, setRows] = useState<CatalogAuditRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    window.hw.listCatalogAudit({ productId, storeId }).then(r => {
      if (cancelled) return
      if (r.ok) setRows(r.data)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [productId, storeId])

  if (loading) {
    return <p className="text-xs text-subtle">Cargando actividad…</p>
  }
  if (rows.length === 0) {
    return <p className="text-xs text-subtle">Sin cambios de ficha registrados.</p>
  }

  return (
    <div className="space-y-1.5 max-h-40 overflow-auto">
      {rows.map(row => (
        <div key={row.id} className={`rounded-lg border border-line px-3 py-1.5 ${rowBg}`}>
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 text-2xs font-medium uppercase tracking-wide text-muted">
              {AUDIT_ACTION_LABELS[row.action] ?? row.action}
            </span>
            <p className="min-w-0 flex-1 truncate text-xs text-ink" title={row.summary}>
              {row.summary}
            </p>
          </div>
          <p className="text-2xs text-subtle mt-0.5 truncate" title={`${fmtDate(row.createdAt)} · ${row.actorName}`}>
            {fmtDate(row.createdAt)} · {row.actorName}
          </p>
        </div>
      ))}
    </div>
  )
}

function PriceHistoryBlock({ productId, storeId, rowBg = 'bg-raised' }: { productId: string; storeId: string; rowBg?: string }) {
  const [history, setHistory] = useState<PriceHistoryRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    window.hw.getProductPriceHistory({ productId, storeId }).then(r => {
      if (cancelled) return
      if (r.ok) setHistory(r.data)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [productId, storeId])

  if (loading) {
    return <p className="text-xs text-subtle">Cargando precios…</p>
  }
  if (history.length === 0) {
    return <p className="text-xs text-subtle">Sin historial de precios para este local.</p>
  }

  return (
    <div className="space-y-2 max-h-40 overflow-auto">
      {history.map(h => (
        <div key={h.id} className={h.validTo == null
          ? 'rounded-lg border border-line-accent bg-accent-soft px-3 py-2 text-sm'
          : `rounded-lg border border-line px-3 py-2 text-sm ${rowBg}`}>
          <div className="flex items-center justify-between">
            <span className="font-semibold tabular-nums">{fmtARS(h.price)}</span>
            {h.validTo == null
              ? <span className="text-xs text-success-ink font-medium">Vigente</span>
              : <span className="text-xs text-muted">Hasta {fmtDate(h.validTo)}</span>}
          </div>
          <p className="text-xs text-muted mt-0.5 truncate" title={`Desde ${fmtDate(h.validFrom)} · Por ${h.createdBy}`}>
            Desde {fmtDate(h.validFrom)} · Por {h.createdBy}
          </p>
        </div>
      ))}
    </div>
  )
}

/** Ficha, visibilidad y precios: solo se piden a SQLite al expandir. */
function ProductHistoryDisclosure({ productId, storeId }: { productId: string; storeId: string }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-4 pt-3 border-t border-line">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="text-xs text-muted hover:text-ink transition-colors"
      >
        {open ? 'Ocultar historial' : 'Historial'}
      </button>
      {open && (
        <div className="mt-3 space-y-4 rounded-xl border border-line bg-raised p-4">
          <div>
            <p className="text-xs font-medium text-muted mb-2">Ficha y visibilidad</p>
            <CatalogAuditBlock productId={productId} storeId={storeId} rowBg="bg-input" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted mb-2">Precios de este local</p>
            <PriceHistoryBlock productId={productId} storeId={storeId} rowBg="bg-input" />
          </div>
        </div>
      )}
    </div>
  )
}

const PRODUCT_FIELD =
  'w-full rounded-lg border border-line-strong bg-input px-3 py-2 text-sm text-ink focus:outline-none focus:border-line-accent'

const PRODUCT_PRICE_FIELD =
  'w-28 shrink-0 rounded-lg border border-line-strong bg-input px-2 py-1.5 text-right text-sm text-ink focus:outline-none focus:border-line-accent'

export function ProductFormModal({ storeId, stores, product, catalogProducts, onClose, onSaved, onRequestGlobalDelete, allowGlobalDelete }: ProductFormModalProps) {
  const isEdit = Boolean(product)
  const initialCategory = product?.category ?? 'beef_cut'
  const [name, setName] = useState(product?.name ?? '')
  const [category, setCategory] = useState<AdminProductRow['category']>(initialCategory)
  const [unit, setUnit] = useState<'kg' | 'unit'>(initialCategory === 'bags' ? 'unit' : (product?.unit ?? 'kg'))
  const [pluRaw, setPluRaw] = useState(product?.pluNumber != null ? String(product.pluNumber) : '')
  const [packLabel, setPackLabel] = useState(product?.purchasePackLabel ?? '')
  const [packContentsRaw, setPackContentsRaw] = useState(
    product?.purchasePackContents != null ? String(product.purchasePackContents) : '',
  )
  // Precio solo en creación: un campo compartido o uno por local
  const [samePriceAll, setSamePriceAll] = useState(true)
  const [sharedPriceRaw, setSharedPriceRaw] = useState('')
  const [perStorePriceRaw, setPerStorePriceRaw] = useState<Record<string, string>>(() =>
    Object.fromEntries(stores.map(s => [s.id, ''])),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pluError, setPluError] = useState<string | null>(null)
  const [showPluPicker, setShowPluPicker] = useState(false)
  const pluRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!isEdit || !product) return
    let cancelled = false
    void (async () => {
      const results = await Promise.all(stores.map(s => window.hw.getAllProducts(s.id)))
      if (cancelled) return
      const prices: Record<string, string> = {}
      stores.forEach((s, i) => {
        const res = results[i]
        const row = res?.ok ? res.data.find(p => p.id === product.id) : undefined
        prices[s.id] = row?.price != null ? formatNumericInputValue(String(row.price)) : ''
      })
      setPerStorePriceRaw(prices)
      const vals = Object.values(prices).filter(v => v !== '')
      const allSame = vals.length > 0 && vals.every(v => v === vals[0])
      setSamePriceAll(allSame || stores.length <= 1)
      if (allSame) setSharedPriceRaw(vals[0] ?? '')
      else if (prices[storeId]) setSharedPriceRaw(prices[storeId] ?? '')
    })()
    return () => { cancelled = true }
  }, [isEdit, product, stores, storeId])
  const unitLabel = unit === 'kg' ? 'kg' : 'unidad'
  const sharedPriceValue = parseNumericInput(sharedPriceRaw)
  const anyPriceOverLimit = samePriceAll
    ? (sharedPriceValue !== null && sharedPriceValue > KRETZ_MAX_PRICE)
    : stores.some(s => {
        const v = parseNumericInput(perStorePriceRaw[s.id] ?? '')
        return v !== null && v > KRETZ_MAX_PRICE
      })

  /** Resuelve la lista (storeId, price) a persistir. Vacío = no se toca. 0 = precio abierto. */
  function resolvePriceTargets(): Array<{ storeId: string; price: number }> {
    if (samePriceAll || stores.length <= 1) {
      const price = sharedPriceValue
      if (price === null) return []
      const ids = stores.length <= 1 ? [storeId] : stores.map(s => s.id)
      return ids.map(id => ({ storeId: id, price }))
    }
    const targets: Array<{ storeId: string; price: number }> = []
    for (const s of stores) {
      const price = parseNumericInput(perStorePriceRaw[s.id] ?? '')
      if (price !== null) targets.push({ storeId: s.id, price })
    }
    return targets
  }

  function handleToggleSamePrice(checked: boolean) {
    setSamePriceAll(checked)
    if (checked) {
      // Al unificar: tomar el precio del local actual (o el primero no vacío)
      const fromCurrent = perStorePriceRaw[storeId] ?? ''
      const fromAny = stores.map(s => perStorePriceRaw[s.id] ?? '').find(v => v !== '') ?? ''
      setSharedPriceRaw(fromCurrent || fromAny)
    } else {
      // Al pasar a por-local: precargar todos con el precio compartido
      setPerStorePriceRaw(Object.fromEntries(stores.map(s => [s.id, sharedPriceRaw])))
    }
  }

  function showPluError(message: string) {
    setPluError(message)
    pluRef.current?.focus()
  }

  async function handleSave() {
    setError(null)
    setPluError(null)
    if (!name.trim()) { setError('El nombre es obligatorio.'); return }
    const pluStatus = pluStatusOf(pluRaw, catalogProducts ?? [], product?.id, product?.pluNumber)
    if (pluStatus.kind === 'invalid') {
      showPluError('El PLU tiene que ser un número del 1 al 999, o quedar vacío.')
      return
    }
    if (pluStatus.kind === 'taken') {
      showPluError(`El ${pluStatus.plu} ya lo tiene ${pluStatus.ownerName}. Elegí otro número o dejalo vacío.`)
      return
    }
    const pluNumber = pluRaw !== '' ? parseInt(pluRaw, 10) : null
    const packContents = unit === 'unit' ? parseNumericInput(packContentsRaw) : null
    const packLabelValue = unit === 'unit' && packContents != null && packContents > 0
      ? (packLabel.trim() || 'Cajón')
      : null
    const packContentsValue = unit === 'unit' && packContents != null && packContents > 0 ? packContents : null
    setSaving(true)
    let productId: string | undefined
    if (isEdit && product) {
      const payload: UpdateProductPayload = { id: product.id }
      if (name !== product.name) payload.name = name
      if (category !== product.category) payload.category = category
      if (unit !== product.unit) payload.unit = unit
      if (pluNumber !== product.pluNumber) payload.pluNumber = pluNumber
      if (packLabelValue !== (product.purchasePackLabel ?? null)) payload.purchasePackLabel = packLabelValue
      if (packContentsValue !== (product.purchasePackContents ?? null)) payload.purchasePackContents = packContentsValue
      const r = await window.hw.updateProduct(payload)
      if (!r.ok) {
        if (r.code === 'PLU_CONFLICT') showPluError(r.error)
        else setError(r.error)
        setSaving(false)
        return
      }
      productId = product.id
    } else {
      const payload: CreateProductPayload = {
        name: name.trim(),
        category,
        unit,
        pluNumber,
        purchasePackLabel: packLabelValue,
        purchasePackContents: packContentsValue,
      }
      const r = await window.hw.createProduct(payload)
      if (!r.ok) {
        if (r.code === 'PLU_CONFLICT') showPluError(r.error)
        else setError(r.error)
        setSaving(false)
        return
      }
      productId = r.data.id
    }

    // Aplicar precios por local (alta y edición)
    if (productId) {
      const targets = resolvePriceTargets()
      const byStore = new Map<string, { productId: string; price: number }[]>()
      for (const t of targets) {
        const list = byStore.get(t.storeId) ?? []
        list.push({ productId, price: t.price })
        byStore.set(t.storeId, list)
      }
      for (const [targetStoreId, items] of byStore) {
        const pr = await window.hw.setProductPrices({ storeId: targetStoreId, items })
        if (!pr.ok) {
          setError(`No se pudo guardar el precio en un local: ${pr.error}`)
          setSaving(false)
          return
        }
      }
    }

    setSaving(false)
    onSaved()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? 'Editar producto' : 'Nuevo producto'}
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} onClick={() => void handleSave()}>Guardar</Button>
        </>
      }
    >
        <div className="space-y-4">
          <div className="space-y-4 rounded-xl border border-line bg-raised p-4">
            <Field label="Nombre">
              <input type="text" value={name} onChange={e => setName(e.target.value)}
                maxLength={100}
                className={PRODUCT_FIELD}
                placeholder="Nombre del producto" autoFocus />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Categoría">
                <select
                  value={category}
                  onChange={e => {
                    const next = e.target.value as AdminProductRow['category']
                    setCategory(next)
                    if (next === 'bags') setUnit('unit')
                  }}
                  className={PRODUCT_FIELD}>
                  {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="Unidad">
                <select
                  value={unit}
                  disabled={category === 'bags'}
                  title={category === 'bags' ? 'Las bolsas se venden por unidad' : undefined}
                  onChange={e => {
                    const next = e.target.value as 'kg' | 'unit'
                    setUnit(next)
                    if (next === 'kg') {
                      setPackLabel('')
                      setPackContentsRaw('')
                    }
                  }}
                  className={`${PRODUCT_FIELD} disabled:opacity-70`}>
                  {category !== 'bags' && <option value="kg">kg (pesable)</option>}
                  <option value="unit">Unidad</option>
                </select>
              </Field>
            </div>
            {unit === 'unit' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Pack de compra (opcional)">
                  <input
                    type="text"
                    value={packLabel}
                    onChange={e => setPackLabel(e.target.value.slice(0, 40))}
                    maxLength={40}
                    className={PRODUCT_FIELD}
                    placeholder="Cajón"
                  />
                </Field>
                <Field label="Unidades por pack">
                  <NumericInput
                    value={packContentsRaw}
                    onChange={setPackContentsRaw}
                    className={PRODUCT_FIELD}
                    placeholder="12"
                  />
                </Field>
              </div>
            )}
            <PluField
              ref={pluRef}
              value={pluRaw}
              onChange={v => { setPluRaw(v); setPluError(null) }}
              category={category}
              catalogProducts={catalogProducts}
              ownProductId={product?.id}
              ownPlu={product?.pluNumber}
              error={pluError}
              onOpenMap={catalogProducts ? () => setShowPluPicker(true) : undefined}
              className={PRODUCT_FIELD}
            />
          </div>
          <div className="space-y-3 rounded-xl border border-line bg-raised p-4">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <p className="text-xs font-medium text-muted shrink-0">
                  Precio ($/{unitLabel}{isEdit ? '' : ', opcional'})
                </p>
                {stores.length > 1 && (
                  <label className="flex items-center gap-1.5 cursor-pointer select-none min-w-0">
                    <input
                      type="checkbox"
                      checked={samePriceAll}
                      onChange={e => handleToggleSamePrice(e.target.checked)}
                      className="shrink-0 accent-accent"
                    />
                    <span className="text-xs text-ink truncate" title="Usar el mismo precio en todos los locales">
                      Mismo precio en todos
                    </span>
                  </label>
                )}
              </div>

              {(samePriceAll || stores.length <= 1) ? (
                <NumericInput value={sharedPriceRaw} onChange={setSharedPriceRaw}
                  className={PRODUCT_FIELD}
                  placeholder="En blanco = sin precio. 0 = precio abierto en la balanza" />
              ) : (
                <div className="divide-y divide-line">
                  {stores.map(s => (
                    <div key={s.id} className="flex items-center gap-2 min-w-0 py-2 first:pt-0 last:pb-0">
                      <span className="min-w-0 flex-1 truncate text-sm text-ink" title={s.name}>{s.name}</span>
                      <NumericInput
                        value={perStorePriceRaw[s.id] ?? ''}
                        onChange={v => setPerStorePriceRaw(prev => ({ ...prev, [s.id]: v }))}
                        className={PRODUCT_PRICE_FIELD}
                        placeholder="—"
                      />
                    </div>
                  ))}
                </div>
              )}

              {anyPriceOverLimit && (
                <p className="text-xs text-warning">
                  Un precio supera ${KRETZ_MAX_PRICE.toLocaleString('es-AR')} — ese local no podrá cargar el producto en la balanza.
                </p>
              )}
              {!samePriceAll && stores.length > 1 && (
                <p className="text-xs text-subtle">En blanco queda sin precio y no se carga en la balanza. 0 sí se carga: en la balanza se puede escribir el importe a mano.</p>
              )}
            </div>
        </div>
        {error && <div className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</div>}
        {showPluPicker && catalogProducts && (
          <PluPickerModal
            products={catalogProducts}
            category={category}
            ownProductId={product?.id}
            onPick={n => {
              setPluRaw(String(n))
              setPluError(null)
              setShowPluPicker(false)
              requestAnimationFrame(() => pluRef.current?.focus())
            }}
            onClose={() => setShowPluPicker(false)}
          />
        )}
        {isEdit && product && (
          <ProductHistoryDisclosure productId={product.id} storeId={storeId} />
        )}

        {isEdit && allowGlobalDelete && onRequestGlobalDelete && (
          <div className="mt-5 pt-4 border-t border-line">
            <p className="text-xs text-subtle mb-2">Todos los locales</p>
            <button
              type="button"
              onClick={onRequestGlobalDelete}
              className="w-full rounded-xl border border-line bg-panel px-3 py-2.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/10"
            >
              Quitar del catálogo (libera el PLU en todos los locales)
            </button>
          </div>
        )}

        {isEdit && !allowGlobalDelete && product && (
          <div className="mt-5 pt-4 border-t border-line">
            <p className="text-xs text-subtle mb-2">Este local</p>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                void (async () => {
                  setSaving(true)
                  setError(null)
                  const next = !product.available
                  const r = await window.hw.setProductAvailability({
                    productId: product.id,
                    storeId,
                    available: next,
                  })
                  setSaving(false)
                  if (!r.ok) { setError(r.error); return }
                  onSaved()
                })()
              }}
              className="w-full rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink transition-colors hover:bg-hover"
            >
              {product.available ? 'Quitar de este local' : 'Mostrar en este local'}
            </button>
          </div>
        )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal cambio de precio
// ---------------------------------------------------------------------------

interface PriceModalProps {
  product: AdminProductRow
  storeId: string
  onClose: () => void
  onSaved: () => void
}

export function PriceModal({ product, storeId, onClose, onSaved }: PriceModalProps) {
  const [priceRaw, setPriceRaw] = useState(product.price != null ? formatNumericInputValue(String(product.price)) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const priceValue = parseNumericInput(priceRaw)
  const priceOverLimit = priceValue !== null && priceValue > KRETZ_MAX_PRICE

  async function handleSave() {
    setError(null)
    const price = priceRaw.trim() === '' ? null : parseNumericInput(priceRaw)
    if (priceRaw.trim() !== '' && price === null) { setError('Ingresá un precio válido.'); return }
    setSaving(true)
    const r = await window.hw.setProductPrice({ productId: product.id, storeId, price })
    if (!r.ok) { setError(r.error); setSaving(false); return }
    setSaving(false)
    onSaved()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Cambiar precio"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} onClick={() => void handleSave()}>Confirmar</Button>
        </>
      }
    >
        <p className="mb-4 truncate text-sm text-muted" title={product.name}>{product.name}</p>
        <Field label={`Precio ($/${product.unit === 'kg' ? 'kg' : 'unidad'})`}>
          <NumericInput value={priceRaw} onChange={setPriceRaw}
            className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:outline-none focus:border-line-accent"
            placeholder="0" autoFocus />
        </Field>
        {product.price != null && <p className="mt-1 text-xs text-muted">Precio actual: {fmtARS(product.price)}</p>}
        {priceValue === 0 && (
          <p className="mt-2 text-xs text-subtle">
            Con $0 la balanza deja escribir el importe en el ticket. El PLU sí se carga.
          </p>
        )}
        {priceOverLimit && (
          <p className="mt-2 text-xs text-warning">
            El precio supera ${KRETZ_MAX_PRICE.toLocaleString('es-AR')} — este producto no podrá cargarse en la balanza.
          </p>
        )}
        <p className="mt-2 text-xs text-subtle">Dejá el campo en blanco para quitar el precio. Ese PLU no se carga en la balanza.</p>
        {error && <div className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal historial de precios (auditoría)
// ---------------------------------------------------------------------------

interface PriceHistoryModalProps {
  product: AdminProductRow
  storeId: string
  onClose: () => void
}

export function PriceHistoryModal({ product, storeId, onClose }: PriceHistoryModalProps) {
  return (
    <Modal
      open
      onClose={onClose}
      title="Historial"
      footer={<Button variant="secondary" className="mr-auto" onClick={onClose}>Cerrar</Button>}
    >
        <p className="mb-4 truncate text-sm text-muted" title={product.name}>{product.name}</p>
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Precios de este local</p>
            <PriceHistoryBlock productId={product.id} storeId={storeId} />
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Ficha y visibilidad</p>
            <CatalogAuditBlock productId={product.id} storeId={storeId} />
          </div>
        </div>
    </Modal>
  )
}

interface CatalogRevisionsModalProps {
  storeId: string
  storeName: string
  onClose: () => void
  onRestored: () => void
}

function CatalogRevisionsModal({ storeId, storeName, onClose, onRestored }: CatalogRevisionsModalProps) {
  const [rows, setRows] = useState<CatalogRevisionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  useEffect(() => {
    window.hw.listCatalogRevisions({ storeId }).then(r => {
      if (r.ok) setRows(r.data)
      else setError(r.error)
      setLoading(false)
    })
  }, [storeId])

  async function handleRestore(revisionId: string) {
    setRestoringId(revisionId)
    setError(null)
    const r = await window.hw.restoreCatalogRevision({ storeId, revisionId })
    setRestoringId(null)
    if (r.ok) onRestored()
    else setError(r.error)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Versiones del catálogo"
      footer={<Button variant="secondary" className="mr-auto" onClick={onClose}>Cerrar</Button>}
    >
        <p className="mb-4 truncate text-sm text-muted" title={storeName}>
          {storeName || 'Local seleccionado'} — se guarda una copia antes de cada confirmación de precios. Máximo 10.
        </p>

        {loading ? (
          <div className="flex justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-line-strong border-t-transparent" />
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Todavía no hay versiones. Cada vez que confirmes un cambio de precios se guarda la copia anterior.
          </p>
        ) : (
          <div className="max-h-80 space-y-2 overflow-auto">
            {rows.map(row => (
              <div key={row.id} className="rounded-lg border border-line bg-raised px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-ink" title={fmtDate(row.archivedAt)}>
                      {fmtDate(row.archivedAt)}
                    </p>
                    <p className="text-xs text-muted">{row.productCount} productos</p>
                  </div>
                  {confirmId === row.id ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="ghost" size="sm" disabled={restoringId !== null} onClick={() => setConfirmId(null)}>
                        No
                      </Button>
                      <Button size="sm" disabled={restoringId !== null} onClick={() => void handleRestore(row.id)}>
                        {restoringId === row.id ? '…' : 'Sí, restaurar'}
                      </Button>
                    </div>
                  ) : (
                    <Button variant="secondary" size="sm" disabled={restoringId !== null} onClick={() => setConfirmId(row.id)}>
                      Restaurar
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Helpers de UI
// ---------------------------------------------------------------------------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-muted">{label}</label>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modal baja global del catálogo (libera el PLU)
// ---------------------------------------------------------------------------

interface GlobalDeleteProductModalProps {
  product: AdminProductRow
  deleting: boolean
  onConfirm: () => void
  onCancel: () => void
}

function GlobalDeleteProductModal({ product, deleting, onConfirm, onCancel }: GlobalDeleteProductModalProps) {
  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      title="Quitar del catálogo"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onCancel} disabled={deleting}>Cancelar</Button>
          <Button variant="danger" loading={deleting} onClick={onConfirm}>Quitar y liberar PLU</Button>
        </>
      }
    >
        <p className="mb-1 text-sm text-muted">
          ¿Quitar{' '}
          <span className="inline-block max-w-full truncate align-bottom font-medium text-ink" title={product.name}>
            {product.name}
          </span>
          {' '}del catálogo?
        </p>
        <p className="mb-3 text-xs text-warning">
          Desaparece de todos los locales y libera el PLU {product.pluNumber ?? '—'}.
          Usalo para productos de prueba o fichas que no deberían existir.
        </p>
        <p className="text-xs text-muted">
          Si el producto se vende en otro local, no lo quites: sacalo solo de la venta de este local.
        </p>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal cambios sin guardar (al cambiar de local en modo masivo)
// ---------------------------------------------------------------------------

interface UnsavedChangesModalProps {
  pendingChanges: number
  onSave: () => void
  onDiscard: () => void
  onCancel: () => void
}

function UnsavedChangesModal({ pendingChanges, onSave, onDiscard, onCancel }: UnsavedChangesModalProps) {
  return (
    <Modal open onClose={onCancel} size="sm" title="Cambios sin guardar">
        <p className="mb-4 text-sm text-muted">
          Tenés {pendingChanges} cambio{pendingChanges !== 1 ? 's' : ''} de precio sin guardar en este local.
          ¿Qué querés hacer antes de cambiar de local?
        </p>
        <div className="space-y-2">
          <Button fullWidth onClick={onSave}>
            Guardar cambios y continuar
          </Button>
          <Button fullWidth variant="danger" onClick={onDiscard}>
            Descartar cambios y continuar
          </Button>
          <Button fullWidth variant="ghost" onClick={onCancel}>
            Cancelar (quedarme en este local)
          </Button>
        </div>
    </Modal>
  )
}
