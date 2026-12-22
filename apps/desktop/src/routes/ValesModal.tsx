/**
 * Modal para registrar vales / adelantos de carniceros (requiere turno abierto).
 *
 * Modos:
 *   - Productos: registra ítems de producto (corte, peso, precio) como una venta.
 *     El total se descuenta del salario semanal.
 *   - Adelanto en efectivo: retiro simple de efectivo del sueldo (sin productos).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  formatKg3,
  isVisibleForVales,
  namesMatch,
  quoteButcherValeDiscount,
  searchProductsByQuery,
  valeVisitorCandidates,
  type ButcherValeDiscountRule,
} from '@carniceria/shared'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'
import {
  addDaysYmd,
  formatARS,
  toLocalDate,
  toLocalDateTime,
  weekStartMondayLocalYmd,
} from '../lib/datetime'
import { parseDecimalInput, parseNumericInput } from '../lib/numericInput'
import { valeLineFromBarcode, valeLineFromTypedPrice, type OpenPriceRequest } from '../lib/barcodeItem'
import OpenPriceModal from '../components/OpenPriceModal'
import { useBarcodeScanner } from '../lib/useBarcodeScanner'
import { useCatalogSyncReload } from '../lib/useCatalogSyncReload'
import { useCloseAfterBlur } from '../lib/useCloseAfterBlur'
import type { EmployeeRow, EmployeeValeRow, ProductRow, ValeItem, WeeklyValeSummary } from '../types/hw-api'
import { Button, Modal, ModalCloseButton } from '../components/ui'
import { showAppToast } from '../components/ui/AppToast'

type Mode = 'products' | 'advance'

interface DraftItem {
  id: string
  product: ProductRow
  quantityText: string
  priceText: string
  /** Importe del ticket. La cantidad × precio puede no cerrar por el redondeo. */
  subtotalOverride?: number
}

/** Cuánto queda resaltado el vale recién cargado. */
const JUST_ADDED_MS = 4000

interface Props {
  onClose: () => void
  onSaved?: () => void
  storeId: string
  viewerRole: 'admin' | 'cashier'
  viewerName: string
}

function draftItemToValeItem(d: DraftItem): ValeItem | null {
  const quantity = d.product.unit === 'kg'
    ? parseDecimalInput(d.quantityText)
    : parseNumericInput(d.quantityText)
  const price = parseNumericInput(d.priceText)
  if (quantity === null || quantity <= 0 || price === null || price <= 0) return null
  const subtotal = d.subtotalOverride != null && d.subtotalOverride > 0
    ? d.subtotalOverride
    : Math.round(quantity * price)
  return {
    productId: d.product.id,
    productName: d.product.name,
    unit: d.product.unit,
    quantity,
    unitPrice: price,
    subtotal,
  }
}

export default function ValesModal({ onClose, onSaved, storeId, viewerRole, viewerName }: Props) {
  const weekStart = weekStartMondayLocalYmd()
  const weekEnd = addDaysYmd(weekStart, 6)
  const weekLabel = `${toLocalDate(`${weekStart}T12:00:00.000Z`)} – ${toLocalDate(`${weekEnd}T12:00:00.000Z`)}`

  const [employees, setEmployees] = useState<EmployeeRow[]>([])
  const [allEmployees, setAllEmployees] = useState<EmployeeRow[]>([])
  const [visitorIds, setVisitorIds] = useState<Set<string>>(new Set())
  const [showVisitors, setShowVisitors] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [vales, setVales] = useState<EmployeeValeRow[]>([])
  const [summary, setSummary] = useState<WeeklyValeSummary | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [mode, setMode] = useState<Mode>('products')
  const [products, setProducts] = useState<ProductRow[]>([])
  const [loadingProducts, setLoadingProducts] = useState(false)

  // Modo productos — borrador
  const [draftItems, setDraftItems] = useState<DraftItem[]>([])
  const [productQuery, setProductQuery] = useState('')
  const [showProductSuggestions, setShowProductSuggestions] = useState(false)
  const closeAfterBlur = useCloseAfterBlur()
  const [selectedProductId, setSelectedProductId] = useState('')
  const [quantityText, setQuantityText] = useState('')
  const [priceText, setPriceText] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [openPrice, setOpenPrice] = useState<OpenPriceRequest | null>(null)
  const productInputRef = useRef<HTMLInputElement>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const valesListRef = useRef<HTMLDivElement>(null)
  const nextDraftId = useRef(0)

  // Modo adelanto
  const [advanceAmountText, setAdvanceAmountText] = useState('')
  const [advanceDescription, setAdvanceDescription] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [valeViewerNames, setValeViewerNames] = useState<string[]>(
    viewerName.trim() ? [viewerName.trim()] : [],
  )

  const [butcherRule, setButcherRule] = useState<ButcherValeDiscountRule | null>(null)

  useEffect(() => {
    // Solo para mostrar el descuento antes de guardar; el que vale lo calcula la app al guardar.
    void window.hw.getCashDiscountRule().then(r => {
      if (r.ok) setButcherRule(r.data.butcherVale)
    })
  }, [])

  useEffect(() => {
    if (!justAddedId) return
    const timer = setTimeout(() => setJustAddedId(null), JUST_ADDED_MS)
    return () => clearTimeout(timer)
  }, [justAddedId])

  // Lo último cargado, arriba: se ve sin bajar.
  const recentVales = [...vales].sort((a, b) => b.paidAt.localeCompare(a.paidAt))
  const selected = employees.find(e => e.id === selectedId) ?? null
  const selectedProduct = products.find(p => p.id === selectedProductId) ?? null
  const draftTotal = draftItems.reduce((sum, d) => {
    const item = draftItemToValeItem(d)
    return sum + (item?.subtotal ?? 0)
  }, 0)
  const draftDiscount = selected && butcherRule && draftTotal > 0
    ? quoteButcherValeDiscount(butcherRule, draftTotal)
    : null

  async function resolveValeViewerNames(): Promise<string[]> {
    const names = viewerName.trim() ? [viewerName.trim()] : []
    if (viewerRole === 'cashier') {
      const open = await window.hw.getStoreOpenShift()
      const cached = open.ok ? open.data?.userName?.trim() : ''
      if (cached && !names.some(n => n.toLowerCase() === cached.toLowerCase())) {
        names.push(cached)
      }
    }
    setValeViewerNames(names)
    return names
  }

  async function loadEmployees(visitors: Set<string> = visitorIds) {
    setLoadingList(true)
    setError(null)
    const viewerNames = await resolveValeViewerNames()
    const primary = viewerNames[0] ?? viewerName
    const res = await window.hw.listEmployees({ includeArchived: true })
    setLoadingList(false)
    if (!res.ok) { setError(res.error ?? 'Error al cargar empleados.'); return }
    setAllEmployees(res.data)
    const visible = res.data.filter(e =>
      isVisibleForVales({
        personId: e.id,
        personName: e.name,
        personKind: e.kind,
        homeStoreId: e.homeStoreId,
        currentStoreId: storeId,
        visitorIds: visitors,
        viewerRole,
        viewerName: primary,
        viewerNames,
        personActive: e.active,
      }),
    )
    setEmployees(visible)
    if (visible.length > 0 && !selectedId) setSelectedId(visible[0]!.id)
    if (selectedId && !visible.some(e => e.id === selectedId)) {
      setSelectedId(visible[0]?.id ?? null)
    }
  }

  async function loadDetail(employeeId: string, opts?: { silent?: boolean }) {
    if (!opts?.silent) setLoadingDetail(true)
    setError(null)
    const [valesRes, summaryRes] = await Promise.all([
      window.hw.listVales({ employeeId, weekStart, weekEnd }),
      window.hw.getWeeklyValeSummary({ employeeId, weekStart }),
    ])
    setLoadingDetail(false)
    if (!valesRes.ok) { setError(valesRes.error ?? 'Error al listar vales.'); setVales([]); setSummary(null); return }
    if (!summaryRes.ok) { setError(summaryRes.error ?? 'Error al calcular resumen.'); setVales(valesRes.data); setSummary(null); return }
    setVales(valesRes.data)
    setSummary(summaryRes.data)
  }

  async function loadProducts(opts?: { silent?: boolean }) {
    if (!opts?.silent) setLoadingProducts(true)
    const res = await window.hw.getProducts()
    if (!opts?.silent) setLoadingProducts(false)
    if (!res.ok) return
    setProducts(res.data)
  }

  useEffect(() => {
    void loadEmployees()
    void loadProducts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useCatalogSyncReload(() => { void loadProducts({ silent: true }) })

  useEffect(() => {
    if (!selectedId) { setVales([]); setSummary(null); return }
    void loadDetail(selectedId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  function handleProductChange(productId: string) {
    setSelectedProductId(productId)
    setAddError(null)
    const p = products.find(x => x.id === productId)
    if (p) {
      setProductQuery(p.name)
      setPriceText(p.price != null ? String(p.price) : '')
    }
    setQuantityText('')
    setShowProductSuggestions(false)
  }

  const productSuggestions: ProductRow[] = searchProductsByQuery(products, productQuery, {
    nameOf: p => p.name,
    pluOf: p => p.pluNumber,
  })

  const appendBarcodeLine = useCallback((line: {
    product: ProductRow
    quantityText: string
    priceText: string
    subtotal: number
  }) => {
    const id = String(nextDraftId.current++)
    setDraftItems(prev => [...prev, {
      id,
      product: line.product,
      quantityText: line.quantityText,
      priceText: line.priceText,
      subtotalOverride: line.subtotal,
    }])
    setAddError(null)
    setProductQuery('')
    setSelectedProductId('')
    setQuantityText('')
    setPriceText('')
    setShowProductSuggestions(false)
  }, [])

  const handleValeScan = useCallback((digits: string) => {
    const line = valeLineFromBarcode(digits, products)
    if (!line.ok) {
      if ('needsPrice' in line) {
        setOpenPrice(line.needsPrice)
        setAddError(null)
        return
      }
      setAddError(line.error)
      return
    }
    appendBarcodeLine(line)
  }, [products, appendBarcodeLine])

  function confirmValePrice(unitPrice: number): void {
    if (!openPrice) return
    const line = valeLineFromTypedPrice(openPrice.product, openPrice.totalARS, unitPrice)
    if (!line.ok) {
      setAddError('error' in line ? line.error : 'No se pudo armar la línea.')
      return
    }
    setOpenPrice(null)
    appendBarcodeLine(line)
  }

  useBarcodeScanner({
    onScan: handleValeScan,
    disabled: mode !== 'products' || saving || openPrice != null,
  })

  function handleAddItem() {
    setAddError(null)
    if (!selectedProduct) { setAddError('Seleccioná un producto.'); return }

    const quantity = selectedProduct.unit === 'kg'
      ? parseDecimalInput(quantityText)
      : parseNumericInput(quantityText)
    if (quantity === null || quantity <= 0) {
      setAddError(selectedProduct.unit === 'kg' ? 'Ingresá un peso válido (ej: 1,5).' : 'Ingresá una cantidad válida.')
      return
    }

    const price = parseNumericInput(priceText)
    if (price === null || price <= 0) { setAddError('Ingresá un precio válido.'); return }

    const id = String(nextDraftId.current++)
    setDraftItems(prev => [...prev, { id, product: selectedProduct, quantityText, priceText }])
    setQuantityText('')
    setProductQuery('')
    setSelectedProductId('')
    setPriceText('')
    setShowProductSuggestions(false)
    setTimeout(() => productInputRef.current?.focus(), 0)
  }

  function handleRemoveItem(id: string) {
    setDraftItems(prev => prev.filter(d => d.id !== id))
  }

  function resetForm() {
    setDraftItems([])
    setQuantityText('')
    setAdvanceAmountText('')
    setAdvanceDescription('')
    setFormError(null)
    setAddError(null)
    setProductQuery('')
    setSelectedProductId('')
    setPriceText('')
    setShowProductSuggestions(false)
    setOpenPrice(null)
  }

  async function handleCancelVale(id: string) {
    setError(null)
    setCancellingId(id)
    const res = await window.hw.cancelVale({ id })
    setCancellingId(null)
    if (!res.ok) { setError(res.error ?? 'Error al anular el vale.'); return }
    showAppToast('Vale anulado', 'warning')
    if (selectedId) void loadDetail(selectedId)
  }

  /** Vuelve a leer la semana y muestra el vale recién cargado arriba, resaltado. */
  async function showNewVale(employeeId: string, valeId: string) {
    await loadDetail(employeeId, { silent: true })
    setJustAddedId(valeId)
    if (valesListRef.current) valesListRef.current.scrollTop = 0
  }

  function handleSelectEmployee(id: string) {
    setSelectedId(id)
    resetForm()
  }

  async function handleRegister() {
    if (!selectedId || !selected) return
    setFormError(null)

    if (mode === 'products') {
      if (draftItems.length === 0) { setFormError('Agregá al menos un producto o usá el modo Adelanto en efectivo.'); return }
      const items: ValeItem[] = []
      for (const d of draftItems) {
        const item = draftItemToValeItem(d)
        if (!item) { setFormError('Verificá las cantidades y precios antes de registrar.'); return }
        items.push(item)
      }
      const total = items.reduce((s, i) => s + i.subtotal, 0)
      if (total <= 0) { setFormError('El total debe ser mayor a 0.'); return }

      setSaving(true)
      const res = await window.hw.registerVale({ employeeId: selectedId, amount: total, description: null, items })
      setSaving(false)

      if (!res.ok) {
        setFormError(res.code === 'NO_SHIFT' ? 'Se necesita un turno abierto para registrar un vale.' : (res.error ?? 'No se pudo registrar el vale.'))
        return
      }
      resetForm()
      const saved = res.data
      showAppToast(saved.discountPercent
        ? `Vale de ${formatARS(saved.amount)} registrado para ${selected.name} (${saved.discountPercent}% de descuento sobre ${formatARS(total)}).`
        : `Vale de ${formatARS(saved.amount)} registrado para ${selected.name}.`)
      onSaved?.()
      await showNewVale(selectedId, saved.id)
    } else {
      const amount = parseNumericInput(advanceAmountText)
      if (amount === null || amount <= 0) { setFormError('Ingresá un monto válido mayor a 0.'); return }

      setSaving(true)
      const res = await window.hw.registerVale({ employeeId: selectedId, amount, description: advanceDescription.trim() || null, items: null })
      setSaving(false)

      if (!res.ok) {
        setFormError(res.code === 'NO_SHIFT' ? 'Se necesita un turno abierto para registrar un vale.' : (res.error ?? 'No se pudo registrar el vale.'))
        return
      }
      resetForm()
      showAppToast(`Adelanto de ${formatARS(amount)} registrado para ${selected.name}.`)
      onSaved?.()
      await showNewVale(selectedId, res.data.id)
    }
  }

  return (
    <>
    <Modal
      open
      onClose={onClose}
      closeOnOverlay={!saving}
      closeOnEscape={!saving}
      size="xl"
      frame="workspace"
      className="!max-w-5xl"
      header={(
        <>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-tight text-ink" title="Vales / adelantos">Vales / adelantos</h2>
          <p className="mt-0.5 truncate text-[10px] text-muted" title={weekLabel}>
            Semana {weekLabel}
          </p>
        </div>
        <ModalCloseButton onClick={onClose} disabled={saving} />
        </>
      )}
      footer={(
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={saving}>Cerrar</Button>
          <Button
            variant="primary"
            onClick={() => void handleRegister()}
            loading={saving}
            disabled={!selected || loadingDetail || (mode === 'products' && draftItems.length === 0)}
          >
            {saving ? 'Registrando…' : 'Registrar vale'}
          </Button>
        </>
      )}
    >
      <div className="-mx-5 -my-4 flex h-[calc(100%+2rem)] min-w-0">
          {/* Lista empleados */}
          <div className="w-40 shrink-0 overflow-y-auto border-r border-line bg-app">
            {loadingList && <p className="text-xs text-muted p-3">Cargando…</p>}
            {!loadingList && employees.length === 0 && (
              <p className="text-xs text-muted p-3">Nadie para vales en este local.</p>
            )}
            {employees.map(emp => {
              const active = emp.id === selectedId
              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => handleSelectEmployee(emp.id)}
                  className={`w-full min-w-0 border-b border-l-[3px] border-b-line px-3 py-2.5 text-left transition-colors ${
                    active ? 'border-l-accent bg-accent-soft text-ink' : 'border-l-transparent text-muted hover:bg-hover hover:text-ink'
                  }`}
                >
                  <span className="block text-xs font-medium truncate" title={emp.name}>{emp.name}</span>
                  {emp.kind === 'cashier' && (
                    <span className="block text-[10px] text-subtle">Cajera</span>
                  )}
                  {!emp.active && !valeViewerNames.some(n => namesMatch(emp.name, n)) && (
                    <span className="block text-[10px] text-subtle">Ficha inactiva</span>
                  )}
                  {visitorIds.has(emp.id) && (
                    <span className="block text-[10px] text-subtle">Visitante</span>
                  )}
                </button>
              )
            })}
            {valeVisitorCandidates({
              people: allEmployees.map(e => ({ id: e.id, name: e.name, homeStoreId: e.homeStoreId, kind: e.kind, active: e.active })),
              currentStoreId: storeId,
              visitorIds,
              viewerRole,
              viewerName: valeViewerNames[0] ?? viewerName,
              viewerNames: valeViewerNames,
            }).length > 0 && (
              <div className="p-2">
                <button
                  type="button"
                  onClick={() => setShowVisitors(v => !v)}
                  className="w-full text-left text-[11px] text-accent hover:text-ink"
                >
                  {showVisitors ? 'Ocultar' : 'Agregar visitante'}
                </button>
                {showVisitors && valeVisitorCandidates({
                  people: allEmployees.map(e => ({ id: e.id, name: e.name, homeStoreId: e.homeStoreId, kind: e.kind, active: e.active })),
                  currentStoreId: storeId,
                  visitorIds,
                  viewerRole,
                  viewerName: valeViewerNames[0] ?? viewerName,
                  viewerNames: valeViewerNames,
                }).map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      const next = new Set(visitorIds)
                      next.add(c.id)
                      setVisitorIds(next)
                      setShowVisitors(false)
                      void loadEmployees(next)
                      setSelectedId(c.id)
                    }}
                    className="mt-1 w-full truncate rounded-md px-2 py-1 text-left text-[11px] text-ink hover:bg-hover"
                    title={c.name}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Detalle */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {error && (
              <div className="m-3 mb-0 shrink-0 rounded-lg bg-danger/10 border border-danger/30 px-3 py-2">
                <p className="text-sm text-danger">{error}</p>
              </div>
            )}
            {!selected && !loadingList && (
              <p className="text-sm text-muted text-center py-8">Seleccioná un empleado.</p>
            )}
            {selected && (
              <>
                {/* Resumen semanal */}
                <div className="flex shrink-0 items-center gap-4 border-b border-line px-4 py-3">
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={selected.name}>{selected.name}</p>
                  {loadingDetail ? (
                    <p className="text-xs text-muted">Cargando semana…</p>
                  ) : summary ? (
                    <div className="grid w-[27rem] shrink-0 grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg border border-line bg-app px-2 py-1.5">
                        <p className="text-xs text-muted">Sueldo</p>
                        <p className="text-lg font-semibold leading-tight text-ink tabular-nums">{formatARS(summary.weeklyWage)}</p>
                      </div>
                      <div className="rounded-lg border border-warning/30 bg-warning-soft px-2 py-1.5">
                        <p className="text-xs text-muted">Vales</p>
                        <p className="text-lg font-semibold leading-tight text-warning tabular-nums">{formatARS(summary.totalVales)}</p>
                      </div>
                      <div className="rounded-lg border border-success/30 bg-success-soft px-2 py-1.5">
                        <p className="text-xs text-muted">Neto</p>
                        <p className="text-lg font-semibold leading-tight text-success-ink tabular-nums">{formatARS(summary.netToPay)}</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="flex min-h-0 flex-1">
                  {/* Carga del vale nuevo */}
                  <section aria-label="Nuevo vale" className="flex min-h-0 w-80 shrink-0 flex-col border-r border-line px-4 py-3">
                    <div className="grid shrink-0 grid-cols-2 gap-1 rounded-lg border border-line bg-app p-1" role="tablist">
                      {(['products', 'advance'] as Mode[]).map(m => (
                        <button
                          key={m}
                          type="button"
                          role="tab"
                          aria-selected={mode === m}
                          onClick={() => { setMode(m); resetForm() }}
                          disabled={saving}
                          className={`rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
                            mode === m ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-hover hover:text-ink'
                          }`}
                        >
                          {m === 'products' ? 'Con productos' : 'Adelanto en efectivo'}
                        </button>
                      ))}
                    </div>

                    {/* Modo: Con productos */}
                    {mode === 'products' && (
                      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5">
                        {loadingProducts ? (
                          <p className="text-xs text-muted">Cargando catálogo…</p>
                        ) : products.length === 0 ? (
                          <p className="text-xs text-muted">Sin productos con precio. Configurá el catálogo desde el panel de administración.</p>
                        ) : (
                          <form
                            className="shrink-0 space-y-2.5"
                            onSubmit={e => { e.preventDefault(); handleAddItem() }}
                          >
                            <div className="relative min-w-0">
                              <label className="block text-[10px] text-muted mb-1">Producto (nombre o PLU)</label>
                              <input
                                ref={productInputRef}
                                type="text"
                                value={productQuery}
                                onChange={e => {
                                  setProductQuery(e.target.value)
                                  setSelectedProductId('')
                                  setShowProductSuggestions(true)
                                }}
                                onFocus={() => productQuery.trim() && setShowProductSuggestions(true)}
                                onBlur={() => closeAfterBlur(() => setShowProductSuggestions(false))}
                                disabled={saving}
                                autoComplete="off"
                                placeholder=""
                                className="w-full rounded-lg bg-input border border-line px-2 py-2 text-xs text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                              />
                              {showProductSuggestions && productSuggestions.length > 0 && (
                                <ul className="absolute top-full mt-1 left-0 right-0 z-50 max-h-56 overflow-y-auto rounded-md border border-line bg-input shadow-xl">
                                  {productSuggestions.map(p => (
                                    <li key={p.id}>
                                      <button
                                        type="button"
                                        onMouseDown={() => handleProductChange(p.id)}
                                        className="w-full px-2 py-1.5 text-left hover:bg-hover transition-colors min-w-0"
                                      >
                                        <span className="text-[10px] font-bold text-muted mr-1">{p.pluNumber}</span>
                                        <span className="text-[10px] text-ink truncate" title={p.name}>{p.name}</span>
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div className="min-w-0">
                                <label className="block text-[10px] text-muted mb-1">
                                  {selectedProduct?.unit === 'kg' ? 'Peso (kg)' : 'Cantidad'}
                                </label>
                                {selectedProduct?.unit === 'kg' ? (
                                  <DecimalInput
                                    value={quantityText}
                                    onChange={setQuantityText}
                                    weightMode
                                    maxDecimals={3}
                                    disabled={saving}
                                    placeholder="0,000"
                                    className="w-full rounded-lg bg-input border border-line px-2 py-2 text-xs text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                  />
                                ) : (
                                  <NumericInput
                                    value={quantityText}
                                    onChange={setQuantityText}
                                    disabled={saving}
                                    placeholder="0"
                                    className="w-full rounded-lg bg-input border border-line px-2 py-2 text-xs text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                  />
                                )}
                              </div>
                              <div className="min-w-0">
                                <label className="block text-[10px] text-muted mb-1">
                                  Precio {selectedProduct?.unit === 'kg' ? '$/kg' : '$/u'}
                                </label>
                                <NumericInput
                                  value={priceText}
                                  onChange={setPriceText}
                                  disabled={saving}
                                  placeholder="0"
                                  className="w-full rounded-lg bg-input border border-line px-2 py-2 text-xs text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                                />
                              </div>
                            </div>
                            <button
                              type="submit"
                              disabled={saving || !selectedProductId || !quantityText || !priceText}
                              className="w-full rounded-lg border border-line bg-panel py-1.5 text-xs font-medium text-ink transition-colors hover:bg-hover disabled:opacity-50"
                            >
                              + Agregar ítem
                            </button>
                            {addError && <p className="text-xs text-danger">{addError}</p>}
                          </form>
                        )}

                        {/* Ítems agregados: la lista se desplaza sola, el total queda fijo */}
                        {draftItems.length > 0 && (
                          <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-line bg-app p-2">
                            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                              {draftItems.map(d => {
                                const item = draftItemToValeItem(d)
                                return (
                                  <div key={d.id} className="flex items-center gap-2 min-w-0">
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs text-ink truncate" title={d.product.name}>{d.product.name}</p>
                                      <p className="text-[10px] text-muted">
                                        {d.product.unit === 'kg'
                                          ? `${d.quantityText} kg × $${d.priceText}/kg`
                                          : `${d.quantityText} u × $${d.priceText}`}
                                        {item && <span className="text-muted"> = {formatARS(item.subtotal)}</span>}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItem(d.id)}
                                      disabled={saving}
                                      className="shrink-0 rounded p-0.5 text-subtle hover:text-danger transition-colors"
                                      aria-label="Quitar ítem"
                                    >
                                      <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                                        <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                                      </svg>
                                    </button>
                                  </div>
                                )
                              })}
                            </div>
                            <div className="mt-1.5 shrink-0 space-y-1 border-t border-line pt-1.5">
                              <div className="flex items-center justify-between">
                                <p className="text-[10px] text-muted">{draftItems.length} ítem{draftItems.length !== 1 ? 's' : ''}</p>
                                <p className={`tabular-nums ${draftDiscount && draftDiscount.discountAmount > 0 ? 'text-xs text-muted' : 'text-sm font-semibold text-ink'}`}>
                                  Total: {formatARS(draftTotal)}
                                </p>
                              </div>
                              {draftDiscount && draftDiscount.discountAmount > 0 && (
                                <>
                                  <div className="flex items-center justify-between">
                                    <p className="text-[10px] text-muted">Descuento de empleado {draftDiscount.percent}%</p>
                                    <p className="text-xs text-muted tabular-nums">−{formatARS(draftDiscount.discountAmount)}</p>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <p className="text-[10px] text-muted">Se descuenta del sueldo</p>
                                    <p className="text-sm font-semibold text-ink tabular-nums">{formatARS(draftDiscount.total)}</p>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Modo: Adelanto en efectivo */}
                    {mode === 'advance' && (
                      <div className="mt-3 min-h-0 flex-1 space-y-2.5">
                        <div>
                          <label className="block text-[10px] text-muted mb-1">Monto ($)</label>
                          <NumericInput
                            value={advanceAmountText}
                            onChange={setAdvanceAmountText}
                            disabled={saving}
                            placeholder="0"
                            className="w-full rounded-lg bg-input border border-line px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-muted mb-1">Descripción (opcional)</label>
                          <input
                            type="text"
                            value={advanceDescription}
                            maxLength={200}
                            disabled={saving}
                            onChange={e => setAdvanceDescription(e.target.value)}
                            placeholder=""
                            className="w-full rounded-lg bg-input border border-line px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                          />
                        </div>
                      </div>
                    )}

                    <div className="mt-2 shrink-0 space-y-1">
                      {formError && <p className="text-xs text-danger">{formError}</p>}
                      <p className="text-[10px] text-subtle">
                        {mode === 'advance'
                          ? 'Sale efectivo de la caja del turno.'
                          : 'No sale efectivo. Se descuenta del sueldo de la semana.'}
                      </p>
                    </div>
                  </section>

                  {/* Vales de la semana: la lista se desplaza sola */}
                  <section aria-label="Vales de la semana" className="flex min-h-0 min-w-0 flex-1 flex-col bg-app py-3 pl-4 pr-2">
                    <p className="shrink-0 pb-2 text-sm font-semibold text-ink">
                      Vales de la semana
                      {!loadingDetail && vales.length > 0 && (
                        <span className="ml-1.5 text-xs font-normal text-muted">({vales.length})</span>
                      )}
                    </p>
                    <div ref={valesListRef} className="min-h-0 flex-1 overflow-y-auto pr-3 [scrollbar-gutter:stable]">
                      {loadingDetail ? null : vales.length === 0 ? (
                        <p className="pt-3 text-xs text-subtle">Ningún vale esta semana.</p>
                      ) : (
                        <ul className="space-y-2">
                          {recentVales.map(v => (
                            <li
                              key={v.id}
                              data-just-added={v.id === justAddedId ? 'true' : undefined}
                              className={`rounded-lg border px-3 py-2 transition-colors duration-700 ${
                                v.id === justAddedId ? 'border-success bg-success-soft' : 'border-line bg-panel'
                              }`}
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <p className="flex items-center gap-2 text-[10px] text-muted">
                                    <span className={`rounded px-1.5 py-0.5 font-medium ${
                                      v.items && v.items.length > 0 ? 'bg-pay-debit-soft text-pay-debit' : 'bg-pay-credit-soft text-pay-credit'
                                    }`}
                                    >
                                      {v.items && v.items.length > 0 ? 'Productos' : 'Efectivo'}
                                    </span>
                                    {toLocalDateTime(v.paidAt)}
                                  </p>
                                  {v.items && v.items.length > 0 ? (
                                    <ul className="mt-1 space-y-0.5">
                                      {v.items.map((item, idx) => (
                                        <li key={idx} className="flex min-w-0 items-baseline gap-2 text-xs text-ink">
                                          <span className="min-w-0 truncate" title={item.productName}>{item.productName}</span>
                                          <span className="shrink-0 text-[11px] text-muted tabular-nums">
                                            {item.unit === 'kg' ? `${formatKg3(item.quantity)} × ${formatARS(item.unitPrice)}` : `${item.quantity} u × ${formatARS(item.unitPrice)}`}
                                            {v.items!.length > 1 && ` = ${formatARS(item.subtotal)}`}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="mt-1 text-xs text-ink truncate" title={v.description ?? undefined}>
                                      {v.description?.trim() || 'Adelanto en efectivo'}
                                    </p>
                                  )}
                                  {v.discountPercent != null && v.discountAmount != null && (
                                    <p className="text-[10px] text-muted">
                                      Descuento de empleado {v.discountPercent}%: −{formatARS(v.discountAmount)}
                                    </p>
                                  )}
                                  {v.cancelledAt && (
                                    <p className="text-[10px] text-danger">Anulado</p>
                                  )}
                                </div>
                                <div className="shrink-0 flex flex-col items-end gap-1">
                                  <span className={`text-sm font-semibold tabular-nums ${v.cancelledAt ? 'text-muted line-through' : 'text-ink'}`}>{formatARS(v.amount)}</span>
                                  {!v.cancelledAt && (
                                    <button
                                      type="button"
                                      onClick={() => void handleCancelVale(v.id)}
                                      disabled={cancellingId === v.id || saving}
                                      className="text-[10px] text-muted hover:text-danger disabled:opacity-50"
                                    >
                                      {cancellingId === v.id ? 'Anulando…' : 'Anular'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        </div>
    </Modal>
    {openPrice && (
      <OpenPriceModal
        product={openPrice.product}
        ticketTotal={openPrice.totalARS}
        onClose={() => setOpenPrice(null)}
        onConfirm={confirmValePrice}
      />
    )}
    </>
  )
}
