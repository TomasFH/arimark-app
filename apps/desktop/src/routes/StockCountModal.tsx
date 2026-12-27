/**
 * Formulario de conteo de stock (dominical / periódico).
 * kg → se persisten en gramos; unidades enteras con NumericInput.
 * Fila vacía = no se contó, no se guarda. 0 = se contó y no queda.
 * X / Esc / clic fuera: guarda y cierra. Cancelar: borra el borrador (con confirmación si hay datos).
 * Un conteo finalizado se puede seguir editando mientras la caja no esté cerrada (cajera) o siempre (admin).
 */
import { useEffect, useRef, useState } from 'react'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'
import { todayLocalYmd, toLocalDate } from '../lib/datetime'
import { useCatalogSyncReload } from '../lib/useCatalogSyncReload'
import {
  applyKgDelta,
  applyUnitsDelta,
  parseDecimalInput,
  parseNumericInput,
} from '../lib/numericInput'
import { countKgText, countUnitsText } from '../lib/stockCount'
import type { CreateStockCountItemPayload, ProductRow, StockCountItemRow, StoreRow } from '../types/hw-api'
import { ModalCloseButton, ModalLayer } from '../components/ui'

interface Props {
  onClose: () => void
  /** Local a asociar. Cajera: el del turno. Admin: obligatorio elegir si se omite. */
  storeId?: string
  /** Fecha del conteo YYYY-MM-DD; default hoy local. */
  countDate?: string
  onSaved?: (countId: string) => void
}

interface DraftRow {
  product: ProductRow
  kgText: string
  unitsText: string
  notes: string
}

type AdjustState = {
  productId: string
  kind: 'kg' | 'units'
  direction: 'add' | 'subtract'
}

function kgToGrams(kg: number): number {
  return Math.round(kg * 1000)
}

function emptyRows(products: ProductRow[]): DraftRow[] {
  return products.map(product => ({
    product,
    kgText: '',
    unitsText: '',
    notes: '',
  }))
}

function overlayItems(products: ProductRow[], items: StockCountItemRow[]): DraftRow[] {
  const byId = new Map(items.flatMap(i => (i.catalogProductId ? [[i.catalogProductId, i] as const] : [])))
  // Renglones de antes, sin número interno: por PLU o por nombre.
  const old = items.filter(i => !i.catalogProductId)
  const byPlu = new Map(old.map(i => [i.productId, i]))
  const byName = new Map(old.map(i => [i.productName.trim().toLowerCase(), i]))
  return products.map(product => {
    const saved = byId.get(product.id)
      ?? byPlu.get(product.pluNumber)
      ?? byName.get(product.name.trim().toLowerCase())
    return {
      product,
      kgText: countKgText(saved?.quantityKg),
      unitsText: countUnitsText(saved?.quantityUnits),
      notes: saved?.notes ?? '',
    }
  })
}

function rowHasValue(row: DraftRow): boolean {
  return Boolean(row.kgText.trim() || row.unitsText.trim() || row.notes.trim())
}

function countedAmount(row: DraftRow): number | null {
  return row.product.unit === 'kg' ? parseDecimalInput(row.kgText) : parseNumericInput(row.unitsText)
}

export default function StockCountModal({ onClose, storeId, countDate, onSaved }: Props) {
  const date = countDate ?? todayLocalYmd()
  const dateLabel = toLocalDate(`${date}T12:00:00.000Z`)

  const [rows, setRows] = useState<DraftRow[]>([])
  const [catalog, setCatalog] = useState<ProductRow[]>([])
  const [stores, setStores] = useState<StoreRow[]>([])
  const [chosenStoreId, setChosenStoreId] = useState(storeId ?? '')
  const [draftId, setDraftId] = useState<string | null>(null)
  const [countStatus, setCountStatus] = useState<'draft' | 'final' | null>(null)
  const [recordedBy, setRecordedBy] = useState<string | null>(null)
  const [recordedByName, setRecordedByName] = useState<string | null>(null)
  const [lastEditedBy, setLastEditedBy] = useState<string | null>(null)
  const [lastEditedByName, setLastEditedByName] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successId, setSuccessId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [adjust, setAdjust] = useState<AdjustState | null>(null)
  const [deltaText, setDeltaText] = useState('')
  const [confirmFinalize, setConfirmFinalize] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [storePrompt, setStorePrompt] = useState(false)

  const listRef = useRef<HTMLDivElement>(null)
  const storePickerRef = useRef<HTMLDivElement>(null)
  const loadedStoreRef = useRef<string | null>(null)
  const rowsRef = useRef<DraftRow[]>([])
  const draftIdRef = useRef<string | null>(null)
  const countStatusRef = useRef<'draft' | 'final' | null>(null)
  const dirtyRef = useRef(false)
  const persistInFlightRef = useRef<Promise<string | null> | null>(null)
  const discardRequestedRef = useRef(false)
  const needsStorePicker = !storeId
  const effectiveStoreId = storeId || chosenStoreId
  const storeName = stores.find(s => s.id === effectiveStoreId)?.name
  const hasProgress = rows.some(rowHasValue)
  const countedRows = rows.filter(row => countedAmount(row) !== null).length
  const editedBySomeoneElse = Boolean(
    lastEditedBy && recordedBy && lastEditedBy !== recordedBy,
  )

  rowsRef.current = rows
  draftIdRef.current = draftId
  countStatusRef.current = countStatus

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      setError(null)
      const [prodRes, storesRes] = await Promise.all([
        window.hw.getProducts(),
        window.hw.getStores({ includeArchived: false }),
      ])
      if (cancelled) return
      if (storesRes.ok) {
        setStores(storesRes.data.filter(s => !s.archivedAt))
      }
      if (!prodRes.ok) {
        setLoading(false)
        setError(prodRes.error ?? 'Error al cargar productos.')
        return
      }
      const sorted = [...prodRes.data].sort((a, b) => a.pluNumber - b.pluNumber || a.name.localeCompare(b.name, 'es-AR'))
      setCatalog(sorted)
      if (!storeId || sorted.length === 0) {
        setRows(emptyRows(sorted))
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useCatalogSyncReload(() => {
    void window.hw.getProducts().then(res => {
      if (!res.ok) return
      const sorted = [...res.data].sort((a, b) => a.pluNumber - b.pluNumber || a.name.localeCompare(b.name, 'es-AR'))
      setCatalog(sorted)
    })
  })

  useEffect(() => {
    if (!effectiveStoreId || catalog.length === 0) return
    if (loadedStoreRef.current === effectiveStoreId && dirtyRef.current) return
    let cancelled = false
    setLoading(true)
    void (async () => {
      // Si hoy ya se contó en otra PC, se sigue ese conteo en lugar de empezar otro.
      await window.hw.syncStockCounts()
      if (cancelled) return
      const res = await window.hw.getDraftStockCount({
        ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
        countDate: date,
      })
      if (cancelled) return
      if (res.ok && res.data) {
        setDraftId(res.data.id)
        setCountStatus(res.data.status)
        setRecordedBy(res.data.recordedBy)
        setRecordedByName(res.data.recordedByName)
        setLastEditedBy(res.data.lastEditedBy)
        setLastEditedByName(res.data.lastEditedByName)
        setRows(overlayItems(catalog, res.data.items))
        dirtyRef.current = false
      } else {
        setDraftId(null)
        setCountStatus(null)
        setRecordedBy(null)
        setRecordedByName(null)
        setLastEditedBy(null)
        setLastEditedByName(null)
        if (loadedStoreRef.current) {
          setRows(emptyRows(catalog))
        } else {
          setRows(prev => (prev.some(rowHasValue) ? prev : emptyRows(catalog)))
        }
      }
      loadedStoreRef.current = effectiveStoreId
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [effectiveStoreId, catalog, date])

  const searchNorm = search.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 })
  }, [searchNorm])

  useEffect(() => {
    if (loading || !effectiveStoreId || confirmCancel || confirmFinalize) return
    if (!dirtyRef.current || discardRequestedRef.current) return
    if (countStatusRef.current === 'final') return
    if (!rows.some(rowHasValue)) return
    const timer = window.setTimeout(() => {
      void persist('draft', { silent: true })
    }, 500)
    return () => window.clearTimeout(timer)
    // persist lee refs actuales; no incluirla en deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, effectiveStoreId, loading, confirmCancel, confirmFinalize])

  function updateRow(productId: string, patch: Partial<Pick<DraftRow, 'kgText' | 'unitsText' | 'notes'>>) {
    dirtyRef.current = true
    setRows(prev =>
      prev.map(r => (r.product.id === productId ? { ...r, ...patch } : r)),
    )
    setError(null)
  }

  function requireStore(): boolean {
    if (effectiveStoreId) return true
    const message = 'Elegí un local arriba para poder guardar o finalizar el conteo.'
    setError(message)
    setStorePrompt(true)
    storePickerRef.current?.scrollIntoView({ block: 'nearest' })
    return false
  }

  const filteredRows = searchNorm
    ? rows.filter(r => {
        const name = r.product.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        const plu = String(r.product.pluNumber)
        return name.includes(searchNorm) || plu.includes(searchNorm)
      })
    : rows

  function collectItemsFrom(source: DraftRow[]): CreateStockCountItemPayload[] | null {
    const items: CreateStockCountItemPayload[] = []
    for (const row of source) {
      const kg = row.kgText.trim() ? parseDecimalInput(row.kgText) : null
      const units = row.unitsText.trim() ? parseNumericInput(row.unitsText) : null

      if (row.kgText.trim() && (kg === null || kg < 0)) {
        setError(`Cantidad en kg inválida para ${row.product.name}.`)
        return null
      }
      if (row.unitsText.trim() && (units === null || units < 0)) {
        setError(`Unidades inválidas para ${row.product.name}.`)
        return null
      }

      const grams = kg != null ? kgToGrams(kg) : null
      const unitsVal = units
      if (grams == null && unitsVal == null) continue

      items.push({
        catalogProductId: row.product.id,
        productId: row.product.pluNumber,
        productName: row.product.name,
        quantityKg: grams,
        quantityUnits: unitsVal,
        notes: row.notes.trim() || null,
      })
    }
    return items
  }

  async function persist(
    status: 'draft' | 'final',
    opts?: { silent?: boolean },
  ): Promise<string | null> {
    if (discardRequestedRef.current) return null
    setError(null)
    if (!requireStore()) return null

    const items = collectItemsFrom(rowsRef.current)
    if (items === null) return null

    if (status === 'final' && items.length === 0) {
      setError('Completá al menos un producto con cantidad.')
      return null
    }
    if (status === 'draft' && items.length === 0 && !draftIdRef.current) {
      return 'skipped'
    }

    const saveAs: 'draft' | 'final' =
      countStatusRef.current === 'final' ? 'final' : status

    if (!opts?.silent) setSaving(true)
    const run = (async (): Promise<string | null> => {
      const res = await window.hw.createStockCount({
        id: draftIdRef.current ?? undefined,
        countDate: date,
        storeId: effectiveStoreId,
        items,
        status: saveAs,
      })
      if (discardRequestedRef.current) return null
      if (!res.ok) {
        if (res.code === 'NO_SHIFT') {
          setError('Se necesita un turno abierto para registrar el conteo (cajera).')
        } else {
          setError(res.error ?? 'No se pudo guardar el conteo.')
        }
        return null
      }

      draftIdRef.current = res.data.id
      countStatusRef.current = res.data.status
      setDraftId(res.data.id)
      setCountStatus(res.data.status)
      setRecordedBy(res.data.recordedBy)
      setRecordedByName(res.data.recordedByName)
      setLastEditedBy(res.data.lastEditedBy)
      setLastEditedByName(res.data.lastEditedByName)
      dirtyRef.current = false
      return res.data.id
    })()
    persistInFlightRef.current = run
    const result = await run
    if (persistInFlightRef.current === run) persistInFlightRef.current = null
    if (!opts?.silent) setSaving(false)
    return result
  }

  function handleCancelClick() {
    if (saving) return
    const loadedFinal = countStatus === 'final'
    if (loadedFinal) {
      if (!dirtyRef.current) {
        onClose()
        return
      }
      setConfirmCancel(true)
      return
    }
    if (!hasProgress && !draftId) {
      onClose()
      return
    }
    setConfirmCancel(true)
  }

  async function handleCancelConfirm() {
    discardRequestedRef.current = true
    if (persistInFlightRef.current) {
      await persistInFlightRef.current
    }
    const idToDiscard = countStatusRef.current === 'final' ? null : draftIdRef.current
    if (idToDiscard) {
      setSaving(true)
      const res = await window.hw.discardStockCountDraft({ stockCountId: idToDiscard })
      setSaving(false)
      if (!res.ok && res.code !== 'NOT_FOUND') {
        discardRequestedRef.current = false
        setError(res.error ?? 'No se pudo cancelar el conteo.')
        setConfirmCancel(false)
        return
      }
    }
    setConfirmCancel(false)
    onClose()
  }

  function handleFinalizeClick() {
    if (!requireStore()) return
    const items = collectItemsFrom(rowsRef.current)
    if (items === null) return
    if (items.length === 0) {
      setError('Completá al menos un producto con cantidad.')
      return
    }
    setConfirmFinalize(true)
  }

  async function handleFinalizeConfirm() {
    const id = await persist('final')
    if (!id || id === 'skipped') return
    setConfirmFinalize(false)
    setSuccessId(id)
    onSaved?.(id)
  }

  async function handleSaveAndClose() {
    if (saving) return
    const currentHasProgress = rowsRef.current.some(rowHasValue)
    if (currentHasProgress && !effectiveStoreId) {
      requireStore()
      return
    }
    // Mirar un conteo ya registrado y cerrarlo no cuenta como corrección.
    const untouchedFinal = countStatusRef.current === 'final' && !dirtyRef.current
    if (!untouchedFinal && (currentHasProgress || countStatusRef.current === 'final')) {
      const id = await persist(countStatusRef.current === 'final' ? 'final' : 'draft')
      if (id === null) return
      if (id !== 'skipped') onSaved?.(id)
    }
    onClose()
  }

  async function selectStore(nextId: string) {
    if (nextId === chosenStoreId || saving) return
    if (hasProgress && chosenStoreId) {
      const id = await persist('draft')
      if (id === null) return
    }
    setChosenStoreId(nextId)
    setError(null)
    setStorePrompt(false)
    setAdjust(null)
    setDeltaText('')
  }

  function toggleAdjust(productId: string, kind: 'kg' | 'units', direction: 'add' | 'subtract') {
    if (adjust?.productId === productId && adjust.kind === kind && adjust.direction === direction) {
      setAdjust(null)
      setDeltaText('')
      return
    }
    setAdjust({ productId, kind, direction })
    setDeltaText('')
    setError(null)
  }

  function applyAdjust(row: DraftRow) {
    if (!adjust || adjust.productId !== row.product.id) return
    const sign = adjust.direction === 'add' ? 1 : -1
    if (adjust.kind === 'kg') {
      const next = applyKgDelta(row.kgText, deltaText, sign)
      if (next === null) {
        setError('Indicá cuántos kg sumar o restar.')
        return
      }
      updateRow(row.product.id, { kgText: next || '0' })
    } else {
      const next = applyUnitsDelta(row.unitsText, deltaText, sign)
      if (next === null) {
        setError('Indicá cuántas unidades sumar o restar.')
        return
      }
      updateRow(row.product.id, { unitsText: next || '0' })
    }
    setAdjust(null)
    setDeltaText('')
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || saving) return
      if (adjust) {
        setAdjust(null)
        setDeltaText('')
        return
      }
      if (confirmCancel) {
        setConfirmCancel(false)
        return
      }
      if (confirmFinalize) {
        setConfirmFinalize(false)
        return
      }
      if (successId) {
        onClose()
        return
      }
      e.preventDefault()
      void handleSaveAndClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <ModalLayer
      onClose={() => { if (!saving) void handleSaveAndClose() }}
      escape={false}
      overlay={!saving}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="flex flex-col bg-panel border border-line rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh]">
        <div className="flex items-center justify-between gap-2 min-w-0 border-b border-line px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-ink truncate">Conteo de stock</h2>
            <p className="text-2xs text-muted mt-0.5 truncate" title={storeName ? `${dateLabel} · ${storeName}` : dateLabel}>
              {dateLabel}
              {storeName ? ` · ${storeName}` : ''}
              {countStatus === 'draft' ? ' · Borrador' : countStatus === 'final' ? ' · Registrado' : ''}
            </p>
          </div>
          <ModalCloseButton onClick={() => void handleSaveAndClose()} disabled={saving} />
        </div>

        {successId ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <p className="text-success-ink font-medium">
              {countStatus === 'final' && lastEditedBy && recordedBy && lastEditedBy !== recordedBy
                ? 'Conteo actualizado'
                : 'Conteo finalizado'}
            </p>
            <p className="text-xs text-muted">
              Quedó registrado para {dateLabel}
              {storeName ? ` · ${storeName}` : ''}.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 rounded-lg px-4 py-2 text-sm font-medium bg-accent hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] text-accent-fg"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <>
            <div className="shrink-0 px-4 pt-3 pb-2 bg-panel border-b border-line space-y-2">
              {needsStorePicker && (
                <div
                  ref={storePickerRef}
                  className={`rounded-lg p-2 -mx-1 ${
                    storePrompt
                      ? 'ring-2 ring-amber-500/80 bg-warning-soft'
                      : ''
                  }`}
                >
                  <p className={`text-2xs mb-1.5 ${storePrompt ? 'text-warning font-medium' : 'text-muted'}`}>
                    {storePrompt
                      ? 'Elegí un local para guardar este conteo'
                      : 'Local de este conteo'}
                  </p>
                  {stores.length === 0 && !loading ? (
                    <p className="text-xs text-muted">No hay locales activos.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {stores.map(s => {
                        const selected = chosenStoreId === s.id
                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={saving}
                            onClick={() => void selectStore(s.id)}
                            title={s.name}
                            className={`min-w-0 max-w-full truncate rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'border-success/40 bg-success/10 text-success-ink'
                                : storePrompt
                                  ? 'border-amber-600/70 bg-hover text-ink hover:border-amber-400'
                                  : 'border-line bg-hover text-ink hover:border-success/40'
                            }`}
                          >
                            {s.name}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {storePrompt && error && (
                    <p className="text-xs text-warning mt-2">{error}</p>
                  )}
                </div>
              )}
              {countStatus === 'draft' && draftId && (
                <p className="text-2xs text-warning">
                  Borrador guardado. Cerrá con la X para seguir cobrando y reanudar después. Finalizalo antes del cierre de caja.
                </p>
              )}
              {editedBySomeoneElse && (
                <p className="text-2xs text-warning" title={lastEditedByName ?? undefined}>
                  Anotó {recordedByName ?? 'la cajera'}. Editado después por {lastEditedByName ?? 'otra persona'}.
                </p>
              )}
              <p className="text-2xs text-muted">
                Si no queda nada, poné 0. Lo que dejes vacío figura como no contado.
              </p>
              {!loading && rows.length > 0 && (
                <>
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    maxLength={100}
                    placeholder="Buscar producto o PLU…"
                    disabled={saving}
                    className="w-full rounded-lg bg-hover border border-line px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                  />
                  <p className="text-2xs text-muted">
                    {countedRows === 1 ? '1 producto contado' : `${countedRows} productos contados`}
                    {searchNorm ? ` · ${filteredRows.length} de ${rows.length} en la búsqueda` : ''}
                  </p>
                </>
              )}
            </div>
            <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2 min-h-0">

              {loading && (
                <p className="text-sm text-muted text-center py-8">Cargando productos…</p>
              )}

              {!loading && rows.length === 0 && !error && (
                <p className="text-sm text-muted text-center py-8">No hay productos en el catálogo.</p>
              )}

              {!loading && filteredRows.length === 0 && rows.length > 0 && (
                <p className="text-sm text-muted text-center py-6">Ningún producto coincide con la búsqueda.</p>
              )}

              {!loading &&
                filteredRows.map(row => {
                  const isAdjusting = adjust?.productId === row.product.id
                  return (
                    <div
                      key={row.product.id}
                      className="rounded-xl border border-line bg-hover px-3 py-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0 text-2xs text-muted tabular-nums w-8">
                          {row.product.pluNumber}
                        </span>
                        <p className="min-w-0 flex-1 text-sm text-ink truncate" title={row.product.name}>
                          {row.product.name}
                        </p>
                        {countedAmount(row) === 0 && (
                          <span className="shrink-0 rounded-md border border-line-strong bg-raised px-1.5 py-0.5 text-2xs font-medium text-ink">
                            No queda
                          </span>
                        )}
                        <span className="shrink-0 text-2xs text-subtle uppercase">
                          {row.product.unit === 'kg' ? 'kg' : 'unid.'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {(row.product.unit === 'kg' || row.product.unit === 'unit') && (
                          <>
                            {row.product.unit === 'kg' ? (
                              <div className="col-span-1">
                                <label className="block text-2xs text-muted mb-0.5">Kg anotados</label>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleAdjust(row.product.id, 'kg', 'subtract')}
                                    className={`shrink-0 h-8 w-8 rounded-lg border text-ink hover:bg-hover disabled:opacity-50 ${
                                      isAdjusting && adjust.direction === 'subtract'
                                        ? 'border-success/40 bg-raised text-success-ink'
                                        : 'border-line'
                                    }`}
                                    title="Restar un peso de lo anotado"
                                  >
                                    −
                                  </button>
                                  <DecimalInput
                                    value={row.kgText}
                                    onChange={v => updateRow(row.product.id, { kgText: v })}
                                    maxDecimals={3}
                                    weightMode
                                    disabled={saving}
                                    placeholder="Sin contar"
                                    className="min-w-0 flex-1 rounded-lg bg-raised border border-line px-2.5 py-1.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                  />
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleAdjust(row.product.id, 'kg', 'add')}
                                    className={`shrink-0 h-8 w-8 rounded-lg border text-ink hover:bg-hover disabled:opacity-50 ${
                                      isAdjusting && adjust.direction === 'add'
                                        ? 'border-success/40 bg-raised text-success-ink'
                                        : 'border-line'
                                    }`}
                                    title="Sumar un peso a lo anotado"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="col-span-1">
                                <label className="block text-2xs text-muted mb-0.5">Unidades anotadas</label>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleAdjust(row.product.id, 'units', 'subtract')}
                                    className={`shrink-0 h-8 w-8 rounded-lg border text-ink hover:bg-hover disabled:opacity-50 ${
                                      isAdjusting && adjust.direction === 'subtract'
                                        ? 'border-success/40 bg-raised text-success-ink'
                                        : 'border-line'
                                    }`}
                                    title="Restar unidades de lo anotado"
                                  >
                                    −
                                  </button>
                                  <NumericInput
                                    value={row.unitsText}
                                    onChange={v => updateRow(row.product.id, { unitsText: v })}
                                    disabled={saving}
                                    placeholder="Sin contar"
                                    className="min-w-0 flex-1 rounded-lg bg-raised border border-line px-2.5 py-1.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                  />
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleAdjust(row.product.id, 'units', 'add')}
                                    className={`shrink-0 h-8 w-8 rounded-lg border text-ink hover:bg-hover disabled:opacity-50 ${
                                      isAdjusting && adjust.direction === 'add'
                                        ? 'border-success/40 bg-raised text-success-ink'
                                        : 'border-line'
                                    }`}
                                    title="Sumar unidades a lo anotado"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            )}
                            <div className="col-span-1 sm:col-span-2">
                              <label className="block text-2xs text-muted mb-0.5">Nota (opcional)</label>
                              <input
                                type="text"
                                value={row.notes}
                                maxLength={500}
                                disabled={saving}
                                onChange={e => updateRow(row.product.id, { notes: e.target.value })}
                                className="w-full rounded-lg bg-raised border border-line px-2.5 py-1.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                placeholder="—"
                              />
                            </div>
                          </>
                        )}
                      </div>
                      {isAdjusting && (
                        <div className="flex items-center gap-2 min-w-0 rounded-lg bg-raised border border-line px-2 py-1.5">
                          <p className="shrink-0 text-2xs text-muted">
                            {adjust.direction === 'add' ? 'Sumar' : 'Restar'}
                          </p>
                          {adjust.kind === 'kg' ? (
                            <DecimalInput
                              value={deltaText}
                              onChange={setDeltaText}
                              maxDecimals={3}
                              weightMode
                              autoFocus
                              disabled={saving}
                              placeholder="ej. 2,3"
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  applyAdjust(row)
                                }
                                if (e.key === 'Escape') {
                                  setAdjust(null)
                                  setDeltaText('')
                                }
                              }}
                              className="min-w-0 flex-1 rounded-md bg-input border border-line px-2 py-1 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                            />
                          ) : (
                            <NumericInput
                              value={deltaText}
                              onChange={setDeltaText}
                              autoFocus
                              disabled={saving}
                              placeholder="ej. 4"
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  applyAdjust(row)
                                }
                                if (e.key === 'Escape') {
                                  setAdjust(null)
                                  setDeltaText('')
                                }
                              }}
                              className="min-w-0 flex-1 rounded-md bg-input border border-line px-2 py-1 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                            />
                          )}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => applyAdjust(row)}
                            className="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium bg-accent hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] text-accent-fg disabled:opacity-50"
                          >
                            Aplicar
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}

              {error && !storePrompt && (
                <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2">
                  <p className="text-sm text-danger">{error}</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
              {error && !storePrompt && (
                <p className="min-w-0 flex-1 text-xs text-danger truncate" title={error}>{error}</p>
              )}
              <button
                type="button"
                onClick={() => handleCancelClick()}
                disabled={saving}
                className="shrink-0 rounded-lg px-4 py-2 text-sm text-muted hover:text-ink hover:bg-hover transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleFinalizeClick}
                disabled={saving || loading || rows.length === 0}
                className="shrink-0 rounded-lg px-4 py-2 text-sm font-medium bg-accent hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] text-accent-fg transition-colors disabled:opacity-50"
              >
                {saving ? 'Guardando…' : countStatus === 'final' ? 'Guardar cambios' : 'Finalizar conteo'}
              </button>
            </div>
          </>
        )}
      </div>

      {confirmFinalize && (
        <ModalLayer
          onClose={() => { if (!saving) setConfirmFinalize(false) }}
          enabled={!saving}
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-panel rounded-2xl border border-line w-full max-w-sm p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-2 min-w-0">
            <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">
              {countStatus === 'final' ? '¿Guardar los cambios?' : '¿Finalizar el conteo?'}
            </h2>
              <ModalCloseButton onClick={() => setConfirmFinalize(false)} disabled={saving} />
            </div>
            <p className="text-sm text-muted">
              {countStatus === 'final'
                ? `Se actualiza el conteo${storeName ? ` de ${storeName}` : ''}. La anotación original de la cajera se conserva para comparar.`
                : `Queda registrado${storeName ? ` para ${storeName}` : ''}. Mientras la caja no esté cerrada se puede volver a abrir y corregir (cliente de último minuto). Un jefe también puede editarlo después; esa edición queda marcada aparte.`}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmFinalize(false)}
                disabled={saving}
                className="flex-1 py-2 rounded-xl border border-line text-ink hover:bg-hover transition-colors disabled:opacity-40"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={() => void handleFinalizeConfirm()}
                disabled={saving}
                className="flex-1 py-2 rounded-xl bg-accent hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] text-accent-fg font-semibold transition-colors disabled:opacity-40"
              >
                {saving ? 'Guardando…' : countStatus === 'final' ? 'Sí, guardar' : 'Sí, finalizar'}
              </button>
            </div>
          </div>
        </ModalLayer>
      )}
      {confirmCancel && (
        <ModalLayer
          onClose={() => { if (!saving) setConfirmCancel(false) }}
          enabled={!saving}
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-panel rounded-2xl border border-line w-full max-w-sm p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-2 min-w-0">
            <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">
              {countStatus === 'final' ? '¿Descartar los cambios?' : '¿Borrar lo anotado?'}
            </h2>
              <ModalCloseButton onClick={() => setConfirmCancel(false)} disabled={saving} />
            </div>
            <p className="text-sm text-muted">
              {countStatus === 'final'
                ? 'Los kilos que cambiaste ahora no se guardan. El conteo ya registrado se mantiene como estaba.'
                : 'Se borra todo lo cargado en este conteo. Esta acción no se puede deshacer.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                disabled={saving}
                className="flex-1 py-2 rounded-xl border border-line text-ink hover:bg-hover transition-colors disabled:opacity-40"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={() => void handleCancelConfirm()}
                disabled={saving}
                className="flex-1 py-2 rounded-xl bg-red-700 hover:bg-red-600 text-white font-semibold transition-colors disabled:opacity-40"
              >
                {saving ? 'Borrando…' : countStatus === 'final' ? 'Sí, descartar' : 'Sí, borrar'}
              </button>
            </div>
          </div>
        </ModalLayer>
      )}
    </ModalLayer>
  )
}
