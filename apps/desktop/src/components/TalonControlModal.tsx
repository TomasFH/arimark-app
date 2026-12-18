/**
 * Control de talones (parte 3 de `docs/CONTROL_DE_TALONES.md`).
 *
 * Se escanea el código del total de cada talón de un turno cerrado y la app
 * lo busca entre las ventas: verde (coincide), amarillo (parecido: la cajera
 * dice «Es esta» o «No es») o rojo (no hay venta). Cada cambio se guarda en
 * el momento: cerrar la ventana es pausar.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  buildTalonSummary,
  doubleScanCheck,
  isShiftCorrectable,
  matchTalones,
  readScaleCode,
  shiftTalonViews,
  talonEntryFromCode,
  TALON_EXPLAIN_LABELS,
  type SaleTicketView,
  type TalonControlSummary,
  type TalonEntry,
  type TalonExplainReason,
} from '@carniceria/shared'
import { Button, Modal } from './ui'
import NumericInput from './NumericInput'
import { ShiftCorrectionModal } from './ShiftCorrectionsPanel'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, formatKg, toLocalDate, toLocalTime } from '../lib/datetime'
import { useBarcodeScanner } from '../lib/useBarcodeScanner'
import { scrollParentOf, talonScrollTop } from '../lib/talonScroll'
import type { HistorySaleRow, HistoryShiftDetail, TalonShiftOption } from '../types/hw-api'
import { PAYMENT_LABELS, type SaleMethod } from '../lib/paymentMethod'

const SHIFT_TYPE_LABEL = { morning: 'Mañana', evening: 'Tarde' } as const

export const FORGOTTEN_SALE_REASON = 'Talón sin venta (control de talones)'

type Phase = 'loading' | 'start' | 'scan' | 'final'
type FlashTone = 'green' | 'yellow' | 'red' | 'info'

const FLASH_CLASS: Record<FlashTone, string> = {
  green: 'border-[color:color-mix(in_srgb,var(--success)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--success)_10%,transparent)] text-pay-cash',
  yellow: 'border-[color:color-mix(in_srgb,var(--warning)_40%,transparent)] bg-warning-soft text-warning',
  red: 'border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--danger)_10%,transparent)] text-danger',
  info: 'border-line bg-raised text-ink',
}

type SaleState = 'green' | 'yellow' | 'partial' | 'none'

/** Cuentas y problemas de lo revisado hasta ahora, como los guarda «Terminar». */
function progressOf(list: readonly TalonEntry[], views: readonly SaleTicketView[]) {
  const built = buildTalonSummary(list, matchTalones(views, list), { userId: '', name: '' }, '')
  return {
    counts: {
      talonCount: built.talonCount,
      green: built.green,
      doubtful: built.doubtful,
      noSale: built.noSale,
      salesWithoutTalon: built.salesWithoutTalon,
      ...(built.explained ? { explained: built.explained } : {}),
    },
    problems: built.problems,
  }
}

/** Fondo de cada venta según lo que ya tiene. Lo resuelto queda pintado mientras se sigue escaneando. */
const ROW_CLASS: Record<SaleState | 'cancelled', string> = {
  green: 'border-[color:color-mix(in_srgb,var(--success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--success)_10%,transparent)]',
  yellow: 'border-[color:color-mix(in_srgb,var(--warning)_50%,transparent)] bg-warning-soft',
  partial: 'border-[color:color-mix(in_srgb,var(--success)_40%,transparent)] bg-panel',
  none: 'border-line bg-panel',
  cancelled: 'border-line bg-raised opacity-60',
}

/** El último talón escaneado: además del fondo, un borde marcado y una sombra que lo separa de los vecinos ya pintados. */
const FOCUS_RING: Record<'green' | 'yellow', string> = {
  green: 'border-success ring-2 ring-success shadow-[0_2px_12px_rgba(31,122,56,0.22)]',
  yellow: 'border-warning ring-2 ring-warning shadow-[0_2px_12px_rgba(138,83,0,0.22)]',
}

const TICKET_PILL: Record<'green' | 'yellow' | 'none', string> = {
  green: 'bg-[color:color-mix(in_srgb,var(--success)_15%,transparent)] text-pay-cash',
  yellow: 'bg-warning-soft text-warning',
  none: 'bg-raised text-muted border border-line',
}

const PAYMENT_CHIP: Record<string, string> = {
  cash: 'bg-pay-cash-soft text-pay-cash',
  debit: 'bg-pay-debit-soft text-pay-debit',
  wallet: 'bg-pay-wallet-soft text-pay-wallet',
  credit: 'bg-pay-credit-soft text-pay-credit',
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `t-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function talonWord(count: number): string {
  return count === 1 ? '1 talón' : `${count} talones`
}

function shiftOptionLabel(option: TalonShiftOption): string {
  const base = `${toLocalDate(option.startedAt)} · ${SHIFT_TYPE_LABEL[option.shiftType]}${option.cashierName ? ` · ${option.cashierName}` : ''}`
  if (option.controlStatus === 'done') return `${base} (controlado)`
  if (option.controlStatus === 'draft') return `${base} (empezado: ${talonWord(option.talonCount)})`
  return base
}

/** Lo que se ve al lado del talón amarillo para decidir. */
function viewSummary(view: SaleTicketView): string {
  const products = view.lineCount === 1 ? '1 producto' : `${view.lineCount} productos`
  const ticket = view.ticketNo != null ? `ticket ${formatARS(view.amount)}` : `productos ${formatARS(view.amount)}`
  return `Venta de las ${toLocalTime(view.createdAt)} · ${ticket}${view.lineCount > 0 ? ` · ${products}` : ''}${view.manual ? ' · cargada a mano' : ''}`
}

/** Lo que trae el talón: monto, marca y, en la Systel, los artículos. */
function talonLabel(entry: TalonEntry): string {
  if (entry.code == null) return `${formatARS(entry.amount)} · escrito a mano`
  const brand = entry.brand === 'systel' ? 'Systel' : 'Kretz'
  const articles = entry.articles != null ? ` · ${entry.articles === 1 ? '1 artículo' : `${entry.articles} artículos`}` : ''
  return `${formatARS(entry.amount)} · ${brand}${articles}`
}

/** «Esta venta vino en 2 tickets: $40.500 y $10.000. Este talón sería el de $10.000.» */
function severalTicketsText(views: readonly SaleTicketView[], candidate: SaleTicketView): string {
  const amounts = views.map(view => formatARS(view.amount))
  const list = amounts.length > 1 ? `${amounts.slice(0, -1).join(', ')} y ${amounts[amounts.length - 1]}` : amounts[0]
  return `Esta venta vino en ${views.length} tickets: ${list}. Este talón sería el de ${formatARS(candidate.amount)}.`
}

/** Enter no responde por estos botones: se contesta tocando o con S / N. */
function blockEnter(event: ReactKeyboardEvent) {
  if (event.key === 'Enter') event.preventDefault()
}

export default function TalonControlModal({
  shiftId: fixedShiftId,
  initialDetail,
  onClose,
  onChanged,
}: {
  /** Desde el Historial: ese turno. Sin valor (la caja): el último turno cerrado del local, con opción de elegir otro. */
  shiftId?: string
  /** El detalle que el Historial ya tiene abierto: no se vuelve a leer. */
  initialDetail?: HistoryShiftDetail
  onClose: () => void
  /** Se terminó el control o se cargó una venta olvidada: refrescar lo de atrás. */
  onChanged?: () => void
}) {
  const [options, setOptions] = useState<TalonShiftOption[] | null>(null)
  const [shiftId, setShiftId] = useState<string | null>(fixedShiftId ?? null)
  const [detail, setDetail] = useState<HistoryShiftDetail | null>(null)
  const [entries, setEntries] = useState<TalonEntry[]>([])
  const [summary, setSummary] = useState<TalonControlSummary | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [flash, setFlash] = useState<{ tone: FlashTone; text: string } | null>(null)
  const [question, setQuestion] = useState<{ entry: TalonEntry; salesWithAmount: number } | null>(null)
  const skippedDuringQuestionRef = useRef(0)
  const [manualRaw, setManualRaw] = useState('')
  const [manualMissing, setManualMissing] = useState(false)
  const manualRef = useRef<HTMLInputElement>(null)
  const [forgottenAmount, setForgottenAmount] = useState<number | null>(null)
  /** Talón sin venta que se está explicando (ventana chica del motivo). */
  const [explaining, setExplaining] = useState<TalonEntry | null>(null)
  const [explainReason, setExplainReason] = useState<TalonExplainReason | null>(null)
  const [explainNote, setExplainNote] = useState('')
  const [explainMissing, setExplainMissing] = useState(false)
  const [finishing, setFinishing] = useState(false)
  /** Hubo talones o respuestas nuevas desde que se abrió o se terminó. */
  const changedRef = useRef(false)
  /** El talón resaltado: el último escaneado, o el dudoso que se eligió revisar. */
  const [focusId, setFocusId] = useState<string | null>(null)
  /** Cambia en cada escaneo: vuelve a centrar aunque el talón caiga en la misma venta. */
  const [scrollTick, setScrollTick] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const saleRefs = useRef(new Map<string, HTMLLIElement>())
  const redRefs = useRef(new Map<string, HTMLLIElement>())
  const stickyRef = useRef<HTMLDivElement>(null)

  // Desde la caja: los últimos turnos cerrados del local.
  useEffect(() => {
    if (fixedShiftId) return
    let alive = true
    void window.hw.listTalonControlShifts().then(result => {
      if (!alive) return
      if (!result.ok) {
        setLoadError(result.error ?? 'No se pudieron leer los turnos.')
        setPhase('start')
        return
      }
      const list = result.data ?? []
      setOptions(list)
      if (list.length === 0) {
        setLoadError('Todavía no hay turnos cerrados en este local.')
        setPhase('start')
        return
      }
      setShiftId(current => current ?? list[0]!.shiftId)
    })
    return () => { alive = false }
  }, [fixedShiftId])

  // Desde la caja, los turnos son de esta PC: se leen de acá, sin gastar lecturas de la nube.
  const loadShift = useCallback(async (id: string, reuse?: HistoryShiftDetail) => {
    const [detailResult, stateResult] = await Promise.all([
      reuse && reuse.shift.id === id
        ? Promise.resolve({ ok: true as const, data: reuse })
        : window.hw.getHistoryShiftDetail({ shiftId: id, localOnly: !fixedShiftId }),
      window.hw.getTalonControl({ shiftId: id }),
    ])
    if (!detailResult.ok) {
      return { error: detailResult.error ?? 'No se pudo abrir el turno.' } as const
    }
    const state = stateResult.ok ? stateResult.data ?? null : null
    return { detail: detailResult.data, state } as const
  }, [fixedShiftId])

  useEffect(() => {
    if (!shiftId) return
    let alive = true
    changedRef.current = false
    setPhase('loading')
    setLoadError('')
    setError('')
    setFlash(null)
    setFocusId(null)
    setExpanded(new Set())
    void loadShift(shiftId, initialDetail).then(result => {
      if (!alive) return
      if ('error' in result) {
        setLoadError(result.error ?? 'No se pudo abrir el turno.')
        setDetail(null)
        setEntries([])
        setSummary(null)
        setPhase('start')
        return
      }
      setDetail(result.detail)
      const state = result.state
      // Borrador de antes, sin resumen: se completa para que el Historial lo muestre.
      if (state && state.status !== 'done' && state.entries.length > 0 && !state.summary) {
        void window.hw.saveTalonControl({
          shiftId,
          entries: state.entries,
          ...progressOf(state.entries, shiftTalonViews(result.detail.sales)),
        })
      }
      setEntries(state?.entries ?? [])
      setSummary(state?.summary ?? null)
      // Un control empezado sigue donde quedó, sin paso intermedio.
      setPhase(state?.status === 'done' && state.summary ? 'final' : 'scan')
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shiftId, loadShift])

  const views = useMemo(() => (detail ? shiftTalonViews(detail.sales) : []), [detail])
  const viewByKey = useMemo(() => new Map(views.map(view => [view.key, view])), [views])
  const ticketsBySale = useMemo(() => {
    const bySale = new Map<string, SaleTicketView[]>()
    for (const view of views) bySale.set(view.saleId, [...(bySale.get(view.saleId) ?? []), view])
    return bySale
  }, [views])
  const matching = useMemo(() => matchTalones(views, entries), [views, entries])
  const counts = useMemo(() => {
    let green = 0
    let yellow = 0
    let red = 0
    let explained = 0
    for (const entry of entries) {
      const state = matching.results[entry.id]?.state ?? 'red'
      if (state === 'green') green += 1
      else if (state === 'yellow') yellow += 1
      else if (state === 'explained') explained += 1
      else red += 1
    }
    return { green, yellow, red, explained, withoutTalon: matching.withoutTalon.length }
  }, [entries, matching])
  /** Estado de cada ticket que ya tiene talón. */
  const viewStates = useMemo(() => {
    const map = new Map<string, 'green' | 'yellow'>()
    for (const entry of entries) {
      const result = matching.results[entry.id]
      if (!result || result.state === 'red' || result.state === 'explained') continue
      // Un ticket partido en dos talones: si alguno es dudoso, el ticket se ve dudoso.
      if (result.state === 'yellow' || !map.has(result.viewKey)) map.set(result.viewKey, result.state)
    }
    return map
  }, [entries, matching])
  /** Tickets a los que les falta talón (enteros, o lo que sobró de uno partido). */
  const leftoverKeys = useMemo(() => new Set(matching.withoutTalon.map(item => item.view.key)), [matching])
  const saleStateOf = useCallback((saleViews: readonly SaleTicketView[]): SaleState => {
    if (saleViews.length === 0) return 'none'
    const states = saleViews.map(view => viewStates.get(view.key))
    if (states.includes('yellow')) return 'yellow'
    const anyMatched = states.some(state => state === 'green')
    if (!anyMatched) return 'none'
    return saleViews.some(view => leftoverKeys.has(view.key)) ? 'partial' : 'green'
  }, [viewStates, leftoverKeys])
  /** Como el Historial pero al revés: la última venta arriba. */
  const orderedSales = useMemo<HistorySaleRow[]>(
    () => (detail ? [...detail.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : []),
    [detail],
  )
  const salesProgress = useMemo(() => {
    let total = 0
    let done = 0
    for (const [, saleViews] of ticketsBySale) {
      total += 1
      if (saleViews.every(view => viewStates.has(view.key) && !leftoverKeys.has(view.key))) done += 1
    }
    return { total, done }
  }, [ticketsBySale, viewStates, leftoverKeys])
  const focusedEntry = focusId ? entries.find(entry => entry.id === focusId) ?? null : null
  const focusedResult = focusedEntry ? matching.results[focusedEntry.id] ?? { state: 'red' as const } : null
  const focusTarget: { saleId: string | null; state: 'green' | 'yellow' | 'red' } | null = focusedResult && focusedResult.state !== 'explained'
    ? focusedResult.state === 'red'
      ? { saleId: null, state: 'red' }
      : { saleId: viewByKey.get(focusedResult.viewKey)?.saleId ?? null, state: focusedResult.state }
    : null
  const focusedYellow = focusedEntry && focusedResult?.state === 'yellow'
    ? { entry: focusedEntry, result: focusedResult }
    : null

  // Lo resaltado se centra en la pantalla.
  useEffect(() => {
    if (!focusTarget) return
    const node = focusTarget.state === 'red' ? redRefs.current.get(focusId ?? '') : saleRefs.current.get(focusTarget.saleId ?? '')
    if (!node) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth'
    const container = scrollParentOf(node)
    if (!container) {
      node.scrollIntoView?.({ block: 'nearest', behavior })
      return
    }
    // El encabezado fijo tapa el comienzo de la lista: la fila se ubica debajo de él.
    const sticky = stickyRef.current
    const headerHeight = sticky ? sticky.offsetHeight + (parseFloat(window.getComputedStyle(sticky).top) || 0) : 0
    const boxTop = container.getBoundingClientRect().top + container.clientTop
    const rect = node.getBoundingClientRect()
    const top = talonScrollTop({
      rowTop: rect.top - boxTop + container.scrollTop,
      rowHeight: rect.height,
      viewportHeight: container.clientHeight,
      headerHeight,
    })
    container.scrollTo({ top, behavior })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, focusTarget?.saleId, focusTarget?.state, scrollTick])

  function focusEntry(id: string | null) {
    setFocusId(id)
    setScrollTick(tick => tick + 1)
  }

  function toggleExpanded(saleId: string) {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(saleId)) next.delete(saleId)
      else next.add(saleId)
      return next
    })
  }

  /** «Revisar este dudoso»: resalta el talón dudoso de esa venta. */
  function reviewSale(saleId: string) {
    const entry = entries.find(item => {
      const result = matching.results[item.id]
      return result?.state === 'yellow' && viewByKey.get(result.viewKey)?.saleId === saleId
    })
    if (entry) focusEntry(entry.id)
  }

  const shift = detail?.shift ?? null
  const correctable = shift ? isShiftCorrectable(shift) : false

  function persist(next: TalonEntry[]) {
    setEntries(next)
    if (!shiftId) return
    changedRef.current = true
    void window.hw.saveTalonControl({ shiftId, entries: next, ...progressOf(next, views) }).then(result => {
      if (!result.ok) {
        setError(result.error ?? 'No se pudo guardar el control. Volvé a intentar.')
        return
      }
      setError('')
      // El nombre de quien explicó lo pone el proceso principal.
      const names = result.data?.explainedBy ?? {}
      if (Object.keys(names).length === 0) return
      setEntries(current => current.map(item => (
        item.explained && !item.explained.byName && names[item.id]
          ? { ...item, explained: { ...item.explained, byName: names[item.id] } }
          : item
      )))
    })
  }

  function openExplain(entry: TalonEntry) {
    setExplaining(entry)
    setExplainReason(null)
    setExplainNote('')
    setExplainMissing(false)
  }

  /** Guarda la explicación de un talón sin venta, o la quita (vuelve a «sin venta»). */
  function applyExplanation(entryId: string, explained: TalonEntry['explained']) {
    const next = entries.map(item => (item.id === entryId ? { ...item, explained } : item))
    if (phase === 'final') {
      setEntries(next)
      void finish(next)
    } else {
      persist(next)
    }
  }

  function saveExplanation() {
    if (!explaining) return
    if (!explainReason) {
      setExplainMissing(true)
      return
    }
    const note = explainNote.trim()
    applyExplanation(explaining.id, { reason: explainReason, note: note || null, at: new Date().toISOString() })
    setFlash({ tone: 'info', text: `El talón de ${formatARS(explaining.amount)} quedó explicado: ${TALON_EXPLAIN_LABELS[explainReason]}.` })
    setExplaining(null)
  }

  function removeExplanation(entry: TalonEntry) {
    applyExplanation(entry.id, null)
    setFlash({ tone: 'info', text: `El talón de ${formatARS(entry.amount)} volvió a «Talones sin venta».` })
  }

  /** Pausar o cerrar: lo revisado sube al turno como «en curso». */
  function handleClose() {
    if (shiftId && changedRef.current && phase !== 'final' && entries.length > 0) {
      void window.hw.saveTalonControl({ shiftId, entries, ...progressOf(entries, views), pause: true })
        .then(result => { if (result.ok) onChanged?.() })
    }
    onClose()
  }

  function flashFor(entry: TalonEntry, next: TalonEntry[]) {
    const result = matchTalones(views, next).results[entry.id]
    const amount = formatARS(entry.amount)
    if (result?.state === 'green') {
      const view = viewByKey.get(result.viewKey)
      setFlash({ tone: 'green', text: `Verde: ${amount} coincide con la venta de las ${view ? toLocalTime(view.createdAt) : '—'}.` })
    } else if (result?.state === 'yellow') {
      setFlash({ tone: 'yellow', text: `Dudoso: ${amount} se parece a una venta. Mirala y respondé «Es esta» (S) o «No es» (N).` })
    } else {
      setFlash({ tone: 'red', text: `Sin venta: no hay ninguna venta de ${amount}. Quedó arriba, en «Talones sin venta».` })
    }
  }

  function addEntry(entry: TalonEntry) {
    const repeated = doubleScanCheck(views, entries, entry)
    if (repeated) {
      skippedDuringQuestionRef.current = 0
      setQuestion({ entry, salesWithAmount: repeated.salesWithAmount })
      return
    }
    const next = [...entries, entry]
    persist(next)
    flashFor(entry, next)
    focusEntry(entry.id)
  }

  function answerQuestion(keep: boolean) {
    if (!question) return
    const skipped = skippedDuringQuestionRef.current
    skippedDuringQuestionRef.current = 0
    const { entry } = question
    setQuestion(null)
    if (keep) {
      const next = [...entries, entry]
      persist(next)
      flashFor(entry, next)
      focusEntry(entry.id)
    } else {
      setFlash({ tone: 'info', text: `Se sacó el talón repetido de ${formatARS(entry.amount)}.` })
    }
    if (skipped > 0) {
      setFlash({
        tone: 'red',
        text: skipped === 1
          ? 'Mientras estaba la pregunta escaneaste 1 talón y no se contó. Volvé a escanearlo.'
          : `Mientras estaba la pregunta escaneaste ${skipped} talones y no se contaron. Volvé a escanearlos.`,
      })
    }
  }

  const handleScan = useCallback((digits: string) => {
    if (question) {
      skippedDuringQuestionRef.current += 1
      return
    }
    if (phase !== 'scan') return
    const read = readScaleCode(digits)
    if (read.kind === 'product') {
      setFlash({ tone: 'info', text: 'Esto es un producto, no un talón. ¿Llegó una clienta? Pausá el control para cobrar.' })
      return
    }
    if (read.kind !== 'total') {
      setFlash({ tone: 'info', text: 'No se entiende ese código. Si el talón está roto o borroso, escribí el monto a mano.' })
      return
    }
    addEntry(talonEntryFromCode(read.total, newId(), new Date().toISOString()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question, phase, detail, entries, views])

  useBarcodeScanner({
    onScan: handleScan,
    disabled: !detail || phase === 'loading' || phase === 'final' || forgottenAmount != null || finishing || explaining != null,
  })

  function addManual() {
    const amount = parseNumericInput(manualRaw)
    if (!amount || amount <= 0) {
      setManualMissing(true)
      manualRef.current?.focus()
      return
    }
    setManualMissing(false)
    setManualRaw('')
    addEntry({ id: newId(), scannedAt: new Date().toISOString(), code: null, brand: null, amount, articles: null })
  }

  function undoLast() {
    const last = entries[entries.length - 1]
    if (!last) return
    const next = entries.slice(0, -1)
    persist(next)
    focusEntry(next[next.length - 1]?.id ?? null)
    setFlash({ tone: 'info', text: `Se sacó el último talón (${formatARS(last.amount)}).` })
  }

  function resolveYellow(isIt: boolean) {
    if (!focusedYellow) return
    const { entry, result } = focusedYellow
    if (result.state !== 'yellow') return
    const next = entries.map(item => {
      if (item.id !== entry.id) return item
      return isIt
        ? { ...item, confirmedKey: result.viewKey, confirmedNote: result.note }
        : { ...item, rejectedKeys: [...(item.rejectedKeys ?? []), result.viewKey] }
    })
    persist(next)
    if (isIt) setFlash({ tone: 'green', text: `Listo: el talón de ${formatARS(entry.amount)} queda con esa venta.` })
    else flashFor(entry, next)
    setScrollTick(tick => tick + 1)
  }

  // S / N contestan el amarillo. Enter no hace nada.
  useEffect(() => {
    if (phase !== 'scan' || !focusedYellow || question || forgottenAmount != null || explaining) return
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
      const key = event.key.toLowerCase()
      if (key === 's') { event.preventDefault(); resolveYellow(true) }
      else if (key === 'n') { event.preventDefault(); resolveYellow(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function finish(withEntries = entries, withViews = views) {
    if (!shiftId) return
    setFinishing(true)
    setError('')
    const saved = await window.hw.finishTalonControl({ shiftId, entries: withEntries, ...progressOf(withEntries, withViews) })
    setFinishing(false)
    if (!saved.ok) {
      setError(saved.error ?? 'No se pudo terminar el control. Volvé a intentar.')
      return
    }
    changedRef.current = false
    setSummary(saved.data)
    setPhase('final')
    onChanged?.()
  }

  async function afterForgottenSale() {
    setForgottenAmount(null)
    if (!shiftId) return
    const result = await loadShift(shiftId)
    if ('error' in result) return
    setFocusId(null)
    setDetail(result.detail)
    onChanged?.()
    // El talón ahora tiene su venta: el resumen se rehace.
    await finish(entries, shiftTalonViews(result.detail.sales))
  }

  const title = shift
    ? `Control de talones · ${toLocalDate(shift.startedAt)} ${SHIFT_TYPE_LABEL[shift.shiftType]}`
    : 'Control de talones'

  const redEntries = entries.filter(entry => (matching.results[entry.id]?.state ?? 'red') === 'red')
  const yellowEntries = entries.filter(entry => matching.results[entry.id]?.state === 'yellow')
  const explainedEntries = entries.filter(entry => entry.explained)

  return (
    <>
      <Modal
        open
        onClose={handleClose}
        title={title}
        size="xl"
        frame="workspace"
        closeOnOverlay={false}
        closeOnEscape={!question && forgottenAmount == null && !explaining}
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {phase === 'scan' && (
              <>
                <Button variant="ghost" onClick={undoLast} disabled={entries.length === 0}>Deshacer el último</Button>
                <Button variant="secondary" onClick={handleClose}>Pausar</Button>
                <Button onClick={() => void finish()} disabled={finishing}>{finishing ? 'Guardando…' : 'Terminar'}</Button>
              </>
            )}
            {phase === 'final' && (
              <>
                <Button variant="secondary" onClick={() => setPhase('scan')}>Seguir controlando</Button>
                <Button onClick={onClose}>Cerrar</Button>
              </>
            )}
            {(phase === 'start' || phase === 'loading') && (
              <Button variant="secondary" onClick={onClose}>Cerrar</Button>
            )}
          </div>
        }
      >
        <div className="space-y-4" data-testid="talon-control">
          {!fixedShiftId && options && options.length > 0 && phase !== 'scan' && (
            <div>
              <label htmlFor="talon-shift" className="mb-1 block text-xs text-muted">Turno que controlás</label>
              <select
                id="talon-shift"
                value={shiftId ?? ''}
                onChange={event => setShiftId(event.target.value)}
                className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink"
              >
                {options.map(option => (
                  <option key={option.shiftId} value={option.shiftId}>{shiftOptionLabel(option)}</option>
                ))}
              </select>
            </div>
          )}

          {phase === 'loading' && <p className="py-6 text-center text-sm text-muted">Cargando las ventas del turno…</p>}
          {loadError && <p className="text-sm text-danger">{loadError}</p>}
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}

          {phase === 'scan' && detail && (
            <>
              <div ref={stickyRef} className="sticky -top-4 z-10 -mx-5 -mt-4 space-y-2 border-b border-line bg-panel px-5 pb-3 pt-4">
                {!fixedShiftId && options && options.length > 1 && (
                  <label className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-xs text-muted">Turno</span>
                    <select
                      value={shiftId ?? ''}
                      onChange={event => setShiftId(event.target.value)}
                      className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-input px-2 text-sm text-ink"
                    >
                      {options.map(option => (
                        <option key={option.shiftId} value={option.shiftId}>{shiftOptionLabel(option)}</option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                  <p className="min-w-0 flex-1 text-sm text-muted">
                    Escaneá el total de cada talón: la venta se marca sola. Si llega una clienta, «Pausar».
                  </p>
                  <div className="flex shrink-0 items-center gap-2">
                    <NumericInput
                      id="talon-manual"
                      ref={manualRef}
                      value={manualRaw}
                      onChange={value => { setManualRaw(value); if (manualMissing) setManualMissing(false) }}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addManual() } }}
                      aria-invalid={manualMissing}
                      aria-label="Escribí el monto del talón si el código no se lee"
                      placeholder="Monto a mano"
                      className={`h-8 w-36 rounded-lg border bg-input px-2.5 text-sm tabular-nums text-ink placeholder:text-subtle focus:outline-none ${manualMissing ? 'border-danger ring-2 ring-[color:color-mix(in_srgb,var(--danger)_30%,transparent)]' : 'border-line focus:border-line-accent'}`}
                    />
                    <Button size="sm" variant="secondary" onClick={addManual}>Agregar</Button>
                  </div>
                </div>
                {manualMissing && <p className="text-right text-[11px] text-danger">Escribí el monto del talón.</p>}

                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs" data-testid="talon-counts">
                  <Tally dot="bg-success" value={counts.green} label={counts.green === 1 ? 'verde' : 'verdes'} />
                  <Tally dot="bg-warning" value={counts.yellow} label={counts.yellow === 1 ? 'dudoso' : 'dudosos'} />
                  <Tally dot="bg-danger" value={counts.red} label="sin venta" />
                  <span className="ml-auto tabular-nums text-muted">
                    {salesProgress.done} de {salesProgress.total} ventas con talón
                  </span>
                </div>

                <p
                  className={`min-h-[2.25rem] rounded-lg border px-3 py-2 text-sm font-medium ${flash ? FLASH_CLASS[flash.tone] : 'border-transparent text-subtle'}`}
                  role="status"
                  data-testid={flash ? 'talon-flash' : undefined}
                >
                  {flash ? flash.text : entries.length > 0 ? `Seguí escaneando: ${talonWord(entries.length)} ${entries.length === 1 ? 'revisado' : 'revisados'}.` : 'Esperando el primer talón…'}
                </p>
              </div>

              {redEntries.length > 0 && (
                <section className="space-y-1.5" aria-label="Talones sin venta">
                  <h3 className="text-xs font-semibold text-danger">Talones sin venta ({redEntries.length})</h3>
                  <ul className="space-y-1">
                    {[...redEntries].reverse().map(entry => {
                      const focused = entry.id === focusId
                      return (
                        <li
                          key={entry.id}
                          ref={node => { if (node) redRefs.current.set(entry.id, node); else redRefs.current.delete(entry.id) }}
                          className={`flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-shadow duration-200 ${
                            focused
                              ? 'border-danger bg-[color:color-mix(in_srgb,var(--danger)_15%,transparent)] shadow-[0_2px_10px_rgba(192,54,44,0.18)] ring-2 ring-danger'
                              : 'border-[color:color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--danger)_10%,transparent)]'
                          }`}
                        >
                          <span className="w-24 shrink-0 font-mono font-semibold tabular-nums text-ink">{formatARS(entry.amount)}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-ink/80">
                            Ninguna venta de ese monto · escaneado a las {toLocalTime(entry.scannedAt)}{entry.code == null ? ' · escrito a mano' : ''}
                          </span>
                          {focused && <LastTag tone="danger" />}
                          <Button size="sm" variant="ghost" onKeyDown={blockEnter} onClick={() => openExplain(entry)}>Explicar</Button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              {explainedEntries.length > 0 && (
                <ExplainedList entries={explainedEntries} onRemove={removeExplanation} />
              )}

              <section className="space-y-1.5" aria-label="Ventas del turno">
                <h3 className="text-xs font-semibold text-muted">
                  Ventas del turno ({orderedSales.length}){shift?.cashierName ? ` · ${shift.cashierName}` : ''} · la última arriba
                </h3>
                {orderedSales.length === 0 && <p className="py-6 text-center text-sm text-muted">Este turno no tiene ventas.</p>}
                <ul className="space-y-1">
                  {orderedSales.map(sale => {
                    const saleViews = ticketsBySale.get(sale.id) ?? []
                    const state = saleStateOf(saleViews)
                    const cancelled = sale.status !== 'confirmed'
                    const focusedHere = focusTarget?.saleId === sale.id
                    const focusTone = focusedHere && focusTarget!.state !== 'red' ? focusTarget!.state : null
                    const open = expanded.has(sale.id)
                    const showQuestion = focusedHere && focusTarget!.state === 'yellow' && focusedYellow != null
                    return (
                      <li
                        key={sale.id}
                        ref={node => { if (node) saleRefs.current.set(sale.id, node); else saleRefs.current.delete(sale.id) }}
                        data-sale-state={state}
                        className={`rounded-lg border transition-shadow duration-200 ${ROW_CLASS[cancelled ? 'cancelled' : state]} ${focusTone ? FOCUS_RING[focusTone] : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleExpanded(sale.id)}
                          onKeyDown={blockEnter}
                          aria-expanded={open}
                          className="flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-xs tabular-nums text-muted">{toLocalTime(sale.createdAt)}</span>
                          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            <PaymentChips sale={sale} />
                            {sale.manualEntry && <span className="text-[11px] text-muted">cargada a mano</span>}
                            {cancelled && <span className="text-[11px] font-medium text-muted">Anulada</span>}
                            {!cancelled && saleViews.length > 1 && saleViews.map(view => (
                              <span
                                key={view.key}
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${TICKET_PILL[viewStates.get(view.key) ?? 'none']}`}
                                title={view.ticketNo != null ? `Ticket ${view.ticketNo}` : 'Sin total escaneado'}
                              >
                                {formatARS(view.amount)}
                              </span>
                            ))}
                          </span>
                          {focusTone && <LastTag tone={focusTone === 'green' ? 'success' : 'warning'} />}
                          {!cancelled && <StateMark state={state} />}
                          <span className="shrink-0 text-right">
                            {(sale.discountAmount ?? 0) > 0 && (
                              <span className="mr-1.5 text-[11px] tabular-nums text-muted line-through">{formatARS(sale.total + (sale.discountAmount ?? 0))}</span>
                            )}
                            <span className={`font-mono text-sm font-semibold tabular-nums ${cancelled ? 'text-muted line-through' : 'text-ink'}`}>{formatARS(sale.total)}</span>
                          </span>
                          <svg className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                            <path d="M5.5 8l4.5 4.5L14.5 8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>

                        {showQuestion && focusedYellow && (() => {
                          const view = viewByKey.get(focusedYellow.result.viewKey)
                          return (
                            <div className="mx-3 mb-3 space-y-2 rounded-lg border border-[color:color-mix(in_srgb,var(--warning)_40%,transparent)] bg-panel px-3 py-2.5" data-testid="talon-yellow">
                              <p className="text-sm font-semibold text-ink">
                                ¿El talón de {formatARS(focusedYellow.entry.amount)} es de esta venta?
                              </p>
                              <p className="text-xs text-muted">Talón: {talonLabel(focusedYellow.entry)}</p>
                              {view && <p className="text-xs text-ink">{viewSummary(view)}</p>}
                              {view && (ticketsBySale.get(view.saleId)?.length ?? 0) > 1 && (
                                <p className="text-xs text-muted">{severalTicketsText(ticketsBySale.get(view.saleId)!, view)}</p>
                              )}
                              <p className="text-xs font-medium text-warning">{focusedYellow.result.note}</p>
                              <div className="flex flex-wrap gap-2 pt-0.5">
                                <Button size="sm" onKeyDown={blockEnter} onClick={() => resolveYellow(true)}>Es esta (S)</Button>
                                <Button size="sm" variant="secondary" onKeyDown={blockEnter} onClick={() => resolveYellow(false)}>No es (N)</Button>
                              </div>
                            </div>
                          )
                        })()}

                        {!showQuestion && state === 'yellow' && !cancelled && (
                          <div className="px-3 pb-2">
                            <button
                              type="button"
                              onClick={() => reviewSale(sale.id)}
                              onKeyDown={blockEnter}
                              className="rounded-md px-1.5 py-0.5 text-xs font-medium text-warning underline decoration-[color:color-mix(in_srgb,var(--warning)_40%,transparent)] underline-offset-2 hover:bg-warning-soft"
                            >
                              Revisar este dudoso
                            </button>
                          </div>
                        )}

                        {open && (
                          <ul className="space-y-0.5 border-t border-line/70 px-3 py-2 text-xs">
                            {sale.items.length === 0 && <li className="text-muted">Sin productos: se cargó solo el importe.</li>}
                            {sale.items.map((item, index) => (
                              <li key={index} className="flex min-w-0 items-baseline gap-3">
                                <span className="min-w-0 flex-1 truncate text-ink" title={item.productName}>
                                  {item.productName}
                                  {item.scaleSource === 'bag_button' && <span className="ml-1 text-muted">(bolsa del botón)</span>}
                                </span>
                                {item.ticketNo != null && <span className="shrink-0 text-muted">Ticket {item.ticketNo}</span>}
                                <span className="w-20 shrink-0 text-right tabular-nums text-muted">
                                  {item.unit === 'kg' ? formatKg(item.quantity) : `x ${item.quantity}`}
                                </span>
                                <span className="w-20 shrink-0 text-right tabular-nums text-ink">{formatARS(item.subtotal)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            </>
          )}

          {phase === 'final' && detail && (
            <div className="space-y-4">
              {summary && (
                <p className="text-sm text-muted">
                  Terminado por {summary.doneByName} el {toLocalDate(summary.doneAt)} a las {toLocalTime(summary.doneAt)}.
                </p>
              )}
              <dl className="grid grid-cols-4 gap-2 text-center">
                <Counter label="Verdes" value={counts.green} tone="text-pay-cash" />
                <Counter label="Dudosos" value={counts.yellow} tone="text-warning" />
                <Counter label="Sin venta" value={counts.red} tone="text-danger" />
                <Counter label="Ventas sin talón" value={counts.withoutTalon} tone="text-ink" />
              </dl>

              {redEntries.length === 0 && yellowEntries.length === 0 && counts.withoutTalon === 0 && (
                <p className="rounded-lg border border-[color:color-mix(in_srgb,var(--success)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--success)_10%,transparent)] px-3 py-2 text-sm font-medium text-pay-cash">
                  Todo coincide: cada talón tiene su venta.
                </p>
              )}

              {redEntries.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-danger">Talones sin venta</h3>
                  <p className="text-xs text-muted">
                    Hay un talón y no hay una venta. Puede ser una venta que no se cobró en la app.
                    {correctable ? ' Si es así, cargala como venta olvidada.' : ' Este turno ya no se puede corregir.'}
                  </p>
                  <ul className="divide-y divide-line rounded-lg border border-[color:color-mix(in_srgb,var(--danger)_30%,transparent)]">
                    {redEntries.map(entry => (
                      <li key={entry.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                        <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(entry.amount)}</span>
                        <span className="min-w-0 flex-1 text-xs text-muted">Escaneado a las {toLocalTime(entry.scannedAt)}</span>
                        <Button size="sm" variant="ghost" onClick={() => openExplain(entry)}>Explicar</Button>
                        {correctable && (
                          <Button size="sm" variant="secondary" onClick={() => setForgottenAmount(entry.amount)}>
                            Cargar como venta olvidada
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {explainedEntries.length > 0 && (
                <ExplainedList entries={explainedEntries} onRemove={removeExplanation} />
              )}

              {yellowEntries.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-warning">Dudosos sin resolver</h3>
                  <ul className="divide-y divide-line rounded-lg border border-[color:color-mix(in_srgb,var(--warning)_40%,transparent)]">
                    {yellowEntries.map(entry => {
                      const result = matching.results[entry.id]
                      return (
                        <li key={entry.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                          <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(entry.amount)}</span>
                          <span className="min-w-0 flex-1 text-xs text-muted">{result?.state === 'yellow' ? result.note : ''}</span>
                        </li>
                      )
                    })}
                  </ul>
                  <Button size="sm" variant="secondary" onClick={() => setPhase('scan')}>Revisarlos</Button>
                </section>
              )}

              {matching.withoutTalon.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink">Ventas sin talón</h3>
                  <p className="text-xs text-muted">La venta está en la app y no apareció su talón. Las cargadas a mano son donde se ve un error de dedo.</p>
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {matching.withoutTalon.map(item => (
                      <li key={item.view.key} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                        <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(item.amount)}</span>
                        <span className="min-w-0 flex-1 text-xs text-muted">Venta de las {toLocalTime(item.view.createdAt)}</span>
                        {item.view.manual && (
                          <span className="shrink-0 rounded-full border border-[color:color-mix(in_srgb,var(--warning)_40%,transparent)] bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                            Cargada a mano
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </Modal>

      {question && (
        <Modal
          open
          onClose={() => undefined}
          title="¿Escaneaste este talón dos veces?"
          size="sm"
          closeOnOverlay={false}
          closeOnEscape={false}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button variant="secondary" onKeyDown={blockEnter} onClick={() => answerQuestion(false)}>Sí, sacarlo</Button>
              <Button variant="secondary" onKeyDown={blockEnter} onClick={() => answerQuestion(true)}>No, es otro talón</Button>
            </div>
          }
        >
          <p className="text-sm text-ink" data-testid="talon-double-question">
            {question.salesWithAmount === 0
              ? `Ya escaneaste un talón de ${formatARS(question.entry.amount)} y no hay ninguna venta de ese monto.`
              : question.salesWithAmount === 1
                ? `Ya está la venta de ${formatARS(question.entry.amount)}.`
                : `Ya están las ${question.salesWithAmount} ventas de ${formatARS(question.entry.amount)}.`}
            {' '}¿Escaneaste este talón dos veces?
          </p>
        </Modal>
      )}

      {explaining && (
        <Modal
          open
          onClose={() => setExplaining(null)}
          title={`Explicar el talón de ${formatARS(explaining.amount)}`}
          size="sm"
          closeOnOverlay={false}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setExplaining(null)}>Cancelar</Button>
              <Button onClick={saveExplanation}>Guardar</Button>
            </div>
          }
        >
          <div className="space-y-3">
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-xs text-muted">¿Por qué no tiene venta?</legend>
              <div
                className={`flex flex-wrap gap-2 rounded-lg ${explainMissing ? 'p-1 ring-2 ring-danger' : ''}`}
                role="radiogroup"
                aria-label="Motivo"
                aria-invalid={explainMissing}
              >
                {(Object.keys(TALON_EXPLAIN_LABELS) as TalonExplainReason[]).map(reason => {
                  const selected = explainReason === reason
                  return (
                    <button
                      key={reason}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => { setExplainReason(reason); setExplainMissing(false) }}
                      className={`rounded-full border px-3 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        selected ? 'border-accent bg-accent text-ink' : 'border-line bg-raised text-ink hover:bg-hover'
                      }`}
                    >
                      {TALON_EXPLAIN_LABELS[reason]}
                    </button>
                  )
                })}
              </div>
              {explainMissing && <p className="text-xs text-danger" role="alert">Elegí un motivo.</p>}
            </fieldset>
            <label className="block space-y-1">
              <span className="text-xs text-muted">Nota (opcional)</span>
              <input
                type="text"
                value={explainNote}
                maxLength={200}
                onChange={event => setExplainNote(event.target.value)}
                placeholder="Por ejemplo: lo anuló el carnicero"
                className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-line-accent"
              />
            </label>
          </div>
        </Modal>
      )}

      {forgottenAmount != null && shiftId && (
        <ShiftCorrectionModal
          action="add_sale"
          shiftId={shiftId}
          initialAmount={forgottenAmount}
          initialReason={FORGOTTEN_SALE_REASON}
          onClose={() => setForgottenAmount(null)}
          onDone={() => void afterForgottenSale()}
        />
      )}
    </>
  )
}

/** Talones sin venta que se explicaron: quedan a la vista, con el motivo y quién. */
function ExplainedList({ entries, onRemove }: { entries: readonly TalonEntry[]; onRemove: (entry: TalonEntry) => void }) {
  return (
    <section className="space-y-1.5" aria-label="Talones explicados">
      <h3 className="text-xs font-semibold text-muted">Explicados ({entries.length})</h3>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {entries.map(entry => {
          const explained = entry.explained!
          const detailText = [
            TALON_EXPLAIN_LABELS[explained.reason],
            explained.note,
            explained.byName ? `${explained.byName}, ${toLocalTime(explained.at)}` : toLocalTime(explained.at),
          ].filter(Boolean).join(' · ')
          return (
            <li key={entry.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
              <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(entry.amount)}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted" title={detailText}>{detailText}</span>
              <Button size="sm" variant="ghost" onKeyDown={blockEnter} onClick={() => onRemove(entry)}>Quitar explicación</Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Tally({ dot, value, label }: { dot: string; value: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-ink">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      <span className="font-semibold tabular-nums">{value}</span>
      <span className="text-muted">{label}</span>
    </span>
  )
}

/** Marca del último talón escaneado: se distingue de lo ya resuelto arriba y abajo. */
function LastTag({ tone }: { tone: 'success' | 'warning' | 'danger' }) {
  const cls = tone === 'success' ? 'bg-success text-white' : tone === 'warning' ? 'bg-warning text-panel' : 'bg-danger text-white'
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${cls}`}>Último talón</span>
  )
}

function StateMark({ state }: { state: SaleState }) {
  if (state === 'none') return null
  if (state === 'partial') return <span className="shrink-0 text-[11px] font-medium text-pay-cash">Falta un talón</span>
  if (state === 'yellow') return <span className="shrink-0 text-[11px] font-medium text-warning">Dudoso</span>
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-pay-cash">
      <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path d="M4.5 10.5l3.5 3.5 7.5-8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Con talón
    </span>
  )
}

function PaymentChips({ sale }: { sale: HistorySaleRow }) {
  const methods = [...new Set((sale.payments ?? []).filter(pay => pay.amount > 0).map(pay => pay.method))]
  const list = methods.length > 0 ? methods : [...new Set(sale.paymentMethods)]
  return (
    <>
      {list.map(method => (
        <span key={method} className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${PAYMENT_CHIP[method] ?? 'border border-line bg-raised text-muted'}`}>
          {PAYMENT_LABELS[method as SaleMethod] ?? method}
        </span>
      ))}
      {sale.isDebt && <span className="rounded-full border border-line bg-raised px-1.5 py-0.5 text-[10px] font-medium text-muted">Fiado</span>}
    </>
  )
}

function Counter({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-lg border border-line bg-raised px-2 py-2">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}
