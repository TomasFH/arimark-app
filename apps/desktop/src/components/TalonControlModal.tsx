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
  type SaleTicketView,
  type TalonControlSummary,
  type TalonEntry,
  type TalonResult,
} from '@carniceria/shared'
import { Button, Modal } from './ui'
import NumericInput from './NumericInput'
import { ShiftCorrectionModal } from './ShiftCorrectionsPanel'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalDate, toLocalTime } from '../lib/datetime'
import { useBarcodeScanner } from '../lib/useBarcodeScanner'
import type { HistoryShiftDetail, TalonShiftOption } from '../types/hw-api'

const SHIFT_TYPE_LABEL = { morning: 'Mañana', evening: 'Tarde' } as const

export const FORGOTTEN_SALE_REASON = 'Talón sin venta (control de talones)'

type Phase = 'loading' | 'start' | 'scan' | 'final'
type FlashTone = 'green' | 'yellow' | 'red' | 'info'

const FLASH_CLASS: Record<FlashTone, string> = {
  green: 'border-success/40 bg-success/10 text-success',
  yellow: 'border-warning/40 bg-warning-soft text-warning',
  red: 'border-danger/40 bg-danger/10 text-danger',
  info: 'border-line bg-raised text-ink',
}

const DOT_CLASS: Record<TalonResult['state'], string> = {
  green: 'bg-success',
  yellow: 'bg-warning',
  red: 'bg-danger',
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
  onClose,
  onChanged,
}: {
  /** Desde el Historial: ese turno. Sin valor (la caja): el último turno cerrado del local, con opción de elegir otro. */
  shiftId?: string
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
  const [finishing, setFinishing] = useState(false)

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

  const loadShift = useCallback(async (id: string) => {
    const [detailResult, stateResult] = await Promise.all([
      window.hw.getHistoryShiftDetail({ shiftId: id }),
      window.hw.getTalonControl({ shiftId: id }),
    ])
    if (!detailResult.ok) {
      return { error: detailResult.error ?? 'No se pudo abrir el turno.' } as const
    }
    const state = stateResult.ok ? stateResult.data ?? null : null
    return { detail: detailResult.data, state } as const
  }, [])

  useEffect(() => {
    if (!shiftId) return
    let alive = true
    setPhase('loading')
    setLoadError('')
    setError('')
    setFlash(null)
    void loadShift(shiftId).then(result => {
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
      setEntries(state?.entries ?? [])
      setSummary(state?.summary ?? null)
      if (state?.status === 'done' && state.summary) setPhase('final')
      else if (state && state.entries.length > 0) setPhase('start')
      else setPhase('scan')
    })
    return () => { alive = false }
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
    for (const entry of entries) {
      const state = matching.results[entry.id]?.state ?? 'red'
      if (state === 'green') green += 1
      else if (state === 'yellow') yellow += 1
      else red += 1
    }
    return { green, yellow, red, withoutTalon: matching.withoutTalon.length }
  }, [entries, matching])
  const pendingYellow = useMemo(() => {
    for (const entry of entries) {
      const result = matching.results[entry.id]
      if (result?.state === 'yellow') return { entry, result }
    }
    return null
  }, [entries, matching])

  const shift = detail?.shift ?? null
  const correctable = shift ? isShiftCorrectable(shift) : false

  function persist(next: TalonEntry[]) {
    setEntries(next)
    if (!shiftId) return
    void window.hw.saveTalonControl({ shiftId, entries: next }).then(result => {
      if (!result.ok) setError(result.error ?? 'No se pudo guardar el control. Volvé a intentar.')
      else setError('')
    })
  }

  function flashFor(entry: TalonEntry, next: TalonEntry[]) {
    const result = matchTalones(views, next).results[entry.id]
    const amount = formatARS(entry.amount)
    if (result?.state === 'green') {
      const view = viewByKey.get(result.viewKey)
      setFlash({ tone: 'green', text: `Verde: ${amount} coincide con la venta de las ${view ? toLocalTime(view.createdAt) : '—'}.` })
    } else if (result?.state === 'yellow') {
      setFlash({ tone: 'yellow', text: `Amarillo: ${amount} se parece a una venta. Revisalo abajo.` })
    } else {
      setFlash({ tone: 'red', text: `Rojo: no hay ninguna venta de ${amount}.` })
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
    if (phase === 'start' && detail) setPhase('scan')
    else if (phase !== 'scan') return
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
    disabled: !detail || phase === 'loading' || phase === 'final' || forgottenAmount != null || finishing,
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
    persist(entries.slice(0, -1))
    setFlash({ tone: 'info', text: `Se sacó el último talón (${formatARS(last.amount)}).` })
  }

  function resolveYellow(isIt: boolean) {
    if (!pendingYellow) return
    const { entry, result } = pendingYellow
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
  }

  // S / N contestan el amarillo. Enter no hace nada.
  useEffect(() => {
    if (phase !== 'scan' || !pendingYellow || question || forgottenAmount != null) return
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
    const result = matchTalones(withViews, withEntries)
    const built = buildTalonSummary(withEntries, result, { userId: '', name: '' }, new Date().toISOString())
    const saved = await window.hw.finishTalonControl({
      shiftId,
      entries: withEntries,
      counts: {
        talonCount: built.talonCount,
        green: built.green,
        doubtful: built.doubtful,
        noSale: built.noSale,
        salesWithoutTalon: built.salesWithoutTalon,
      },
      problems: built.problems,
    })
    setFinishing(false)
    if (!saved.ok) {
      setError(saved.error ?? 'No se pudo terminar el control. Volvé a intentar.')
      return
    }
    setSummary(saved.data)
    setPhase('final')
    onChanged?.()
  }

  async function afterForgottenSale() {
    setForgottenAmount(null)
    if (!shiftId) return
    const result = await loadShift(shiftId)
    if ('error' in result) return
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

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={title}
        size="lg"
        frame="workspace"
        closeOnOverlay={false}
        closeOnEscape={!question && forgottenAmount == null}
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {phase === 'scan' && (
              <>
                <Button variant="ghost" onClick={undoLast} disabled={entries.length === 0}>Deshacer el último</Button>
                <Button variant="secondary" onClick={onClose}>Pausar</Button>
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
          {!fixedShiftId && options && options.length > 0 && (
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

          {phase === 'start' && detail && (
            <div className="space-y-3 rounded-xl border border-line bg-raised p-4">
              <p className="text-sm text-ink">Este turno tiene un control empezado. Lo que escaneaste quedó guardado.</p>
              <Button onClick={() => setPhase('scan')}>Seguir controlando ({talonWord(entries.length)} revisados)</Button>
            </div>
          )}

          {phase === 'scan' && detail && (
            <>
              <p className="text-sm text-muted">
                Escaneá el código del total de cada talón. La app lo busca entre las {views.length} ventas del turno
                {shift?.cashierName ? ` de ${shift.cashierName}` : ''}. Todo se guarda solo: si llega una clienta, tocá «Pausar».
              </p>

              <dl className="grid grid-cols-4 gap-2 text-center">
                <Counter label="Verdes" value={counts.green} tone="text-success" />
                <Counter label="Amarillos" value={counts.yellow} tone="text-warning" />
                <Counter label="Rojos" value={counts.red} tone="text-danger" />
                <Counter label="Ventas sin talón" value={counts.withoutTalon} tone="text-ink" />
              </dl>

              {flash && (
                <p className={`rounded-lg border px-3 py-2 text-sm font-medium ${FLASH_CLASS[flash.tone]}`} role="status" data-testid="talon-flash">
                  {flash.text}
                </p>
              )}

              {pendingYellow && pendingYellow.result.state === 'yellow' && (() => {
                const view = viewByKey.get(pendingYellow.result.viewKey)
                return (
                  <div className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft p-4" data-testid="talon-yellow">
                    <p className="text-sm font-semibold text-ink">
                      ¿Este talón de {formatARS(pendingYellow.entry.amount)} es de esta venta?
                    </p>
                    <p className="text-xs text-muted">Talón: {talonLabel(pendingYellow.entry)}</p>
                    {view && (
                      <div className="space-y-1 text-sm text-ink">
                        <p>{viewSummary(view)}</p>
                        {view.lineAmounts.length > 0 && view.lineCount > 0 && (
                          <p className="text-xs text-muted">Productos: {view.lineAmounts.map(amount => formatARS(amount)).join(' · ')}</p>
                        )}
                        {(ticketsBySale.get(view.saleId)?.length ?? 0) > 1 && (
                          <p className="text-xs text-muted">{severalTicketsText(ticketsBySale.get(view.saleId)!, view)}</p>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-ink">{pendingYellow.result.note}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button onKeyDown={blockEnter} onClick={() => resolveYellow(true)}>Es esta (S)</Button>
                      <Button variant="secondary" onKeyDown={blockEnter} onClick={() => resolveYellow(false)}>No es (N)</Button>
                    </div>
                  </div>
                )
              })()}

              <div>
                <label htmlFor="talon-manual" className="mb-1 block text-xs text-muted">¿El código no se lee? Escribí el monto del talón</label>
                <div className="flex gap-2">
                  <NumericInput
                    id="talon-manual"
                    ref={manualRef}
                    value={manualRaw}
                    onChange={value => { setManualRaw(value); if (manualMissing) setManualMissing(false) }}
                    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addManual() } }}
                    aria-invalid={manualMissing}
                    className={`w-40 rounded-lg border bg-panel px-3 py-2 text-sm text-ink tabular-nums ${manualMissing ? 'border-danger ring-2 ring-danger/30' : 'border-line'}`}
                  />
                  <Button variant="secondary" onClick={addManual}>Agregar</Button>
                </div>
                {manualMissing && <p className="mt-1 text-[11px] text-danger">Escribí el monto del talón.</p>}
              </div>

              {entries.length > 0 && (
                <div>
                  <p className="mb-1 text-xs text-muted">Talones escaneados ({entries.length})</p>
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {[...entries].reverse().map(entry => {
                      const result = matching.results[entry.id] ?? { state: 'red' as const }
                      const view = result.state !== 'red' ? viewByKey.get(result.viewKey) : null
                      return (
                        <li key={entry.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT_CLASS[result.state]}`} aria-hidden />
                          <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(entry.amount)}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-muted">
                            {result.state === 'red'
                              ? 'Sin venta'
                              : `${view ? `Venta de las ${toLocalTime(view.createdAt)}` : 'Venta'}${result.note ? ` · ${result.note}` : ''}`}
                            {entry.code == null ? ' · escrito a mano' : ''}
                          </span>
                          <span className="shrink-0 text-xs text-muted">{toLocalTime(entry.scannedAt)}</span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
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
                <Counter label="Verdes" value={counts.green} tone="text-success" />
                <Counter label="Dudosos" value={counts.yellow} tone="text-warning" />
                <Counter label="Sin venta" value={counts.red} tone="text-danger" />
                <Counter label="Ventas sin talón" value={counts.withoutTalon} tone="text-ink" />
              </dl>

              {redEntries.length === 0 && yellowEntries.length === 0 && counts.withoutTalon === 0 && (
                <p className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm font-medium text-success">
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
                  <ul className="divide-y divide-line rounded-lg border border-danger/30">
                    {redEntries.map(entry => (
                      <li key={entry.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm">
                        <span className="w-24 shrink-0 font-mono tabular-nums text-ink">{formatARS(entry.amount)}</span>
                        <span className="min-w-0 flex-1 text-xs text-muted">Escaneado a las {toLocalTime(entry.scannedAt)}</span>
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

              {yellowEntries.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-warning">Dudosos sin resolver</h3>
                  <ul className="divide-y divide-line rounded-lg border border-warning/40">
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
                          <span className="shrink-0 rounded-full border border-warning/40 bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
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

function Counter({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-lg border border-line bg-raised px-2 py-2">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}
