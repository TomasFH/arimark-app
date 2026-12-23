/**
 * Mercadería entre locales: cargar un envío (uno o varios productos), ver los
 * de la semana y confirmar lo que llegó.
 * Entrar lee de nuevo la semana en curso (una consulta). Las otras semanas ya
 * leídas en la sesión salen de la PC.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  STORE_TRANSFER_ITEMS_MAX,
  civilYmd,
  formatWeekRangeLabel,
  groupStoreTransfers,
  matchVisitMerchProducts,
  mondayWeekRange,
  normalizeCatalogSearch,
  productsForCatalogIntake,
  storeTransferGroupLabel,
  storeTransferIsPending,
  transferOccurredAt,
  type StoreTransferUnit,
} from '@carniceria/shared'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'
import TransferStatusTag from '../components/TransferStatusTag'
import { Button, SuggestLayer, SuggestPopover } from '../components/ui'
import { formatARS } from '../lib/datetime'
import { formatIntegerWithDots, formatKgQuantity, parseDecimalInput, parseNumericInput } from '../lib/numericInput'
import { transferQuantityText } from '../lib/transferText'
import type { AdminProductRow, SessionInfo, StoreRow, StoreTransferRow } from '../types/hw-api'
import { showAppToast } from '../components/ui/AppToast'

const MIN_WEEK_OFFSET = -104

interface Props {
  session: Pick<SessionInfo, 'userId' | 'role' | 'storeId'>
  onBack: () => void
  onLogout: () => void
}

function parseQuantity(raw: string, unit: StoreTransferUnit): number | null {
  return unit === 'kg' ? parseDecimalInput(raw) : parseNumericInput(raw)
}

function quantityInputText(quantity: number, unit: StoreTransferUnit): string {
  return unit === 'kg' ? formatKgQuantity(quantity) : formatIntegerWithDots(String(quantity))
}

const UNIT_SHORT: Record<StoreTransferUnit, string> = { kg: 'kg', u: 'unid.', cajon: 'caj.' }

/** Lo último cargado, arriba. */
function shipmentsOf(rows: StoreTransferRow[]): StoreTransferRow[][] {
  return groupStoreTransfers(rows)
    .map(group => group.rows)
    .sort((a, b) =>
      b[0]!.occurredAt.localeCompare(a[0]!.occurredAt) || b[0]!.createdAt.localeCompare(a[0]!.createdAt))
}

export default function StoreTransfersScreen({ session, onBack, onLogout }: Props) {
  const [weekOffset, setWeekOffset] = useState(0)
  const [reload, setReload] = useState(0)
  /** Al entrar se lee de nuevo la semana: puede haber llegado algo del otro local. */
  const refreshRef = useRef(true)
  const [stores, setStores] = useState<StoreRow[]>([])
  const [rows, setRows] = useState<StoreTransferRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'pending'>('all')
  const week = mondayWeekRange(weekOffset)
  const storeName = new Map(stores.map(store => [store.id, store.name]))

  useEffect(() => {
    let cancelled = false
    void window.hw.getStores().then(result => {
      if (cancelled || !result.ok) return
      setStores(result.data.filter(store => !store.archivedAt))
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    const refresh = refreshRef.current
    setLoading(true)
    setError(null)
    void window.hw.listStoreTransfers({
      startIso: week.startIso,
      endIso: week.endIso,
      refresh,
    }).then(result => {
      if (cancelled) return
      if (!result.ok) {
        setError(result.error ?? 'No se pudo leer la mercadería entre locales.')
        setLoading(false)
        return
      }
      setRows(result.data)
      setLoading(false)
    }).catch(() => {
      if (cancelled) return
      setError('No se pudo leer la mercadería entre locales.')
      setLoading(false)
    }).finally(() => {
      // StrictMode corre el efecto dos veces y descarta la primera.
      // La bandera se apaga recién cuando la lectura que queda termina.
      if (!cancelled) refreshRef.current = false
    })
    return () => { cancelled = true }
  }, [week.startIso, week.endIso, reload])

  function reloadList(): void {
    setReload(token => token + 1)
  }

  const caption = formatWeekRangeLabel(week.startYmd, week.endInclusiveYmd)
  const shipments = useMemo(() => shipmentsOf(rows), [rows])
  const pendingShipments = shipments.filter(shipment => shipment.some(storeTransferIsPending))
  const visible = filter === 'pending' ? pendingShipments : shipments

  return (
    <div className="flex h-full min-h-0 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Mercadería entre locales"
        subtitle={caption}
        onBack={onBack}
        onLogout={onLogout}
      />
      <SuggestLayer className="min-h-0 flex-1">
        <div className="flex h-full min-h-0 gap-4 px-6 py-4">
          <aside className="flex min-h-0 w-[clamp(22rem*var(--letter),34%,34rem*var(--letter))] shrink-0 flex-col rounded-xl border border-line bg-panel">
            <TransferForm
              stores={stores}
              defaultFromStoreId={session.storeId ?? ''}
              onCreated={reloadList}
            />
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-line bg-panel">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3">
              <div className="flex gap-1 whitespace-nowrap" role="tablist" aria-label="Filtrar envíos">
                <FilterTab active={filter === 'all'} onClick={() => setFilter('all')}>
                  {`Todos (${shipments.length})`}
                </FilterTab>
                <FilterTab active={filter === 'pending'} onClick={() => setFilter('pending')}>
                  {`Pendientes (${pendingShipments.length})`}
                </FilterTab>
              </div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <Button variant="secondary" size="sm" disabled={weekOffset <= MIN_WEEK_OFFSET} onClick={() => setWeekOffset(value => value - 1)}>
                  Semana anterior
                </Button>
                <Button variant="secondary" size="sm" disabled={weekOffset === 0} onClick={() => setWeekOffset(value => value + 1)}>
                  Semana siguiente
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
              {error && <p className="truncate px-4 py-3 text-sm text-danger" title={error}>{error}</p>}
              {loading && <p className="px-4 py-3 text-sm text-muted">Cargando…</p>}
              {!loading && visible.length === 0 && (
                <p className="px-4 py-3 text-sm text-muted">
                  {filter === 'pending' ? 'No hay envíos pendientes en esta semana.' : 'No hay mercadería en esta semana.'}
                </p>
              )}
              <ul className="divide-y divide-line">
                {visible.map(shipment => {
                  const first = shipment[0]!
                  return (
                    <li key={first.id} className="px-4 py-3">
                      <Shipment
                        rows={shipment}
                        session={session}
                        fromName={storeName.get(first.fromStoreId) ?? first.fromStoreId}
                        toName={storeName.get(first.toStoreId) ?? first.toStoreId}
                        onChanged={reloadList}
                      />
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>
        </div>
      </SuggestLayer>
    </div>
  )
}

function FilterTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-sm ${
        active ? 'bg-accent-soft font-semibold text-ink' : 'text-muted hover:bg-hover'
      }`}
    >
      {children}
    </button>
  )
}

const FIELD_BASE =
  'h-9 w-full min-w-0 rounded-lg border bg-input px-2.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent'

type FormField = 'from' | 'to' | 'date' | 'product' | 'quantity' | 'value'

interface ShipmentLine {
  key: number
  productName: string
  quantity: number
  unit: StoreTransferUnit
  estimatedValue: number | null
}

interface TransferCatalogProduct {
  id: string
  name: string
  unit: 'kg' | 'unit'
  pluNumber: number | null
  /** Precio de lista del local de origen. Null si el corte no tiene precio. */
  price: number | null
}

function markedIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return ((index % count) + count) % count
}

function catalogPrice(price: number | null | undefined): number | null {
  return price != null && price > 0 ? price : null
}

function estimatedFromPrice(price: number, quantity: number): string {
  const amount = Math.round(price * quantity)
  return amount > 0 ? formatIntegerWithDots(String(amount)) : ''
}

function catalogForIntake(rows: AdminProductRow[]): TransferCatalogProduct[] {
  return productsForCatalogIntake(rows.filter(product => product.active && product.available)).map(product => ({
    id: product.id,
    name: product.name,
    unit: product.unit,
    pluNumber: product.pluNumber,
    price: catalogPrice(product.price),
  }))
}

function TransferForm({
  stores,
  defaultFromStoreId,
  onCreated,
}: {
  stores: StoreRow[]
  defaultFromStoreId: string
  onCreated: () => void
}) {
  const [productName, setProductName] = useState('')
  const [unit, setUnit] = useState<StoreTransferUnit>('kg')
  const [quantityRaw, setQuantityRaw] = useState('')
  const [fromStoreId, setFromStoreId] = useState(defaultFromStoreId)
  const [pickedToStoreId, setPickedToStoreId] = useState('')
  const [date, setDate] = useState(civilYmd())
  const [notes, setNotes] = useState('')
  const [valueRaw, setValueRaw] = useState('')
  const [unitPrice, setUnitPrice] = useState<number | null>(null)
  const valueEditedRef = useRef(false)
  const [lines, setLines] = useState<ShipmentLine[]>([])
  const nextLineKey = useRef(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [badField, setBadField] = useState<FormField | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [catalog, setCatalog] = useState<TransferCatalogProduct[]>([])
  const [highlight, setHighlight] = useState(0)
  const [listHidden, setListHidden] = useState(false)
  const productRef = useRef<HTMLInputElement>(null)

  // El destino es siempre otro local. Si queda uno solo posible, es ese.
  const destinations = stores.filter(store => store.id !== fromStoreId)
  const toStoreId = destinations.some(store => store.id === pickedToStoreId)
    ? pickedToStoreId
    : fromStoreId && destinations.length === 1 ? destinations[0]!.id : ''

  useEffect(() => {
    if (!fromStoreId || typeof window.hw.getAllProducts !== 'function') {
      setCatalog([])
      return
    }
    let cancelled = false
    setCatalog([])
    void window.hw.getAllProducts(fromStoreId).then(result => {
      if (cancelled) return
      setCatalog(result.ok ? catalogForIntake(result.data) : [])
    })
    return () => { cancelled = true }
  }, [fromStoreId])

  const matches = useMemo(
    () => matchVisitMerchProducts(catalog, productName),
    [catalog, productName],
  )
  const queryKey = normalizeCatalogSearch(productName)
  const exact = queryKey
    ? catalog.find(product => normalizeCatalogSearch(product.name) === queryKey) ?? null
    : null
  const showAdd = Boolean(productName.trim()) && !exact
  const suggestions = useMemo(() => {
    const rows: Array<{ id: string; label: string; title: string; name: string; unit: 'kg' | 'unit' | null; pluNumber: number | null; price: number | null }> = matches.map(product => ({
      id: product.id,
      label: product.name,
      title: product.name,
      name: product.name,
      unit: product.unit,
      pluNumber: product.pluNumber,
      price: product.price,
    }))
    if (showAdd) {
      const name = productName.trim().slice(0, 80)
      rows.push({
        id: 'add',
        label: `Agregar «${name}»`,
        title: name,
        name,
        unit: null,
        pluNumber: null,
        price: null,
      })
    }
    return rows
  }, [matches, productName, showAdd])
  const listOpen = Boolean(productName.trim()) && !listHidden && suggestions.length > 0
  const current = markedIndex(highlight, suggestions.length)

  function chooseProduct(name: string, catalogUnit: 'kg' | 'unit' | null, price: number | null): void {
    const nextUnit: StoreTransferUnit = catalogUnit == null ? unit : catalogUnit === 'kg' ? 'kg' : 'u'
    const unitChanged = catalogUnit != null && unit !== nextUnit
    const qtyRaw = unitChanged ? '' : quantityRaw
    setProductName(name.slice(0, 80))
    if (unitChanged) {
      setUnit(nextUnit)
      setQuantityRaw('')
    }
    const nextPrice = catalogPrice(price)
    setUnitPrice(nextPrice)
    valueEditedRef.current = false
    const qty = parseQuantity(qtyRaw, nextUnit)
    setValueRaw(nextPrice != null && qty != null && qty > 0 ? estimatedFromPrice(nextPrice, qty) : '')
    setListHidden(true)
    setHighlight(0)
  }

  function changeQuantity(next: string): void {
    setQuantityRaw(next)
    if (valueEditedRef.current || unitPrice == null) return
    const qty = parseQuantity(next, unit)
    setValueRaw(qty != null && qty > 0 ? estimatedFromPrice(unitPrice, qty) : '')
  }

  function handleProductKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (!listOpen) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlight(index => markedIndex(markedIndex(index, suggestions.length) + step, suggestions.length))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const pick = suggestions[current]
      if (pick) chooseProduct(pick.name, pick.unit, pick.price)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setListHidden(true)
    }
  }

  function problem(field: FormField, text: string): null {
    setBadField(field)
    setError(text)
    // La lista de productos abierta taparía el campo que hay que completar.
    setListHidden(true)
    formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
    return null
  }

  function clearProblem(): void {
    setBadField(null)
    setError(null)
  }

  /** El producto que se está escribiendo, listo para sumar; o marca lo que falta. */
  function readLine(): ShipmentLine | null {
    const name = productName.trim()
    if (!name) return problem('product', 'Elegí el producto.')
    const quantity = parseQuantity(quantityRaw, unit)
    if (quantity == null || quantity <= 0) return problem('quantity', 'Falta la cantidad.')
    const estimatedValue = valueRaw.trim() === '' ? null : parseNumericInput(valueRaw)
    if (valueRaw.trim() !== '' && estimatedValue == null) return problem('value', 'El valor estimado no es válido.')
    return { key: nextLineKey.current++, productName: name, quantity, unit, estimatedValue }
  }

  function clearLine(): void {
    setProductName('')
    setQuantityRaw('')
    setValueRaw('')
    setUnitPrice(null)
    valueEditedRef.current = false
  }

  function addLine(): void {
    if (lines.length >= STORE_TRANSFER_ITEMS_MAX) {
      setError(`Un envío lleva hasta ${STORE_TRANSFER_ITEMS_MAX} productos.`)
      return
    }
    const line = readLine()
    if (!line) return
    clearProblem()
    setLines(prev => [...prev, line])
    clearLine()
    productRef.current?.focus()
  }

  async function save(): Promise<void> {
    clearProblem()
    if (!fromStoreId) { problem('from', 'Elegí de qué local sale.'); return }
    if (!toStoreId) { problem('to', 'Elegí a qué local llega.'); return }
    const occurredAt = transferOccurredAt(date)
    if (!occurredAt) { problem('date', 'Revisá la fecha.'); return }
    // Lo que quedó escrito sin tocar «Agregar» también viaja.
    const typing = productName.trim() !== '' || quantityRaw !== ''
    let items = lines
    if (typing || lines.length === 0) {
      const line = readLine()
      if (!line) return
      items = [...lines, line]
    }
    setSaving(true)
    const result = await window.hw.createStoreTransfer({
      items: items.map(({ key: _key, ...item }) => item),
      fromStoreId,
      toStoreId,
      occurredAt,
      notes: notes.trim() === '' ? null : notes.trim(),
    })
    setSaving(false)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo guardar.')
      return
    }
    setLines([])
    clearLine()
    setNotes('')
    showAppToast(items.length === 1 ? 'Envío guardado' : `Envío guardado con ${items.length} productos`)
    onCreated()
  }

  function fieldClass(field: FormField): string {
    return `${FIELD_BASE} ${badField === field ? 'border-danger' : 'border-line'}`
  }

  const quantityProps = {
    'data-field': 'quantity',
    value: quantityRaw,
    onChange: changeQuantity,
    onFocus: () => setListHidden(true),
    className: fieldClass('quantity'),
  }

  return (
    <form
      ref={formRef}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <h2 className="shrink-0 border-b border-line px-4 py-3 text-sm font-semibold text-ink">Nuevo envío</h2>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 [scrollbar-gutter:stable]">
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 flex min-w-0 items-center gap-3">
            <span className="w-14 shrink-0 whitespace-nowrap text-xs text-muted">Sale de</span>
            <select
              aria-label="Sale de"
              data-field="from"
              value={fromStoreId}
              onChange={event => setFromStoreId(event.target.value)}
              className={fieldClass('from')}
            >
              <option value="" disabled hidden>Elegir local</option>
              {stores.map(store => (
                <option key={store.id} value={store.id}>{store.name}</option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex min-w-0 items-center gap-3">
            <span className="w-14 shrink-0 whitespace-nowrap text-xs text-muted">Llega a</span>
            <select
              aria-label="Llega a"
              data-field="to"
              value={toStoreId}
              onChange={event => setPickedToStoreId(event.target.value)}
              className={fieldClass('to')}
            >
              <option value="" disabled hidden>Elegir local</option>
              {destinations.map(store => (
                <option key={store.id} value={store.id}>{store.name}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs text-muted">Fecha</span>
            <input
              type="date"
              aria-label="Fecha"
              data-field="date"
              value={date}
              onChange={event => setDate(event.target.value)}
              className={fieldClass('date')}
            />
          </label>
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs text-muted">Nota</span>
            <input
              value={notes}
              onChange={event => setNotes(event.target.value)}
              maxLength={300}
              className={`${FIELD_BASE} border-line`}
            />
          </label>
        </div>

        <div className="space-y-3 rounded-lg border border-line bg-app p-3">
          <label className="block space-y-1">
            <span className="block text-xs text-muted">Producto</span>
            <input
              ref={productRef}
              data-field="product"
              value={productName}
              onChange={event => {
                setProductName(event.target.value)
                setHighlight(0)
                setListHidden(false)
                setUnitPrice(null)
                if (!valueEditedRef.current) setValueRaw('')
              }}
              onKeyDownCapture={handleProductKeyDown}
              placeholder="Buscar producto…"
              maxLength={80}
              autoComplete="off"
              className={fieldClass('product')}
            />
            <SuggestPopover anchorRef={productRef} open={listOpen}>
              <ul className="w-full">
                {suggestions.map((suggestion, index) => {
                  const marked = index === current
                  return (
                    <li
                      key={suggestion.id}
                      ref={marked ? node => node?.scrollIntoView?.({ block: 'nearest' }) : undefined}
                      data-merch-marked={marked ? 'true' : undefined}
                      className={`w-full ${marked ? 'bg-accent-soft' : ''}`}
                    >
                      <button
                        type="button"
                        tabIndex={-1}
                        className={`flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm ${
                          marked ? 'bg-accent-soft text-ink' : 'hover:bg-hover'
                        }`}
                        onMouseDown={event => {
                          event.preventDefault()
                          chooseProduct(suggestion.name, suggestion.unit, suggestion.price)
                        }}
                        onMouseEnter={() => setHighlight(index)}
                      >
                        <span className="min-w-0 flex-1 truncate" title={suggestion.title}>{suggestion.label}</span>
                        {suggestion.pluNumber != null && (
                          <span className="shrink-0 text-xs text-muted">PLU {suggestion.pluNumber}</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </SuggestPopover>
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] gap-2">
            <label className="block space-y-1">
              <span className="block text-xs text-muted">Cantidad</span>
              {unit === 'kg'
                ? <DecimalInput {...quantityProps} weightMode maxDecimals={3} />
                : <NumericInput {...quantityProps} />}
            </label>
            <label className="block space-y-1">
              <span className="block text-xs text-muted">Unidad</span>
              <select
                aria-label="Unidad"
                value={unit}
                onChange={event => {
                  setUnit(event.target.value as StoreTransferUnit)
                  setQuantityRaw('')
                  setUnitPrice(null)
                  if (!valueEditedRef.current) setValueRaw('')
                }}
                className={`${FIELD_BASE} border-line`}
              >
                <option value="kg">kg</option>
                <option value="u">unidades</option>
                <option value="cajon">cajones</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="block truncate text-xs text-muted" title="No es una compra ni un gasto">Valor (opcional)</span>
              <NumericInput
                aria-label="Valor estimado"
                data-field="value"
                value={valueRaw}
                onChange={next => {
                  valueEditedRef.current = true
                  setValueRaw(next)
                }}
                className={fieldClass('value')}
              />
            </label>
          </div>
          <Button type="button" variant="secondary" size="sm" className="w-full" disabled={saving} onClick={addLine}>
            + Agregar otro producto
          </Button>
        </div>

        {lines.length > 0 && (
          <ul aria-label="Productos del envío" className="divide-y divide-line rounded-lg border border-line">
            {lines.map(line => (
              <li key={line.key} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium text-ink" title={line.productName}>{line.productName}</span>
                <span className="shrink-0 tabular-nums text-ink">{transferQuantityText(line.quantity, line.unit)}</span>
                {line.estimatedValue != null && (
                  <span className="shrink-0 tabular-nums text-muted">{formatARS(line.estimatedValue)}</span>
                )}
                <button
                  type="button"
                  aria-label={`Quitar ${line.productName}`}
                  disabled={saving}
                  onClick={() => setLines(prev => prev.filter(other => other.key !== line.key))}
                  className="shrink-0 rounded px-1 text-base leading-none text-muted hover:text-danger-ink"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="shrink-0 space-y-2 border-t border-line p-4">
        {error && <p role="alert" className="truncate text-sm text-danger-ink" title={error}>{error}</p>}
        <Button type="submit" disabled={saving} className="w-full">Guardar envío</Button>
      </div>
    </form>
  )
}

/** Tres columnas fijas: así los números quedan alineados entre envíos. Si no entra, el producto va arriba. */
const SHIPMENT_GRID = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_calc(9rem*var(--letter))] items-center gap-x-4 lg:grid-cols-[minmax(0,1fr)_calc(6rem*var(--letter))_calc(7rem*var(--letter))_calc(9.5rem*var(--letter))]'
const SHIPMENT_PRODUCT = 'col-span-full min-w-0 lg:col-span-1'

function Shipment({
  rows,
  session,
  fromName,
  toName,
  onChanged,
}: {
  rows: StoreTransferRow[]
  session: Pick<SessionInfo, 'userId' | 'role'>
  fromName: string
  toName: string
  onChanged: () => void
}) {
  /** Arranca en lo que se mandó: se toca solo lo que llegó distinto. */
  const [received, setReceived] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [badId, setBadId] = useState<string | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const first = rows[0]!
  const route = `${fromName} → ${toName}`
  const day = civilYmd(new Date(first.occurredAt))
  const pending = rows.filter(storeTransferIsPending)
  const canCancel = pending.length > 0 && (session.role === 'admin' || session.userId === first.createdBy)
  const values = rows.flatMap(row => (row.estimatedValue != null && row.status !== 'cancelled' ? [row.estimatedValue] : []))

  function receivedText(row: StoreTransferRow): string {
    return received[row.id] ?? quantityInputText(row.quantity, row.unit)
  }

  async function confirm(): Promise<void> {
    const items: Array<{ id: string; receivedQuantity: number }> = []
    for (const row of pending) {
      const typed = received[row.id]
      const receivedQuantity = typed == null ? row.quantity : parseQuantity(typed, row.unit)
      if (receivedQuantity == null) {
        setBadId(row.id)
        setError(`Falta cuánto llegó de ${row.productName}. Si no llegó, poné 0.`)
        listRef.current?.querySelector<HTMLElement>(`[data-row="${row.id}"]`)?.focus()
        return
      }
      items.push({ id: row.id, receivedQuantity })
    }
    setBusy(true)
    setError(null)
    setBadId(null)
    const result = await window.hw.confirmStoreTransfer({ items })
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo confirmar.')
      return
    }
    showAppToast(result.data.hasDifference ? 'Envío recibido con diferencia' : 'Envío recibido', result.data.hasDifference ? 'warning' : 'success')
    onChanged()
  }

  async function cancel(): Promise<void> {
    setBusy(true)
    setError(null)
    const result = await window.hw.cancelStoreTransfer({ ids: pending.map(row => row.id) })
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo cancelar.')
      return
    }
    showAppToast('Envío cancelado', 'warning')
    onChanged()
  }

  return (
    <article aria-label={`Envío ${route}`} className="space-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-semibold text-ink">
          {route}
          <span className="ml-2 font-normal text-muted">
            {`${day.slice(8, 10)}/${day.slice(5, 7)}`}
            {rows.length > 1 && ` · ${rows.length} productos`}
          </span>
        </p>
        {values.length > 0 && (
          <span className="shrink-0 text-sm text-muted">
            {'Valor estimado '}
            <span className="tabular-nums text-ink">{formatARS(values.reduce((sum, value) => sum + value, 0))}</span>
          </span>
        )}
        <TransferStatusTag label={storeTransferGroupLabel(rows)} />
      </div>

      <div className="rounded-lg border border-line bg-app px-3">
        <div className={`${SHIPMENT_GRID} py-1.5 text-xs text-muted`}>
          <span className="hidden lg:block">Producto</span>
          <span className="text-right">Se mandó</span>
          <span className="text-right">Valor</span>
          <span className="text-right">Llegó</span>
        </div>
        <ul ref={listRef}>
          {rows.map(row => {
            const cancelled = row.status === 'cancelled'
            const inputProps = {
              'aria-label': `Cuánto llegó de ${row.productName}`,
              'data-row': row.id,
              value: receivedText(row),
              onChange: (next: string) => setReceived(prev => ({ ...prev, [row.id]: next })),
              disabled: busy,
              className: `h-8 w-24 rounded-lg border bg-input px-2 text-right text-sm tabular-nums text-ink focus:border-line-accent focus:outline-none ${badId === row.id ? 'border-danger' : 'border-line'}`,
            }
            return (
              <li key={row.id} className={`${SHIPMENT_GRID} min-h-[2.75rem] border-t border-line py-1.5 text-sm`}>
                <span className={`${SHIPMENT_PRODUCT} break-words font-medium ${cancelled ? 'text-muted line-through' : 'text-ink'}`} title={row.productName}>{row.productName}</span>
                <span className="text-right tabular-nums text-ink">{transferQuantityText(row.quantity, row.unit)}</span>
                <span className="text-right tabular-nums text-muted">{row.estimatedValue != null ? formatARS(row.estimatedValue) : '—'}</span>
                {row.status === 'pending' ? (
                  <span className="flex items-center justify-end gap-2">
                    {row.unit === 'kg'
                      ? <DecimalInput {...inputProps} weightMode maxDecimals={3} />
                      : <NumericInput {...inputProps} />}
                    <span className="w-9 text-xs text-muted">{UNIT_SHORT[row.unit]}</span>
                  </span>
                ) : (
                  <span className={`text-right tabular-nums ${row.hasDifference ? 'font-semibold text-danger-ink' : 'text-ink'}`}>
                    {row.receivedQuantity != null ? transferQuantityText(row.receivedQuantity, row.unit) : '—'}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      {(first.notes || pending.length > 0) && (
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm text-muted" title={first.notes ?? undefined}>{first.notes}</p>
          {canCancel && (
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => { void cancel() }}>
              Cancelar envío
            </Button>
          )}
          {pending.length > 0 && (
            <Button type="button" size="sm" disabled={busy} onClick={() => { void confirm() }}>Confirmar llegada</Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="truncate text-sm text-danger-ink" title={error}>{error}</p>}
    </article>
  )
}
