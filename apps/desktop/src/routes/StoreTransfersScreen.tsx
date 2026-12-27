/**
 * Mercadería entre locales: a la izquierda, los envíos de la semana (los que faltan
 * recibir primero); a la derecha, el envío nuevo o el que se tocó en la lista.
 *
 * Cancelar se puede deshacer mientras está el aviso: recién se cancela de verdad cuando
 * el aviso se va o al salir de la pantalla. Si la app se cierra antes, queda pendiente.
 *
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
import MoneyField, { MONEY_FIELD_PADDING } from '../components/MoneyField'
import TransferStatusTag from '../components/TransferStatusTag'
import { Button, SuggestLayer, SuggestPopover } from '../components/ui'
import { formatARS, toLocalTime } from '../lib/datetime'
import { formatIntegerWithDots, formatKgQuantity, parseDecimalInput, parseNumericInput } from '../lib/numericInput'
import { transferQuantityText } from '../lib/transferText'
import type { AdminProductRow, SessionInfo, StoreRow, StoreTransferRow } from '../types/hw-api'
import { dismissAppToast, showAppToast } from '../components/ui/AppToast'
import ShipmentProducts from '../components/ShipmentProducts'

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

function shortDay(iso: string): string {
  const ymd = civilYmd(new Date(iso))
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
}

/** La fecha del envío es un día sin hora; la hora es la de cuando se cargó. */
function shipmentWhen(row: StoreTransferRow): string {
  const day = shortDay(row.occurredAt)
  const loaded = shortDay(row.createdAt)
  // Sin cortes adentro de la hora («09:10 a. m.»).
  const time = toLocalTime(row.createdAt).replace(/\s/g, '\u00a0')
  return day === loaded ? `${day} · ${time}` : `${day} · cargado ${loaded}\u00a0${time}`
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
  /** Id del primer producto del envío abierto. Null: envío nuevo. */
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [cancelledIds, setCancelledIds] = useState<ReadonlySet<string>>(new Set())
  /** Cancelados que todavía se pueden deshacer, por envío. */
  const undoableRef = useRef(new Map<string, { ids: string[]; toastId: number }>())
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

  function showAsPending(ids: string[]): void {
    setCancelledIds(prev => new Set([...prev].filter(id => !ids.includes(id))))
  }

  function cancelShipment(key: string, ids: string[]): void {
    setCancelledIds(prev => new Set([...prev, ...ids]))
    const entry = { ids, toastId: 0 }
    undoableRef.current.set(key, entry)
    entry.toastId = showAppToast('Envío cancelado', 'warning', {
      action: {
        label: 'Deshacer',
        onClick: () => {
          undoableRef.current.delete(key)
          showAsPending(ids)
        },
      },
      onExpire: () => { void commitCancel(key) },
    })
  }

  async function commitCancel(key: string): Promise<void> {
    const entry = undoableRef.current.get(key)
    if (!entry) return
    undoableRef.current.delete(key)
    const result = await window.hw.cancelStoreTransfer({ ids: entry.ids })
      .catch(() => ({ ok: false as const, error: 'No se pudo cancelar.' }))
    if (!result.ok) {
      showAsPending(entry.ids)
      showAppToast(`El envío no se canceló. ${result.error}`, 'danger')
    }
    reloadList()
  }

  /** Al salir ya no se puede deshacer: se cancela en el momento, con la sesión todavía abierta. */
  function settleCancels(): void {
    for (const [key, entry] of [...undoableRef.current]) {
      dismissAppToast(entry.toastId)
      void commitCancel(key)
    }
  }
  const settleRef = useRef(settleCancels)
  settleRef.current = settleCancels
  useEffect(() => () => settleRef.current(), [])

  function changeWeek(step: number): void {
    setSelectedId(null)
    setWeekOffset(value => value + step)
  }

  const caption = formatWeekRangeLabel(week.startYmd, week.endInclusiveYmd)
  const shipments = useMemo(() => shipmentsOf(rows.map(row => (
    row.status === 'pending' && cancelledIds.has(row.id) ? { ...row, status: 'cancelled' as const } : row
  ))), [rows, cancelledIds])
  const pendingShipments = shipments.filter(shipment => shipment.some(storeTransferIsPending))
  const settledShipments = shipments.filter(shipment => !shipment.some(storeTransferIsPending))
  const selected = selectedId ? shipments.find(shipment => shipment.some(row => row.id === selectedId)) ?? null : null
  const nameOf = (id: string) => storeName.get(id) ?? id

  const shipmentRow = (shipment: StoreTransferRow[]) => {
    const first = shipment[0]!
    const active = shipment === selected
    const label = storeTransferGroupLabel(shipment)
    return (
      <li key={first.id}>
        <button
          type="button"
          aria-pressed={active}
          onClick={() => setSelectedId(active ? null : first.id)}
          className={`block w-full min-w-0 border-l-4 px-3 py-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
            active ? 'border-l-accent bg-hover' : 'border-l-transparent hover:bg-hover'
          }`}
        >
          <span className="flex min-w-0 items-start gap-3">
            <ShipmentProducts
              products={shipment.map(row => `${row.productName} ${transferQuantityText(row.quantity, row.unit)}`)}
              struck={label === 'Cancelado'}
            />
            <TransferStatusTag label={label} />
          </span>
          <span className="mt-0.5 block break-words text-xs text-muted">
            {`${nameOf(first.fromStoreId)} → ${nameOf(first.toStoreId)} · ${shipmentWhen(first)}`}
          </span>
        </button>
      </li>
    )
  }

  const section = (title: string, list: StoreTransferRow[][]) => list.length > 0 && (
    <section aria-label={title}>
      <h3 className="px-4 pb-1 pt-3 text-xs font-semibold text-muted">{title}</h3>
      <ul className="divide-y divide-line">{list.map(shipmentRow)}</ul>
    </section>
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Mercadería entre locales"
        subtitle={caption}
        onBack={() => { settleCancels(); onBack() }}
        onLogout={() => { settleCancels(); onLogout() }}
      />
      <SuggestLayer className="min-h-0 flex-1">
        <div className="flex h-full min-h-0 gap-4 px-6 py-4">
          <aside className="flex min-h-0 w-[clamp(22rem*var(--letter),36%,34rem*var(--letter))] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-panel">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <div className="flex gap-1 whitespace-nowrap" role="tablist" aria-label="Filtrar envíos">
                <FilterTab active={filter === 'all'} onClick={() => setFilter('all')}>
                  {`Todos (${shipments.length})`}
                </FilterTab>
                <FilterTab active={filter === 'pending'} onClick={() => setFilter('pending')}>
                  {`Pendientes (${pendingShipments.length})`}
                </FilterTab>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <WeekButton label="Semana anterior" disabled={weekOffset <= MIN_WEEK_OFFSET} onClick={() => changeWeek(-1)} />
                <WeekButton label="Semana siguiente" next disabled={weekOffset === 0} onClick={() => changeWeek(1)} />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2 [scrollbar-gutter:stable]">
              {error && <p className="truncate px-4 py-3 text-sm text-danger-ink" title={error}>{error}</p>}
              {loading && rows.length === 0 && <p className="px-4 py-3 text-sm text-muted">Cargando…</p>}
              {!loading && !error && (filter === 'pending' ? pendingShipments : shipments).length === 0 && (
                <p className="px-4 py-3 text-sm text-muted">
                  {filter === 'pending' ? 'No hay envíos pendientes en esta semana.' : 'No hay mercadería en esta semana.'}
                </p>
              )}
              {section('Por llegar', pendingShipments)}
              {filter === 'all' && section(pendingShipments.length > 0 ? 'Resto de la semana' : 'Envíos de la semana', settledShipments)}
            </div>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-panel">
            {selected && (
              <Shipment
                key={selected[0]!.id}
                rows={selected}
                session={session}
                fromName={nameOf(selected[0]!.fromStoreId)}
                toName={nameOf(selected[0]!.toStoreId)}
                onNew={() => setSelectedId(null)}
                onCancel={ids => cancelShipment(selected[0]!.id, ids)}
                onChanged={reloadList}
              />
            )}
            {/* Sigue armado aunque se consulte otro envío: lo que se estaba cargando no se pierde. */}
            <div className="flex min-h-0 flex-1 flex-col" style={selected ? { display: 'none' } : undefined}>
              <TransferForm
                session={session}
                stores={stores}
                defaultFromStoreId={session.storeId ?? ''}
                onCreated={reloadList}
              />
            </div>
          </section>
        </div>
      </SuggestLayer>
    </div>
  )
}

function WeekButton({ label, next = false, disabled, onClick }: { label: string; next?: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" className="!px-2" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden>
        <path d={next ? 'M8 5l5 5-5 5' : 'M12 5l-5 5 5 5'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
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
  productId: string
  pluNumber: number | null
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

/**
 * `fromOrigin`: el catálogo leído es el del local de origen. Si no, no se sabe qué está
 * disponible allá ni a qué precio: se ofrece todo lo activo, sin valor sugerido.
 */
function catalogForIntake(rows: AdminProductRow[], fromOrigin: boolean): TransferCatalogProduct[] {
  return productsForCatalogIntake(rows.filter(product => product.active && (!fromOrigin || product.available)))
    // Lo que la lista no ofrece nunca (Maple x2) tampoco vale escrito a mano.
    .filter(product => matchVisitMerchProducts([product], '').length > 0)
    .map(product => ({
      id: product.id,
      name: product.name,
      unit: product.unit,
      pluNumber: product.pluNumber,
      price: fromOrigin ? catalogPrice(product.price) : null,
    }))
}

function productsNamed(products: TransferCatalogProduct[], text: string): TransferCatalogProduct[] {
  const key = normalizeCatalogSearch(text)
  return key ? products.filter(product => normalizeCatalogSearch(product.name) === key) : []
}

/** Lo escrito vale como elegido solo si es el nombre exacto de un único producto. */
function onlyProductNamed(products: TransferCatalogProduct[], text: string): TransferCatalogProduct | null {
  const named = productsNamed(products, text)
  return named.length === 1 ? named[0]! : null
}

function TransferForm({
  session,
  stores,
  defaultFromStoreId,
  onCreated,
}: {
  session: Pick<SessionInfo, 'role' | 'storeId'>
  stores: StoreRow[]
  defaultFromStoreId: string
  onCreated: () => void
}) {
  const [productName, setProductName] = useState('')
  /** El producto del catálogo que corresponde a lo escrito. Null: falta elegirlo. */
  const [picked, setPicked] = useState<TransferCatalogProduct | null>(null)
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
  /** Null mientras no se leyó. */
  const [catalog, setCatalog] = useState<TransferCatalogProduct[] | null>(null)
  const [highlight, setHighlight] = useState(0)
  const [listHidden, setListHidden] = useState(false)
  const productRef = useRef<HTMLInputElement>(null)

  // El destino es siempre otro local. Si queda uno solo posible, es ese.
  const destinations = stores.filter(store => store.id !== fromStoreId)
  const toStoreId = destinations.some(store => store.id === pickedToStoreId)
    ? pickedToStoreId
    : fromStoreId && destinations.length === 1 ? destinations[0]!.id : ''

  // La cajera solo puede leer el catálogo de su local. El id de un producto es el mismo en todos.
  const catalogStoreId = session.role !== 'admin' && session.storeId ? session.storeId : fromStoreId

  useEffect(() => {
    if (!fromStoreId || typeof window.hw.getAllProducts !== 'function') {
      setCatalog(null)
      return
    }
    let cancelled = false
    setCatalog(null)
    void window.hw.getAllProducts(catalogStoreId).then(result => {
      if (cancelled) return
      if (!result.ok) {
        setError('No se pudo leer el catálogo.')
        return
      }
      setCatalog(catalogForIntake(result.data, catalogStoreId === fromStoreId))
    })
    return () => { cancelled = true }
  }, [fromStoreId, catalogStoreId])

  // Con otro catálogo, lo elegido tiene que seguir estando en la lista.
  useEffect(() => {
    if (!catalog) return
    const same = catalog.find(product => product.id === picked?.id)
    if (same) {
      setPicked(same)
      return
    }
    const named = onlyProductNamed(catalog, productName)
    if (named) applyProduct(named)
    else setPicked(null)
  }, [catalog])

  const suggestions = useMemo(() => {
    if (!catalog) return []
    // El que se llama igual a lo escrito va primero: es el que marca Enter.
    const named = productsNamed(catalog, productName)
    return [...named, ...matchVisitMerchProducts(catalog, productName).filter(product => !named.includes(product))]
  }, [catalog, productName])
  const listOpen = Boolean(productName.trim()) && !listHidden && catalog != null
  const current = markedIndex(highlight, suggestions.length)

  /** Deja elegido el producto y acomoda la unidad y el valor sugerido. */
  function applyProduct(product: TransferCatalogProduct): void {
    setPicked(product)
    if (badField === 'product') clearProblem()
    const nextUnit: StoreTransferUnit = product.unit === 'kg' ? 'kg' : 'u'
    const unitChanged = unit !== nextUnit
    if (unitChanged) {
      setUnit(nextUnit)
      setQuantityRaw('')
    }
    setUnitPrice(product.price)
    valueEditedRef.current = false
    const qty = parseQuantity(unitChanged ? '' : quantityRaw, nextUnit)
    setValueRaw(product.price != null && qty != null && qty > 0 ? estimatedFromPrice(product.price, qty) : '')
  }

  function chooseProduct(product: TransferCatalogProduct): void {
    setProductName(product.name.slice(0, 80))
    applyProduct(product)
    setListHidden(true)
    setHighlight(0)
  }

  function typeProduct(text: string): void {
    setProductName(text)
    setHighlight(0)
    setListHidden(false)
    const named = catalog ? onlyProductNamed(catalog, text) : null
    if (named) {
      if (named.id !== picked?.id) applyProduct(named)
      return
    }
    // Cambió el texto: nunca queda el producto de antes con otro nombre.
    setPicked(null)
    setUnitPrice(null)
    if (!valueEditedRef.current) setValueRaw('')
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
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setListHidden(true)
      return
    }
    // Sin resultados, Enter sigue al formulario y ahí se explica qué falta.
    if (suggestions.length === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlight(index => markedIndex(markedIndex(index, suggestions.length) + step, suggestions.length))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const pick = suggestions[current]
      if (pick) chooseProduct(pick)
    }
  }

  function problem(field: FormField, text: string): null {
    setBadField(field)
    setError(text)
    // La lista de productos abierta taparía el campo que hay que completar.
    // Si lo que falta es el producto, se muestra para elegirlo.
    setListHidden(field !== 'product')
    formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
    return null
  }

  function clearProblem(): void {
    setBadField(null)
    setError(null)
  }

  /** El producto que se está escribiendo, listo para sumar; o marca lo que falta. */
  function readLine(): ShipmentLine | null {
    if (!fromStoreId) return problem('from', 'Elegí de qué local sale.')
    if (!picked) return problem('product', 'Elegí el producto de la lista.')
    const quantity = parseQuantity(quantityRaw, unit)
    if (quantity == null || quantity <= 0) return problem('quantity', 'Falta la cantidad.')
    const estimatedValue = valueRaw.trim() === '' ? null : parseNumericInput(valueRaw)
    if (valueRaw.trim() !== '' && estimatedValue == null) return problem('value', 'El valor estimado no es válido.')
    return {
      key: nextLineKey.current++,
      productId: picked.id,
      pluNumber: picked.pluNumber,
      productName: picked.name,
      quantity,
      unit,
      estimatedValue,
    }
  }

  function clearLine(): void {
    setProductName('')
    setPicked(null)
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
      items: items.map(({ productId, quantity, unit: lineUnit, estimatedValue }) => (
        { productId, quantity, unit: lineUnit, estimatedValue }
      )),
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
      <h2 className="shrink-0 border-b border-line px-5 py-3 text-base font-semibold text-ink">Nuevo envío</h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_calc(10rem*var(--letter))] gap-3">
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs text-muted">Sale de</span>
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
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs text-muted">Llega a</span>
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
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2.5 rounded-lg border border-line bg-app p-3 xl:grid-cols-[minmax(0,1fr)_calc(6rem*var(--letter))_calc(7rem*var(--letter))_calc(8rem*var(--letter))_auto]">
          <label className="col-span-full block min-w-0 space-y-1 xl:col-span-1">
            <span className="block text-xs text-muted">Producto</span>
            <input
              ref={productRef}
              data-field="product"
              value={productName}
              onChange={event => typeProduct(event.target.value)}
              onKeyDownCapture={handleProductKeyDown}
              placeholder="Buscar producto…"
              maxLength={80}
              autoComplete="off"
              className={fieldClass('product')}
            />
            <SuggestPopover anchorRef={productRef} open={listOpen}>
              <ul className="w-full">
                {suggestions.length === 0 && <li className="px-3 py-2 text-sm text-muted">No está en el catálogo.</li>}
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
                          chooseProduct(suggestion)
                        }}
                        onMouseEnter={() => setHighlight(index)}
                      >
                        <span className="min-w-0 flex-1 truncate" title={suggestion.name}>{suggestion.name}</span>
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
              <MoneyField>
                <NumericInput
                  aria-label="Valor estimado"
                  data-field="value"
                  value={valueRaw}
                  onChange={next => {
                    valueEditedRef.current = true
                    setValueRaw(next)
                  }}
                  className={`${fieldClass('value')} ${MONEY_FIELD_PADDING}`}
                />
              </MoneyField>
            </label>
          <Button type="button" variant="secondary" className="h-9 whitespace-nowrap" disabled={saving} onClick={addLine}>
            + Agregar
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
      <div className="shrink-0 space-y-2 border-t border-line px-5 py-3">
        {error && <p role="alert" className="truncate text-sm text-danger-ink" title={error}>{error}</p>}
        <div className="flex items-center gap-3">
          <input
            aria-label="Nota"
            value={notes}
            onChange={event => setNotes(event.target.value)}
            maxLength={300}
            placeholder="Nota"
            className={`${FIELD_BASE} flex-1 border-line`}
          />
          <Button type="submit" disabled={saving} className="shrink-0">Guardar envío</Button>
        </div>
      </div>
    </form>
  )
}

/** Tres columnas fijas: así los números quedan alineados. */
const SHIPMENT_GRID = 'grid grid-cols-[minmax(0,1fr)_calc(5.5rem*var(--letter))_calc(5.75rem*var(--letter))_calc(8rem*var(--letter))] items-center gap-x-3'

function Shipment({
  rows,
  session,
  fromName,
  toName,
  onNew,
  onCancel,
  onChanged,
}: {
  rows: StoreTransferRow[]
  session: Pick<SessionInfo, 'userId' | 'role'>
  fromName: string
  toName: string
  onNew: () => void
  onCancel: (ids: string[]) => void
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
  const confirmed = rows.find(row => row.confirmedAt)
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

  return (
    <article aria-label={`Envío ${route}`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-ink" title={route}>{route}</h2>
          <p className="truncate text-xs text-muted">
            {shipmentWhen(first)}
            {values.length > 0 && ` · Valor estimado ${formatARS(values.reduce((sum, value) => sum + value, 0))}`}
          </p>
        </div>
        <TransferStatusTag label={storeTransferGroupLabel(rows)} />
        <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={onNew}>+ Nuevo envío</Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 [scrollbar-gutter:stable]">
        <div className={`${SHIPMENT_GRID} pb-1.5 text-xs text-muted`}>
          <span>Producto</span>
          <span className="text-right">Se mandó</span>
          <span className="text-right">Valor</span>
          <span>Llegó</span>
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
              className: `h-8 w-full min-w-0 flex-1 rounded-lg border bg-input px-2 text-sm tabular-nums text-ink focus:border-line-accent focus:outline-none ${badId === row.id ? 'border-danger' : 'border-line'}`,
            }
            return (
              <li key={row.id} className={`${SHIPMENT_GRID} min-h-[2.75rem] border-t border-line py-1.5 text-sm`}>
                <span className={`min-w-0 break-words font-medium ${cancelled ? 'text-muted line-through' : 'text-ink'}`} title={row.productName}>{row.productName}</span>
                <span className="text-right tabular-nums text-ink">{transferQuantityText(row.quantity, row.unit)}</span>
                <span className="text-right tabular-nums text-muted">{row.estimatedValue != null ? formatARS(row.estimatedValue) : '—'}</span>
                {row.status === 'pending' ? (
                  <span className="flex items-center gap-2">
                    {row.unit === 'kg'
                      ? <DecimalInput {...inputProps} weightMode maxDecimals={3} />
                      : <NumericInput {...inputProps} />}
                    <span className="w-8 shrink-0 text-xs text-muted">{UNIT_SHORT[row.unit]}</span>
                  </span>
                ) : (
                  <span className={`tabular-nums ${row.hasDifference ? 'font-semibold text-danger-ink' : 'text-ink'}`}>
                    {row.receivedQuantity != null ? transferQuantityText(row.receivedQuantity, row.unit) : '—'}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {first.notes && <p className="mt-3 break-words text-sm text-ink"><span className="text-muted">Nota: </span>{first.notes}</p>}
        <div className="mt-3 space-y-0.5 text-xs text-muted">
          <p>{stamp('Cargado', first.createdByName, first.createdAt)}</p>
          {confirmed?.confirmedAt && <p>{stamp('Recibido', confirmed.confirmedByName, confirmed.confirmedAt)}</p>}
        </div>
      </div>

      {pending.length > 0 && (
        <div className="shrink-0 space-y-2 border-t border-line px-5 py-3">
          {error && <p role="alert" className="truncate text-sm text-danger-ink" title={error}>{error}</p>}
          <div className="flex items-center justify-end gap-2">
            {canCancel && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => onCancel(pending.map(row => row.id))}>
                Cancelar envío
              </Button>
            )}
            <Button type="button" disabled={busy} onClick={() => { void confirm() }}>Confirmar llegada</Button>
          </div>
        </div>
      )}
    </article>
  )
}

/** «Cargado por Ana · 23/12, 02:35 p. m.» */
function stamp(what: string, who: string | null | undefined, at: string): string {
  return `${what}${who ? ` por ${who}` : ''} · ${shortDay(at)}, ${toLocalTime(at)}`
}
