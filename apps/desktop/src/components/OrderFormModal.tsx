/**
 * Alta y edición de pedido. Lo abren el POS (Tomar pedido) y Pedidos.
 * El alta comparte un borrador en memoria; editar un pedido guardado no lo pisa.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import NumericInput from './NumericInput'
import DecimalInput from './DecimalInput'
import { Button, CollapseReveal, Modal, ModalCloseButton, SuggestPopover } from './ui'
import { showAppToast } from './ui/AppToast'
import { formatNumericInputValue, parseDecimalInput, parseNumericInput } from '../lib/numericInput'
import { formatARS, formatYmd, todayLocalYmd } from '../lib/datetime'
import { formatPhoneInput } from '../lib/phoneInput'
import { estimateKgFromPiece, formatKgQty, pieceWeightDecisions, type PieceWeightChange } from '@carniceria/shared'
import {
  blankOrderForm,
  clearOrderCreateDraft,
  depositTotal,
  DEPOSIT_METHOD_LABELS,
  estimatedBudgetTotal,
  getOrderCreateDraft,
  kgLineMissingWeight,
  orderCreateDraftHasContent,
  orderFormFromOrder,
  resetOrderCreateDraft,
  resolvedBudgetLines,
  seedOrderCreateDraft,
  TIME_SLOT_LABELS,
  updateOrderCreateDraft,
  useOrderCreateDraft,
  type BudgetCartDraft,
  type OrderFormState,
} from '../lib/orderCreateDraft'
import {
  searchProductsByQuery,
  summarizeBudgetItems,
  pickupHoursLiveErrorOnDate,
  pickupSlotAvailability,
  pickupSlotRegistrationError,
  storeHoursSourceFromRecord,
  type StoreHoursSource,
} from '@carniceria/shared'
import type {
  CreateOrderPayload,
  DepositMethod,
  OrderRow,
  OrderTimeSlot,
  ProductRow,
  StoreRow,
  UpdateOrderPayload,
} from '../types/hw-api'

const ADD_BUTTON =
  'flex-1 rounded-lg border border-dashed border-line-strong bg-panel px-3 py-2.5 text-base font-medium text-accent hover:bg-hover'

/**
 * Con seña (hasta 2 medios) y nota abiertas entra todo sin barra. Con la pantalla
 * agrandada queda menos alto: ahí los campos y los espacios se achican un poco más.
 */
const LEFT_COLUMN = [
  'w-[42%] max-w-md shrink-0 space-y-3 overflow-y-auto border-r border-line bg-app px-5 py-3',
  '[&_:is(input,select,textarea)]:py-1.5',
  '[@media(max-height:700px)]:space-y-1.5 [@media(max-height:700px)]:py-2',
  '[@media(max-height:700px)]:[&_:is(input,select,textarea)]:py-1',
  '[@media(max-height:700px)]:[&_textarea]:h-[2.125rem]',
  '[@media(max-height:700px)]:[&_button]:py-1',
].join(' ')

type MissingField = 'store' | 'name' | 'date' | 'time' | 'deposit' | 'products'

const DEPOSIT_METHODS: DepositMethod[] = ['cash', 'debit', 'wallet', 'credit']

/** Los mismos colores de cada medio de pago que usa el resto de la app. */
const METHOD_TONE: Record<DepositMethod, string> = {
  cash: 'border-pay-cash bg-pay-cash-soft text-pay-cash',
  debit: 'border-pay-debit bg-pay-debit-soft text-pay-debit',
  wallet: 'border-pay-wallet bg-pay-wallet-soft text-pay-wallet',
  credit: 'border-pay-credit bg-pay-credit-soft text-pay-credit',
}

const ICONS = {
  client: 'M10 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm-6 7a6 6 0 0112 0',
  pickup: 'M5 4h10a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zm-2 4h14M7 2v4m6-4v4',
  deposit: 'M3 6h14v9H3zM10 12.5a2 2 0 100-4 2 2 0 000 4z',
  note: 'M5 3h10v14H5zM8 7h4M8 10h4M8 13h2',
  products: 'M3 7h14l-1.5 9h-11zM7 7l3-4 3 4',
}

function kgFieldValue(kg: number): string {
  return String(kg).replace('.', ',')
}

function pieceDecisionsFor(cart: BudgetCartDraft[], stored: Record<string, number>) {
  return pieceWeightDecisions(cart.flatMap(line => {
    if (line.unit !== 'kg' || !line.productId) return []
    const units = parseNumericInput(line.requestedUnitsRaw)
    const totalKg = parseDecimalInput(line.qtyRaw)
    if (units == null || units <= 0 || totalKg == null || totalKg <= 0) return []
    return [{ productId: line.productId, name: line.name, totalKg, units }]
  }), stored)
}

export interface OrderFormModalProps {
  open: boolean
  mode: 'create' | 'edit'
  editingOrder?: OrderRow | null
  onClose: () => void
  onSaved: (order: OrderRow, mode: 'create' | 'edit') => void
  /** Admin en el hub, sin turno: elige el local del pedido. */
  showStoreFilter: boolean
  /** Local cuyos horarios validan el retiro cuando no hay selector. */
  hoursStoreId?: string
  /** Local que se preselecciona al sembrar un alta vacía. */
  defaultStoreId?: string
  /** Si el padre ya los tiene, no se vuelven a pedir. */
  stores?: StoreRow[]
}

export default function OrderFormModal({
  open,
  mode,
  editingOrder = null,
  onClose,
  onSaved,
  showStoreFilter,
  hoursStoreId = '',
  defaultStoreId = '',
  stores: storesProp,
}: OrderFormModalProps) {
  const draft = useOrderCreateDraft()
  const [editForm, setEditForm] = useState<OrderFormState>(() =>
    editingOrder ? orderFormFromOrder(editingOrder) : blankOrderForm(),
  )
  const form = mode === 'edit' ? editForm : draft
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showDepositConfirm, setShowDepositConfirm] = useState(false)
  const [pieceWeights, setPieceWeights] = useState<Record<string, number>>({})
  const [pieceChanges, setPieceChanges] = useState<PieceWeightChange[]>([])
  const [showPiecePrompt, setShowPiecePrompt] = useState(false)
  const pieceChoiceRef = useRef<'remember' | 'keep' | null>(null)
  /** Seña y nota arrancan cerradas; con datos cargados se muestran solas. */
  const [depositOpen, setDepositOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [openMethods, setOpenMethods] = useState<DepositMethod[]>([])
  /** Se enciende al querer guardar con algo faltante. */
  const [attempted, setAttempted] = useState(false)
  const storeRef = useRef<HTMLSelectElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const timeRef = useRef<HTMLInputElement>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [catalog, setCatalog] = useState<ProductRow[]>([])
  const [fetchedStores, setFetchedStores] = useState<StoreRow[]>([])
  const [budgetSearch, setBudgetSearch] = useState('')
  const [budgetSuggestions, setBudgetSuggestions] = useState<ProductRow[]>([])
  const [budgetHighlight, setBudgetHighlight] = useState(0)
  const [budgetSuggestionsHidden, setBudgetSuggestionsHidden] = useState(false)
  const budgetSearchRef = useRef<HTMLInputElement>(null)
  const customerNameRef = useRef<HTMLInputElement>(null)
  const lastQtyRef = useRef<HTMLInputElement>(null)
  const prevCartLen = useRef(mode === 'edit'
    ? (editingOrder?.budgetItems?.length ?? 0)
    : getOrderCreateDraft().budgetCart.length)
  const alive = useRef(true)

  const stores = storesProp ?? fetchedStores
  const title = mode === 'edit' ? 'Editar pedido' : 'Nuevo pedido'

  function patchForm(updater: (prev: OrderFormState) => OrderFormState): void {
    if (mode === 'edit') setEditForm(updater)
    else updateOrderCreateDraft(updater)
  }

  const hoursSourceFor = useCallback((storeId: string): StoreHoursSource | null => {
    const id = showStoreFilter
      ? storeId
      : (hoursStoreId || stores[0]?.id || '')
    const store = stores.find(item => item.id === id)
    return store ? storeHoursSourceFromRecord(store) : null
  }, [showStoreFilter, hoursStoreId, stores])

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    if (!open || mode !== 'create') return
    seedOrderCreateDraft(defaultStoreId)
  }, [open, mode, defaultStoreId])

  // El modal enfoca el panel al abrirse y le saca el foco a este campo.
  // Este efecto corre después. Si el nombre está deshabilitado, no lo toca.
  useEffect(() => {
    if (!open) return
    const input = customerNameRef.current
    if (!input || input.disabled) return
    input.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    window.hw.getProducts()
      .then(result => {
        if (cancelled) return
        if (!result.ok) {
          setFormError(result.error)
          return
        }
        setCatalog(result.data)
      })
      .catch(err => {
        if (cancelled) return
        console.error('[OrderFormModal] getProducts falló', err)
        setFormError(err instanceof Error ? err.message : 'No se pudo cargar el catálogo.')
      })
    window.hw.getPieceWeights()
      .then(result => {
        if (cancelled || !result.ok) return
        setPieceWeights(Object.fromEntries(result.data.map(row => [row.productId, row.kgPerUnit])))
      })
      .catch(err => {
        console.error('[OrderFormModal] getPieceWeights falló', err)
      })
    return () => { cancelled = true }
  }, [open])

  useEffect(() => {
    if (!open || storesProp != null) return
    let cancelled = false
    window.hw.getStores()
      .then(result => {
        if (cancelled) return
        if (!result.ok) {
          setFormError(result.error)
          return
        }
        setFetchedStores(result.data)
      })
      .catch(err => {
        if (cancelled) return
        console.error('[OrderFormModal] getStores falló', err)
        setFormError(err instanceof Error ? err.message : 'No se pudieron cargar los locales.')
      })
    return () => { cancelled = true }
  }, [open, storesProp])

  useEffect(() => {
    const query = budgetSearch.trim()
    if (!query) {
      setBudgetSuggestions([])
      return
    }
    const results = searchProductsByQuery(catalog, query, {
      nameOf: product => product.name,
      pluOf: product => product.pluNumber ?? 0,
    })
    setBudgetSuggestions(results.slice(0, 8))
    setBudgetHighlight(0)
    setBudgetSuggestionsHidden(false)
  }, [budgetSearch, catalog])

  useEffect(() => {
    if (form.budgetCart.length > prevCartLen.current) {
      requestAnimationFrame(() => lastQtyRef.current?.focus())
    }
    prevCartLen.current = form.budgetCart.length
  }, [form.budgetCart.length])

  useEffect(() => {
    if (!open) return
    const current = mode === 'edit' ? editForm : getOrderCreateDraft()
    const available = pickupSlotAvailability(hoursSourceFor(current.storeId), current.pickupDate)
    const slotClosed = (current.timeSlot === 'afternoon' && !available.afternoon)
      || (current.timeSlot === 'morning' && !available.morning)
    if (!slotClosed) return
    if (mode === 'edit') {
      setEditForm(prev => (prev.timeSlot === '' ? prev : { ...prev, timeSlot: '' }))
    } else {
      updateOrderCreateDraft(prev => (prev.timeSlot === '' ? prev : { ...prev, timeSlot: '' }))
    }
  }, [open, mode, editForm, draft, hoursSourceFor])

  function requestClose(): void {
    if (saving) return
    setShowDepositConfirm(false)
    onClose()
  }

  function clearDraft(): void {
    clearOrderCreateDraft(defaultStoreId)
    setFormError(null)
    setBudgetSearch('')
    setBudgetSuggestions([])
    setShowDepositConfirm(false)
    setDepositOpen(false)
    setNoteOpen(false)
    setOpenMethods([])
    setAttempted(false)
    prevCartLen.current = 0
  }

  const source = hoursSourceFor(form.storeId)
  const liveBudget = resolvedBudgetLines(form.budgetCart)
  const liveEstimate = estimatedBudgetTotal(liveBudget)
  const livePickupHoursError = pickupHoursLiveErrorOnDate(form.timeSlot, form.pickupTime, source, form.pickupDate)
  const slotAvailability = pickupSlotAvailability(source, form.pickupDate)
  const pickupSlotOptions = (['morning', 'afternoon', 'specific'] as OrderTimeSlot[]).filter(slot => {
    if (slot === 'morning') return slotAvailability.morning
    if (slot === 'afternoon') return slotAvailability.afternoon
    return true
  })
  const totalDeposit = depositTotal(form.depositPayments)
  const contentBaseline = showStoreFilter ? defaultStoreId : form.storeId
  const hasDraftContent = mode === 'create' && orderCreateDraftHasContent(form, contentBaseline)

  function setDepositForMethod(method: DepositMethod, rawValue: string): void {
    const amount = parseNumericInput(rawValue) ?? 0
    patchForm(prev => {
      const existing = prev.depositPayments.filter(payment => payment.method !== method)
      if (amount > 0) return { ...prev, depositPayments: [...existing, { method, amount }] }
      return { ...prev, depositPayments: existing }
    })
  }

  function getDepositRaw(method: DepositMethod): string {
    const payment = form.depositPayments.find(item => item.method === method)
    return payment ? formatNumericInputValue(String(payment.amount)) : ''
  }

  const selectedMethods = DEPOSIT_METHODS.filter(method =>
    openMethods.includes(method) || form.depositPayments.some(payment => payment.method === method))
  const showDeposit = depositOpen || form.depositPayments.length > 0
  const showNote = noteOpen || form.notes !== ''

  function toggleMethod(method: DepositMethod): void {
    if (selectedMethods.includes(method)) {
      setOpenMethods(prev => prev.filter(item => item !== method))
      setDepositForMethod(method, '')
      return
    }
    setOpenMethods(prev => [...prev, method])
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>(`[data-deposit="${method}"]`)?.focus()
    })
  }

  /** Lo primero que falta, en el orden en que se ve en la ventana. */
  function missingField(): { field: MissingField; message: string } | null {
    const pickupDate = form.pickupDate.trim()
    if (showStoreFilter && mode === 'create' && !form.storeId) {
      return { field: 'store', message: 'Seleccioná un local para el pedido.' }
    }
    if (!form.customerName.trim()) return { field: 'name', message: 'El nombre del cliente es obligatorio.' }
    if (!pickupDate) return { field: 'date', message: 'La fecha de retiro es obligatoria.' }
    if (pickupDate < todayLocalYmd()) return { field: 'date', message: 'La fecha de retiro no puede ser anterior a hoy.' }
    if (form.timeSlot === 'specific' && !form.pickupTime) {
      return { field: 'time', message: 'Ingresá el horario específico de retiro.' }
    }
    if (livePickupHoursError) return { field: 'time', message: livePickupHoursError }
    if (selectedMethods.some(method => !getDepositRaw(method))) {
      return { field: 'deposit', message: 'Poné el monto de la seña o desmarcá el medio.' }
    }
    if (liveBudget.length === 0) return { field: 'products', message: 'Agregá al menos un producto con cantidad.' }
    return null
  }

  const missing = attempted ? missingField() : null

  function focusMissing(field: MissingField): void {
    if (field === 'store') storeRef.current?.focus()
    else if (field === 'name') customerNameRef.current?.focus()
    else if (field === 'date') dateRef.current?.focus()
    else if (field === 'time') timeRef.current?.focus()
    else if (field === 'deposit') {
      const empty = selectedMethods.find(method => !getDepositRaw(method))
      document.querySelector<HTMLInputElement>(`[data-deposit="${empty}"]`)?.focus()
    } else {
      const fields = [...document.querySelectorAll<HTMLInputElement>('[data-order-qty]')]
      const empty = fields.find(input => !input.value)
      if (empty) empty.focus()
      else budgetSearchRef.current?.focus()
    }
  }

  async function handleSave(): Promise<void> {
    setFormError(null)
    const total = depositTotal(form.depositPayments)

    const pending = missingField()
    if (pending) {
      setAttempted(true)
      focusMissing(pending.field)
      return
    }
    const slotClosed = pickupSlotRegistrationError(form.timeSlot, hoursSourceFor(form.storeId), form.pickupDate)
    if (slotClosed) { setFormError(slotClosed); return }
    if (total > 0 && form.depositPayments.length === 0) {
      setFormError('Seleccioná el medio de pago de la seña.'); return
    }

    const decisions = pieceDecisionsFor(form.budgetCart, pieceWeights)
    if (decisions.changes.length > 0 && pieceChoiceRef.current == null) {
      setPieceChanges(decisions.changes)
      setShowPiecePrompt(true)
      return
    }

    if (total > 0) {
      setShowDepositConfirm(true)
      return
    }

    await doSave()
  }

  async function doSave(): Promise<void> {
    setShowDepositConfirm(false)
    const choice = pieceChoiceRef.current
    pieceChoiceRef.current = null
    const decisions = pieceDecisionsFor(form.budgetCart, pieceWeights)
    const toStore = choice === 'remember'
      ? [...decisions.first, ...decisions.changes]
      : decisions.first
    if (toStore.length > 0) {
      const saved = await window.hw.setPieceWeights({
        items: toStore.map(item => ({ productId: item.productId, kgPerUnit: item.kgPerUnit })),
      })
      if (!saved.ok) {
        if (alive.current) setFormError(saved.error)
        return
      }
      setPieceWeights(prev => {
        const next = { ...prev }
        for (const item of toStore) next[item.productId] = item.kgPerUnit
        return next
      })
    }
    const customerName = form.customerName.trim()
    const pickupDate = form.pickupDate.trim()
    const total = depositTotal(form.depositPayments)
    const budgetItems = resolvedBudgetLines(form.budgetCart)
    const items = summarizeBudgetItems(budgetItems)

    setSaving(true)
    try {
      if (mode === 'edit') {
        if (!editingOrder) {
          setFormError('No se encontró el pedido a editar.')
          return
        }
        const payload: UpdateOrderPayload = {
          id: editingOrder.id,
          customerName,
          phone: form.phone.replace(/\s/g, '') || undefined,
          items,
          pickupDate,
          timeSlot: (form.timeSlot || null) as OrderTimeSlot | null,
          pickupTime: form.timeSlot === 'specific' ? form.pickupTime || null : null,
          priority: form.priority,
          notes: form.notes.trim() || null,
          depositAmount: total,
          depositPayments: form.depositPayments.length > 0 ? form.depositPayments : null,
          budgetItems,
        }
        const result = await window.hw.updateOrder(payload)
        if (!result.ok) {
          if (alive.current) setFormError(result.error)
          return
        }
        showAppToast('Pedido modificado')
        onSaved(result.data, 'edit')
      } else {
        const payload: CreateOrderPayload = {
          customerName,
          phone: form.phone.replace(/\s/g, '') || undefined,
          items,
          pickupDate,
          timeSlot: (form.timeSlot || undefined) as OrderTimeSlot | undefined,
          pickupTime: form.timeSlot === 'specific' ? form.pickupTime || undefined : undefined,
          priority: form.priority,
          notes: form.notes.trim() || undefined,
          depositAmount: total > 0 ? total : undefined,
          depositPayments: total > 0 ? form.depositPayments : undefined,
          storeId: showStoreFilter && form.storeId ? form.storeId : undefined,
          budgetItems,
        }
        const result = await window.hw.createOrder(payload)
        if (!result.ok) {
          if (alive.current) setFormError(result.error)
          return
        }
        resetOrderCreateDraft()
        showAppToast('Pedido creado')
        onSaved(result.data, 'create')
      }
      onClose()
    } catch (err) {
      console.error('[OrderFormModal] guardar pedido falló', err)
      if (alive.current) {
        setFormError(err instanceof Error ? err.message : 'No se pudo guardar el pedido.')
      }
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  function addBudgetProduct(product: ProductRow): void {
    patchForm(prev => ({
      ...prev,
      budgetCart: [...prev.budgetCart, {
        productId: product.id,
        name: product.name,
        unit: product.unit,
        pluNumber: product.pluNumber ?? null,
        estimatedQty: 1,
        unitPrice: product.price ?? 0,
        qtyRaw: '',
        requestedUnitsRaw: '',
        pieceLinked: product.unit === 'kg' && pieceWeights[product.id] != null,
      }],
    }))
    setBudgetSearch('')
    setBudgetSuggestions([])
    setBudgetHighlight(0)
  }

  const visibleBudgetSuggestions = budgetSuggestionsHidden ? [] : budgetSuggestions

  function moveBudgetHighlight(step: number): void {
    if (visibleBudgetSuggestions.length === 0) return
    setBudgetHighlight(current => (current + step + visibleBudgetSuggestions.length) % visibleBudgetSuggestions.length)
  }

  const scrollMarkedBudgetRow = useCallback((node: HTMLLIElement | null) => {
    node?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  // Captura: la flecha marca una fila antes de que el campo mueva el cursor.
  function handleBudgetSearchKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const listOpen = visibleBudgetSuggestions.length > 0
    if (!listOpen) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      moveBudgetHighlight(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      const pick = visibleBudgetSuggestions[budgetHighlight] ?? visibleBudgetSuggestions[0]
      if (pick) addBudgetProduct(pick)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setBudgetSuggestionsHidden(true)
    }
  }

  function removeBudgetLine(idx: number): void {
    patchForm(prev => ({
      ...prev,
      budgetCart: prev.budgetCart.filter((_, i) => i !== idx),
    }))
    requestAnimationFrame(() => {
      const fields = document.querySelectorAll<HTMLElement>('[data-order-qty]')
      const next = fields[Math.min(idx, fields.length - 1)]
      if (next) next.focus()
      else budgetSearchRef.current?.focus()
    })
  }

  function focusOrderQty(index: number): void {
    const fields = document.querySelectorAll<HTMLElement>('[data-order-qty]')
    fields[index]?.focus()
  }

  function handleBudgetLineKeyDown(idx: number, event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Delete' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      removeBudgetLine(idx)
      return
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      focusOrderQty(idx + (event.key === 'ArrowDown' ? 1 : -1))
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    budgetSearchRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Enter' || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return
      event.preventDefault()
      event.stopPropagation()
      const list = budgetSuggestionsHidden ? [] : budgetSuggestions
      if (list.length > 0) {
        const pick = list[budgetHighlight] ?? list[0]
        if (pick) addBudgetProduct(pick)
        return
      }
      budgetSearchRef.current?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, budgetSuggestions, budgetSuggestionsHidden, budgetHighlight, addBudgetProduct])

  const fieldClass = (invalid: boolean) =>
    `w-full bg-input border rounded-lg px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-none ${
      invalid ? 'border-danger' : 'border-line-strong focus:border-line-accent'
    }`

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        title={title}
        frame="workspace"
        className="!max-w-6xl"
        closeOnOverlay={!saving && !showDepositConfirm && !showPiecePrompt}
        closeOnEscape={!saving && !showDepositConfirm && !showPiecePrompt}
        header={(
          <>
            <h2 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight text-ink">
              {title}
            </h2>
            <ModalCloseButton onClick={requestClose} disabled={saving} />
          </>
        )}
        footer={(
          <>
            {hasDraftContent && (
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={clearDraft}
                disabled={saving}
              >
                Borrar borrador
              </Button>
            )}
            {formError ? <p role="alert" className="min-w-0 flex-1 text-sm text-danger-ink">{formError}</p> : null}
            <Button variant="secondary" onClick={requestClose} disabled={saving}>
              Cancelar
            </Button>
            <Button loading={saving} onClick={() => { void handleSave() }}>
              {saving ? 'Guardando…' : mode === 'edit' ? 'Guardar cambios' : 'Crear pedido'}
            </Button>
          </>
        )}
      >
        <div className="-mx-5 -my-4 flex h-[calc(100%+2rem)] min-h-0">
          <div className={LEFT_COLUMN}>
            {showStoreFilter && mode === 'create' && stores.length > 0 && (
              <div className="space-y-1">
                <select
                  ref={storeRef}
                  aria-label="Local"
                  value={form.storeId}
                  onChange={event => {
                    const storeId = event.target.value
                    patchForm(prev => {
                      const store = stores.find(item => item.id === storeId)
                      const available = pickupSlotAvailability(
                        store ? storeHoursSourceFromRecord(store) : null,
                        prev.pickupDate,
                      )
                      const timeSlot = (prev.timeSlot === 'afternoon' && !available.afternoon)
                        || (prev.timeSlot === 'morning' && !available.morning)
                        ? ''
                        : prev.timeSlot
                      return { ...prev, storeId, timeSlot }
                    })
                  }}
                  className={fieldClass(missing?.field === 'store')}
                >
                  <option value="">— Seleccioná un local —</option>
                  {stores.map(store => (
                    <option key={store.id} value={store.id}>{store.name}</option>
                  ))}
                </select>
                <FieldError show={missing?.field === 'store'}>{missing?.message}</FieldError>
              </div>
            )}

            <Section icon="client" title="Cliente">
              <div className="grid gap-1.5 [@media(max-height:639px)]:grid-cols-[4fr_5fr]">
                <div className="min-w-0 space-y-1.5">
                  <input
                    ref={customerNameRef}
                    type="text"
                    aria-label="Nombre del cliente"
                    aria-invalid={missing?.field === 'name' || undefined}
                    value={form.customerName}
                    onChange={event => patchForm(prev => ({ ...prev, customerName: event.target.value }))}
                    placeholder="Nombre"
                    maxLength={100}
                    className={fieldClass(missing?.field === 'name')}
                  />
                  <FieldError show={missing?.field === 'name'}>{missing?.message}</FieldError>
                </div>
                <input
                  type="tel"
                  inputMode="tel"
                  aria-label="Teléfono"
                  value={form.phone}
                  onChange={event => patchForm(prev => ({ ...prev, phone: formatPhoneInput(event.target.value) }))}
                  placeholder="Teléfono (opcional)"
                  maxLength={30}
                  className={fieldClass(false)}
                />
              </div>
            </Section>

            <Section icon="pickup" title="Retiro" aside={pickupDayLabel(form.pickupDate)}>
              <input
                ref={dateRef}
                type="date"
                aria-label="Fecha de retiro"
                value={form.pickupDate}
                min={todayLocalYmd()}
                onChange={event => {
                  const pickupDate = event.target.value
                  patchForm(prev => {
                    const available = pickupSlotAvailability(hoursSourceFor(prev.storeId), pickupDate)
                    const timeSlot = (prev.timeSlot === 'afternoon' && !available.afternoon)
                      || (prev.timeSlot === 'morning' && !available.morning)
                      ? ''
                      : prev.timeSlot
                    return { ...prev, pickupDate, timeSlot }
                  })
                }}
                className={fieldClass(missing?.field === 'date')}
              />
              <FieldError show={missing?.field === 'date'}>{missing?.message}</FieldError>
              <div className="flex flex-wrap gap-2">
                {pickupSlotOptions.map(slot => (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={form.timeSlot === slot}
                    onClick={() => patchForm(prev => ({ ...prev, timeSlot: prev.timeSlot === slot ? '' : slot }))}
                    className={`flex-auto whitespace-nowrap rounded-lg border px-2 py-2 text-sm font-medium transition-colors ${
                      form.timeSlot === slot
                        ? 'bg-accent border-line-accent text-accent-fg'
                        : 'bg-panel border-line-strong text-ink hover:bg-hover'
                    }`}
                  >
                    {TIME_SLOT_LABELS[slot]}
                  </button>
                ))}
              </div>
              <CollapseReveal open={form.timeSlot === 'specific'}>
                <div className="space-y-1.5">
                  <input
                    ref={timeRef}
                    type="time"
                    aria-label="Hora de retiro"
                    value={form.pickupTime}
                    onChange={event => {
                      setFormError(null)
                      patchForm(prev => ({ ...prev, pickupTime: event.target.value }))
                    }}
                    className={fieldClass(Boolean(livePickupHoursError) || missing?.field === 'time')}
                  />
                  <p className="text-xs text-warning leading-snug">Solo si tiene que retirar a esa hora sí o sí.</p>
                  <FieldError show={Boolean(livePickupHoursError) || missing?.field === 'time'}>
                    {livePickupHoursError || missing?.message}
                  </FieldError>
                </div>
              </CollapseReveal>
            </Section>

            {showDeposit && (
              <Section
                icon="deposit"
                title="Seña"
                aside={totalDeposit > 0 ? <span className="font-semibold text-pay-cash">{formatARS(totalDeposit)}</span> : null}
              >
                <div className="flex flex-wrap gap-1.5">
                  {DEPOSIT_METHODS.map(method => {
                    const on = selectedMethods.includes(method)
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleMethod(method)}
                        className={`rounded-full border px-2.5 py-1.5 text-sm font-medium ${
                          on ? METHOD_TONE[method] : 'border-line-strong bg-panel text-ink hover:bg-hover'
                        }`}
                      >
                        {DEPOSIT_METHOD_LABELS[method]}
                      </button>
                    )
                  })}
                </div>
                {selectedMethods.length > 0 && (
                  <div className={`grid gap-2 ${selectedMethods.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {selectedMethods.map(method => (
                      <label key={method} className="block min-w-0">
                        <span className="block truncate text-sm text-muted">{DEPOSIT_METHOD_LABELS[method]}</span>
                        <NumericInput
                          data-deposit={method}
                          aria-label={`Seña en ${DEPOSIT_METHOD_LABELS[method]}`}
                          value={getDepositRaw(method)}
                          onChange={value => setDepositForMethod(method, value)}
                          placeholder="$ 0"
                          className={fieldClass(missing?.field === 'deposit' && !getDepositRaw(method))}
                        />
                      </label>
                    ))}
                  </div>
                )}
                <FieldError show={missing?.field === 'deposit'}>{missing?.message}</FieldError>
              </Section>
            )}

            {showNote && (
              <Section icon="note" title="Nota">
                <textarea
                  ref={noteRef}
                  aria-label="Nota"
                  value={form.notes}
                  onChange={event => patchForm(prev => ({ ...prev, notes: event.target.value }))}
                  placeholder="Observaciones del pedido…"
                  rows={2}
                  maxLength={300}
                  className={`resize-none ${fieldClass(false)}`}
                />
              </Section>
            )}

            {(!showDeposit || !showNote) && (
              <div className="flex gap-2">
                {!showDeposit && (
                  <button type="button" onClick={() => setDepositOpen(true)} className={ADD_BUTTON}>
                    + Seña
                  </button>
                )}
                {!showNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setNoteOpen(true)
                      requestAnimationFrame(() => noteRef.current?.focus())
                    }}
                    className={ADD_BUTTON}
                  >
                    + Nota
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-5 py-4">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {mode === 'edit' && form.budgetCart.length === 0 && form.items ? (
                <p className="text-sm text-muted break-words" title={form.items}>
                  Texto anterior: {form.items}
                </p>
              ) : null}
              <ul>
                {form.budgetCart.map((line, idx) => {
                  const isLast = idx === form.budgetCart.length - 1
                  const missingWeight = kgLineMissingWeight(line)
                  const lineEstimate = estimatedBudgetTotal(resolvedBudgetLines([line]))
                  return (
                    <li key={`${line.productId}-${idx}`} className="border-b border-line py-2">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-base text-ink truncate" title={line.name}>{line.name}</p>
                          <p className="text-xs text-muted truncate" title={line.productId && pieceWeights[line.productId] != null ? `Referencia ${formatKgQty(pieceWeights[line.productId]!)} c/u` : undefined}>
                            {line.unitPrice > 0
                              ? `${formatARS(line.unitPrice)} / ${line.unit === 'kg' ? 'kg' : 'u'}`
                              : 'Precio al cobrar'}
                            {line.unit === 'kg' && line.productId && pieceWeights[line.productId] != null
                              ? ` · Referencia ${formatKgQty(pieceWeights[line.productId]!)} c/u`
                              : ''}
                          </p>
                        </div>
                        <div className="shrink-0 w-20">
                          {line.unit === 'kg' ? (
                            <DecimalInput
                              ref={isLast ? lastQtyRef : undefined}
                              data-order-qty=""
                              value={line.qtyRaw}
                              onKeyDown={event => handleBudgetLineKeyDown(idx, event)}
                              onChange={value => patchForm(prev => ({
                                ...prev,
                                budgetCart: prev.budgetCart.map((item, i) => i === idx ? { ...item, qtyRaw: value, pieceLinked: false } : item),
                              }))}
                              placeholder="kg"
                              maxDecimals={3}
                              weightMode
                              title="Peso estimado"
                              className={`w-full bg-input rounded-lg px-2 py-1.5 text-base text-ink text-right ${
                                missingWeight
                                  ? 'border border-orange-600/80'
                                  : 'border border-line-strong'
                              }`}
                            />
                          ) : (
                            <NumericInput
                              ref={isLast ? lastQtyRef : undefined}
                              data-order-qty=""
                              value={line.qtyRaw}
                              onKeyDown={event => handleBudgetLineKeyDown(idx, event)}
                              onChange={value => patchForm(prev => ({
                                ...prev,
                                budgetCart: prev.budgetCart.map((item, i) => i === idx ? { ...item, qtyRaw: value } : item),
                              }))}
                              placeholder="0"
                              title="Cantidad"
                              className="w-full bg-input border border-line-strong rounded-lg px-2 py-1.5 text-base text-ink text-right"
                            />
                          )}
                        </div>
                        <span className="text-sm text-muted shrink-0 w-5">{line.unit === 'kg' ? 'kg' : 'u'}</span>
                        <div className="flex w-20 shrink-0 items-center gap-1.5">
                          {line.unit === 'kg' && (
                            <>
                              <NumericInput
                                value={line.requestedUnitsRaw}
                                onKeyDown={event => handleBudgetLineKeyDown(idx, event)}
                                onChange={value => patchForm(prev => ({
                                  ...prev,
                                  budgetCart: prev.budgetCart.map((item, i) => {
                                    if (i !== idx) return item
                                    const units = parseNumericInput(value)
                                    const piece = item.productId ? pieceWeights[item.productId] : undefined
                                    const next = { ...item, requestedUnitsRaw: value }
                                    if (piece != null && units != null && units > 0 && (item.pieceLinked || !item.qtyRaw.trim())) {
                                      const kg = estimateKgFromPiece(units, piece)
                                      if (kg != null) {
                                        next.qtyRaw = kgFieldValue(kg)
                                        next.pieceLinked = true
                                      }
                                    }
                                    return next
                                  }),
                                }))}
                                placeholder="unid."
                                title="Unidades pedidas (opcional). Vacío = pidió kilos."
                                className="min-w-0 w-full bg-input border border-line-strong rounded-lg px-2 py-1.5 text-base text-ink text-right"
                              />
                              <span className="text-sm text-muted shrink-0" title="Unidades pedidas">u</span>
                            </>
                          )}
                        </div>
                        <span className="w-24 shrink-0 text-right text-base font-medium tabular-nums text-ink">
                          {lineEstimate > 0 ? formatARS(lineEstimate) : '—'}
                        </span>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => removeBudgetLine(idx)}
                          className="shrink-0 w-6 text-xl leading-none text-muted hover:text-danger"
                          title="Quitar"
                        >
                          ×
                        </button>
                      </div>
                      {missingWeight && (
                        <p className="text-xs text-warning pt-1">
                          Sin kilos no hay precio estimado. Preguntá cuánto pueden pesar y cargalo en kg.
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>

            {/* Va después de la lista para que Tab desde el último peso vuelva a buscar; se ve arriba. */}
            <div className="order-first">
              <Section icon="products" title="Productos">
                <input
                  ref={budgetSearchRef}
                  type="text"
                  value={budgetSearch}
                  onChange={event => setBudgetSearch(event.target.value)}
                  onKeyDownCapture={handleBudgetSearchKeyDown}
                  onBlur={() => setBudgetSuggestionsHidden(true)}
                  placeholder="Buscar producto…"
                  className={fieldClass(missing?.field === 'products')}
                />
                <FieldError show={missing?.field === 'products'}>{missing?.message}</FieldError>
                <SuggestPopover anchorRef={budgetSearchRef} open={visibleBudgetSuggestions.length > 0}>
                  <ul className="w-full">
                    {visibleBudgetSuggestions.map((product, index) => {
                      const marked = index === budgetHighlight
                      return (
                        <li
                          key={product.id}
                          ref={marked ? scrollMarkedBudgetRow : undefined}
                          data-budget-marked={marked ? 'true' : undefined}
                          className={`w-full ${marked ? 'bg-accent-soft' : ''}`}
                        >
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={event => event.preventDefault()}
                            onMouseEnter={() => setBudgetHighlight(index)}
                            onClick={() => addBudgetProduct(product)}
                            className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink ${
                              marked ? 'bg-accent-soft' : 'hover:bg-hover'
                            }`}
                          >
                            <span className="min-w-0 flex-1 truncate" title={product.name}>{product.name}</span>
                            <span className="shrink-0 text-muted">{formatARS(product.price ?? 0)}/{product.unit === 'kg' ? 'kg' : 'u'}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </SuggestPopover>
              </Section>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl bg-accent-soft px-4 py-3">
              <span className="text-base text-ink">Total estimado</span>
              <span className="text-2xl font-bold tabular-nums text-ink">{formatARS(liveEstimate)}</span>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={open && showPiecePrompt}
        onClose={() => { pieceChoiceRef.current = null; setShowPiecePrompt(false) }}
        title="Peso por unidad"
        size="sm"
        footer={(
          <>
            <Button variant="secondary" onClick={() => { pieceChoiceRef.current = 'keep'; setShowPiecePrompt(false); void handleSave() }}>
              Usar ahora, no cambiar
            </Button>
            <Button onClick={() => { pieceChoiceRef.current = 'remember'; setShowPiecePrompt(false); void handleSave() }}>
              Recordar los nuevos
            </Button>
          </>
        )}
      >
        <p className="text-sm text-muted">Este peso por unidad es distinto al de la última vez. ¿Lo recordamos para el próximo pedido?</p>
        <ul className="mt-3 space-y-2">
          {pieceChanges.map(change => (
            <li key={change.productId} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate" title={change.name}>{change.name}</span>
              <span className="shrink-0 tabular-nums text-muted">{formatKgQty(change.previous)} → {formatKgQty(change.kgPerUnit)}</span>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal
        open={open && showDepositConfirm}
        onClose={() => setShowDepositConfirm(false)}
        title={mode === 'edit' ? 'Confirmar cambios en el pedido' : 'Confirmar pedido con seña'}
        size="sm"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setShowDepositConfirm(false)} disabled={saving}>
              Volver
            </Button>
            <Button loading={saving} onClick={() => { void doSave() }}>
              {saving ? 'Guardando…' : 'Confirmar'}
            </Button>
          </>
        )}
      >
        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="shrink-0 text-muted">Cliente</span>
            <span className="min-w-0 truncate text-ink font-medium" title={form.customerName.trim()}>
              {form.customerName.trim()}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Retiro</span>
            <span className="text-ink">{formatYmd(form.pickupDate)}</span>
          </div>
          <div className="border-t border-line pt-2 space-y-1">
            <p className="text-xs text-muted font-semibold uppercase tracking-wider">Seña</p>
            {form.depositPayments.map(payment => (
              <div key={payment.method} className="flex justify-between">
                <span className="text-muted">{DEPOSIT_METHOD_LABELS[payment.method]}</span>
                <span className="text-pay-debit font-semibold">{formatARS(payment.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-line pt-1">
              <span className="text-ink font-semibold">Total seña</span>
              <span className="text-pay-debit font-bold">{formatARS(totalDeposit)}</span>
            </div>
          </div>
        </div>
      </Modal>
    </>
  )
}

function Section({ icon, title, aside, children }: {
  icon: keyof typeof ICONS
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={ICONS[icon]} />
          </svg>
        </span>
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        {aside != null && <div className="ml-auto min-w-0 truncate text-sm text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

function FieldError({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return null
  return <p role="alert" className="text-sm text-danger-ink">{children}</p>
}

/** «Hoy», «Mañana» o el día de la semana, con la fecha. */
function pickupDayLabel(ymd: string): string {
  const [year, month, day] = ymd.split('-').map(Number)
  if (!year || !month || !day) return ''
  const date = new Date(year, month - 1, day)
  const [todayYear, todayMonth, todayDay] = todayLocalYmd().split('-').map(Number)
  const days = Math.round((date.getTime() - new Date(todayYear!, todayMonth! - 1, todayDay).getTime()) / 86_400_000)
  const name = days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : date.toLocaleDateString('es-AR', { weekday: 'long' })
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${day}/${month}`
}
