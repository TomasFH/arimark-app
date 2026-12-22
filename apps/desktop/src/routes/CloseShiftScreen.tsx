/**
 * Pantalla de arqueo de caja — cierre deliberado de turno.
 *
 * Flujo:
 * A la izquierda, lo que pasó en el turno; a la derecha, lo que se escribe.
 *  1. Ver resumen del turno (ventas, efectivo, digital por tipo).
 *  2. Registrar entrega / depósito (opcional).
 *  3. Declarar cuánto queda en la registradora (obligatorio, 0 permitido).
 *  4. El contador de billetes está escondido hasta que se usa: si cuentan, completa el monto.
 *     Si después editan el monto, vale lo tipeado.
 *  5. Al confirmar → resumen final a pantalla completa con botón "Finalizar sesión".
 */
import { useEffect, useRef, useState } from 'react'
import { billLinesTotal, DEFAULT_CASH_MARGIN, shiftCashStatusText, type ShiftCashStatus } from '@carniceria/shared'
import NumericInput from '../components/NumericInput'
import BillCountGrid from '../components/BillCountGrid'
import { Button, Modal } from '../components/ui'
import { parseNumericInput } from '../lib/numericInput'
import {
  billRowsCountedTotal,
  billRowsToLines,
  cashAmountToInput,
  emptyBillRows,
  type BillMode,
  type BillRowState,
} from '../lib/billCountUi'
import { buildCloseShiftRecap, buildShiftFigureGroups, type CloseRecapLine, type CloseShiftRecap } from '../lib/closeShiftRecap'
import type { BillLine, ShiftSummary } from '../types/hw-api'
import { showAppToast } from '../components/ui/AppToast'
import { copyScreenImage } from '../lib/copyScreen'

import { heldCartTotal, loadHeldCarts } from '../lib/heldCarts'

const BILL_MODE_KEY = 'close-shift-bill-mode'

/** Verde con tilde si dio bien; rojo si faltó; ámbar si sobró (como en el Historial). */
const LIVE_STATUS_TONE: Record<ShiftCashStatus['kind'], string> = {
  ok: 'text-success-ink',
  short: 'text-danger',
  over: 'text-warning',
}
/** Los mismos tres estados, como tarjeta grande del resumen final. */
const RESULT_TONE: Record<ShiftCashStatus['kind'], string> = {
  ok: 'bg-success-soft text-success-ink',
  short: 'bg-danger-soft text-danger-ink',
  over: 'bg-warning-soft text-warning',
}

function loadBillMode(): BillMode {
  const stored = localStorage.getItem(BILL_MODE_KEY)
  return stored === 'total' ? 'total' : 'quantity'
}

function saveBillMode(mode: BillMode): void {
  localStorage.setItem(BILL_MODE_KEY, mode)
}

/** Campo sobre panel: input para que no se confunda con la card. */
const FIELD =
  'w-full rounded-lg border border-line-strong bg-input px-3 py-2 text-ink placeholder-subtle focus:outline-none focus:border-line-accent'

interface Props {
  onConfirmed: () => void
  onCancel: () => void
  /** Local del turno, para avisar si quedaron carritos en espera. */
  storeId?: string | null
}

export default function CloseShiftScreen({ onConfirmed, onCancel, storeId }: Props) {
  const [heldCarts] = useState(() => (storeId ? loadHeldCarts(storeId) : []))
  const [summary, setSummary] = useState<ShiftSummary | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Lo que queda en la registradora. Vacío hasta que lo declaran o cuentan.
  const [leftRaw, setLeftRaw] = useState('')
  const [leftError, setLeftError] = useState<string | null>(null)
  const amountFromCount = useRef(false)
  const leftRef = useRef<HTMLInputElement>(null)

  // Entrega / depósito
  const [deliveredAmountRaw, setDeliveredAmountRaw] = useState('')
  const [deliveredTo, setDeliveredTo] = useState('')
  const [notes, setNotes] = useState('')

  // Conteo de billetes (herramienta)
  const [billMode, setBillMode] = useState<BillMode>(loadBillMode)
  const [billRows, setBillRows] = useState<BillRowState[]>(emptyBillRows)
  /** El contador arranca escondido: solo ocupa lugar si se usa. */
  const [showBills, setShowBills] = useState(false)

  // Estado del formulario
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Paso de confirmación antes de ejecutar el cierre
  const [showConfirm, setShowConfirm] = useState(false)

  // Pantalla de confirmación post-cierre
  const [closed, setClosed] = useState(false)
  const [closedSummary, setClosedSummary] = useState<{
    deliveredAmount: number
    deliveredTo: string
    countedRegister: number
    diff: number
    notes: string
  } | null>(null)
  const [draftStockCount, setDraftStockCount] = useState(false)
  /** Margen de la caja: dentro de él, el resumen dice «Dio bien». */
  const [cashMargin, setCashMargin] = useState(DEFAULT_CASH_MARGIN)
  useEffect(() => {
    void window.hw.getCashMargin?.().then(r => { if (r.ok) setCashMargin(r.data.margin) })
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || saving) return
      e.preventDefault()
      if (closed) {
        onConfirmed()
        return
      }
      if (showConfirm) {
        setShowConfirm(false)
        return
      }
      onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saving, closed, showConfirm, onCancel, onConfirmed])

  useEffect(() => {
    void window.hw.getShiftSummary().then(r => {
      if (r.ok) setSummary(r.data)
      else setLoadError(r.error)
    })
    void window.hw.getDraftStockCount().then(r => {
      if (r.ok) setDraftStockCount(r.data != null)
    })
  }, [])

  function handleBillModeChange(mode: BillMode): void {
    saveBillMode(mode)
    setBillMode(mode)
    setBillRows(prev => {
      const next = prev.map(r => ({ ...r, totalError: null }))
      if (amountFromCount.current) {
        setLeftRaw(cashAmountToInput(billRowsCountedTotal(next, mode)))
        setLeftError(null)
      }
      return next
    })
  }

  function handleLeftChange(value: string): void {
    amountFromCount.current = false
    setLeftRaw(value)
    if (value !== '') setLeftError(null)
  }

  function updateBillRow(denomination: number, field: 'quantity' | 'total', value: string) {
    setBillRows(prev => {
      const next = prev.map(r => {
        if (r.denomination !== denomination) return r
        const updated = { ...r, [field]: value }
        if (field === 'total' && value !== '' && value !== '0') {
          const parsed = parseNumericInput(value)
          if (parsed !== null && parsed > 0 && parsed % denomination !== 0) {
            updated.totalError = `Debe ser múltiplo de ${fmt(denomination)}`
          } else {
            updated.totalError = null
          }
        } else {
          updated.totalError = null
        }
        return updated
      })
      amountFromCount.current = true
      setLeftRaw(cashAmountToInput(billRowsCountedTotal(next, billMode)))
      setLeftError(null)
      return next
    })
  }

  /** Validar modo monto: todos los totales ingresados deben ser múltiplos de su denominación. */
  function validateTotalMode(): boolean {
    let valid = true
    setBillRows(prev =>
      prev.map(r => {
        const parsed = parseNumericInput(r.total)
        if (parsed !== null && parsed > 0 && parsed % r.denomination !== 0) {
          valid = false
          return { ...r, totalError: `Debe ser múltiplo de ${fmt(r.denomination)}` }
        }
        return { ...r, totalError: null }
      })
    )
    return valid
  }

  const deliveredAmount = parseNumericInput(deliveredAmountRaw) ?? 0
  const declaredLeft = parseNumericInput(leftRaw)

  /** Efectivo esperado en la registradora = esperado del turno − entrega. */
  const expectedRegister = summary ? Math.max(0, summary.cashInHand - deliveredAmount) : 0
  /** Ya entregado durante el turno. cashInHand ya lo tiene restado. */
  const partialDelivered = summary?.partialDeliveredTotal ?? 0
  const sobreAparte = summary?.sobreAparteTotal ?? 0
  const totalToOwners = deliveredAmount + partialDelivered + sobreAparte
  const showOwnersTotal = partialDelivered > 0 || sobreAparte > 0

  /** Diferencia: lo declarado que queda, contra el efectivo esperado menos la entrega. */
  const diff = declaredLeft === null ? 0 : declaredLeft - expectedRegister
  /** Lo mismo que el Historial: dentro del margen «Dio bien» (diff positivo = sobró). */
  const liveDifference = -Math.round(diff)
  const liveStatus: ShiftCashStatus = Math.abs(liveDifference) <= cashMargin
    ? { kind: 'ok', difference: liveDifference }
    : { kind: liveDifference > 0 ? 'short' : 'over', difference: liveDifference }

  function matchingBills(): BillLine[] | undefined {
    if (declaredLeft === null) return undefined
    const lines = billRowsToLines(billRows, billMode)
    if (lines.length === 0 || billLinesTotal(lines) !== declaredLeft) return undefined
    return lines
  }

  function requireLeft(): boolean {
    if (declaredLeft !== null) return true
    setLeftError('Ingresá cuánto queda en la caja.')
    leftRef.current?.focus()
    return false
  }

  async function handleConfirm() {
    if (!requireLeft()) return
    const lines = matchingBills()
    if (lines && billMode === 'total' && !validateTotalMode()) {
      setSaveError('Hay montos que no son múltiplos de su denominación. Corregalos antes de cerrar.')
      return
    }
    setSaveError(null)
    setShowConfirm(true)
  }

  async function doCloseShift() {
    if (declaredLeft === null) {
      setLeftError('Ingresá cuánto queda en la caja.')
      setShowConfirm(false)
      return
    }
    setSaveError(null)
    setSaving(true)

    const lines = matchingBills()
    const closingCash = declaredLeft + deliveredAmount

    try {
      const r = await window.hw.closeShift({
        closingCash,
        cashLeft: declaredLeft,
        deliveredAmount,
        deliveredTo: deliveredTo.trim() || undefined,
        notes: notes.trim() || undefined,
        billDenominations: lines,
      })

      if (!r.ok) {
        setSaveError(r.error)
        return
      }

      setClosedSummary({
        deliveredAmount,
        deliveredTo: deliveredTo.trim(),
        countedRegister: declaredLeft,
        diff,
        notes: notes.trim(),
      })
      setClosed(true)
      setShowConfirm(false)
    } catch (err) {
      console.error('[CloseShiftScreen] closeShift falló', err)
      setSaveError('No se pudo cerrar el turno. Reintentá.')
    } finally {
      setSaving(false)
    }
  }

  const recap = closed && closedSummary && summary
    ? buildCloseShiftRecap({
        ...summary,
        deliveredAmount: closedSummary.deliveredAmount,
        deliveredTo: closedSummary.deliveredTo,
        countedRegister: closedSummary.countedRegister,
        diff: closedSummary.diff,
        cashMargin,
        notes: closedSummary.notes,
      })
    : null

  // ---------------------------------------------------------------------------
  // Formulario de cierre
  // ---------------------------------------------------------------------------
  const groups = summary ? buildShiftFigureGroups(summary) : []
  const shiftLabel = summary?.shiftType === 'morning' ? 'Mañana' : 'Tarde'
  const startedFormatted = summary
    ? new Date(summary.startedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
    : '—'

  return (
    <>
    {recap ? (
      <ClosedRecap recap={recap} onFinish={onConfirmed} />
    ) : (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app text-ink">
      <div className="flex shrink-0 items-baseline justify-between gap-4 border-b border-line bg-panel px-6 py-3">
        <h1 className="text-2xl font-bold">Cerrar caja</h1>
        {summary && <p className="text-base text-muted">Turno {shiftLabel.toLowerCase()} · abierto {startedFormatted}</p>}
      </div>

      {(heldCarts.length > 0 || draftStockCount) && (
        <div className="shrink-0 space-y-1 border-b border-line bg-warning-soft px-6 py-2 text-sm">
          {heldCarts.length > 0 && (
            <p>
              <span className="font-medium text-warning">
                {heldCarts.length === 1 ? 'Hay un carrito en espera' : `Hay ${heldCarts.length} carritos en espera`}
                {' · '}{heldCarts.map(c => fmt(heldCartTotal(c))).join(' y ')}
              </span>{' '}
              <span className="text-ink">
                Si cerrás, {heldCarts.length === 1 ? 'queda guardado' : 'quedan guardados'} en esta PC.
              </span>
            </p>
          )}
          {draftStockCount && (
            <p>
              <span className="font-medium text-warning">Hay un conteo de stock en borrador.</span>{' '}
              <span className="text-ink">Volvé, abrí Conteo de stock y dale a Finalizar conteo antes de cerrar caja.</span>
            </p>
          )}
        </div>
      )}

      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1">
        {/* Con poco ancho, mientras se cuentan billetes el contador ocupa el lugar del resumen. */}
        <section
          aria-label="Resumen del turno"
          className={`min-h-0 min-w-0 flex-1 overflow-y-auto p-4 ${showBills ? 'hidden min-[1200px]:block' : ''}`}
        >
          {loadError ? (
            <p className="text-sm text-danger">{loadError}</p>
          ) : summary ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-panel">
                <Stat label="Cambio inicial" value={fmt(summary.openingCash)} />
                <Stat label="Total vendido" value={fmt(summary.totalRevenue)} />
                <Stat label="Efectivo esperado" value={fmt(summary.cashInHand)} highlight />
              </div>
              <div className={`grid gap-4 ${showBills ? 'grid-cols-1' : `grid-cols-2 ${groups.length % 2 === 1 ? '[&>*:last-child]:col-span-2' : ''}`}`}>
                {groups.map(group => (
                  <section key={group.title} className="min-w-0 rounded-xl border border-line bg-panel p-4">
                    <h2 className="mb-2 text-base font-semibold">{group.title}</h2>
                    <RecapLines lines={group.lines} />
                  </section>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Cargando resumen…</p>
          )}
        </section>

        {showBills && (
          <section
            id="close-bill-count"
            aria-label="Contador de billetes"
            className="min-h-0 min-w-0 flex-1 overflow-y-auto border-l border-line p-4 min-[1200px]:w-[24rem] min-[1200px]:flex-none"
          >
            <BillCountGrid
              rows={billRows}
              mode={billMode}
              onModeChange={handleBillModeChange}
              onUpdate={updateBillRow}
              countedTotal={billRowsCountedTotal(billRows, billMode)}
              title="Contador de billetes"
            />
          </section>
        )}

        <aside className="flex min-h-0 w-[24rem] shrink-0 flex-col border-l border-line bg-panel xl:w-[26rem]">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            <div className="space-y-3">
              <h2 className="text-base font-semibold">Entrega o depósito</h2>
              <Field label="Monto a entregar o depositar (opcional)" htmlFor="close-delivered">
                <NumericInput
                  id="close-delivered"
                  value={deliveredAmountRaw}
                  onChange={v => setDeliveredAmountRaw(v)}
                  placeholder="0"
                  className={FIELD}
                />
              </Field>
              {deliveredAmount > 0 && (
                <Field label="¿A quién o dónde? (opcional)" htmlFor="close-delivered-to">
                  <input
                    id="close-delivered-to"
                    type="text"
                    value={deliveredTo}
                    onChange={e => setDeliveredTo(e.target.value)}
                    placeholder="Nombre, cargo o 'Caja fuerte'"
                    maxLength={80}
                    className={FIELD}
                  />
                </Field>
              )}
              {showOwnersTotal && (
                <RecapLines
                  lines={[
                    ...(partialDelivered > 0 ? [{ label: 'Entregas parciales', value: fmt(partialDelivered) }] : []),
                    ...(sobreAparte > 0 ? [{ label: 'Efectivo por digital', value: fmt(sobreAparte) }] : []),
                    { label: 'Total entregado', value: fmt(totalToOwners), total: true },
                  ]}
                />
              )}
            </div>

            <div className="space-y-2 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="left-in-register" className="text-base font-semibold">Queda en la caja</label>
                <button
                  type="button"
                  aria-expanded={showBills}
                  aria-controls="close-bill-count"
                  onClick={() => setShowBills(value => !value)}
                  className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {showBills ? 'Ocultar contador' : 'Contar billetes'}
                </button>
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xl font-semibold text-muted">$</span>
                <NumericInput
                  id="left-in-register"
                  ref={leftRef}
                  value={leftRaw}
                  onChange={handleLeftChange}
                  placeholder="0"
                  aria-invalid={leftError ? true : undefined}
                  className={`w-full rounded-lg border bg-input py-2.5 pl-8 pr-4 text-2xl font-semibold tabular-nums text-ink placeholder:text-subtle focus:outline-none ${
                    leftError ? 'border-danger' : 'border-line-strong focus:border-line-accent'
                  }`}
                />
              </div>
              {leftError && <p className="text-sm text-danger-ink">{leftError}</p>}
              {summary && (
                <div className="flex items-baseline justify-between gap-3 text-base">
                  <span className="tabular-nums text-muted">Esperado {fmt(expectedRegister)}</span>
                  {declaredLeft !== null && (
                    <span className={`font-semibold tabular-nums ${LIVE_STATUS_TONE[liveStatus.kind]}`}>
                      {liveStatus.kind === 'ok' && '✓ '}{shiftCashStatusText(liveStatus, fmt)}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-line pt-4">
              <Field label="Notas del turno (opcional)" htmlFor="close-notes">
                <textarea
                  id="close-notes"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Observaciones del turno…"
                  rows={2}
                  maxLength={300}
                  className={`${FIELD} resize-none`}
                />
              </Field>
            </div>
          </div>

          <div className="shrink-0 space-y-3 border-t border-line p-4">
            {saveError && <p className="text-sm text-danger-ink">{saveError}</p>}
            <div className="flex gap-3">
              <Button variant="secondary" size="lg" className="flex-1" onClick={onCancel} disabled={saving}>Cancelar</Button>
              <Button
                variant="danger"
                size="lg"
                className="flex-1"
                onClick={() => void handleConfirm()}
                disabled={saving || !summary}
                loading={saving}
              >
                {saving ? 'Cerrando…' : 'Cerrar caja'}
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </div>
    )}

    <Modal
      open={showConfirm && summary != null}
      onClose={() => setShowConfirm(false)}
      title="¿Cerrar el turno ahora?"
      size="sm"
      closeOnEscape={!saving}
      footer={
        <>
          <Button variant="secondary" onClick={() => setShowConfirm(false)} disabled={saving}>
            Volver
          </Button>
          <Button variant="danger" onClick={() => void doCloseShift()} loading={saving}>
            {saving ? 'Cerrando…' : 'Cerrar turno'}
          </Button>
        </>
      }
    >
      {summary && (
        <>
          <p className="text-sm text-muted mb-4">
            Esta acción finaliza el turno y no puede deshacerse. Verificá los datos antes de confirmar.
          </p>
          <div className="space-y-2 text-sm bg-raised rounded-xl p-4">
            <div className="flex justify-between">
              <span className="text-muted">Total vendido</span>
              <span className="text-ink font-semibold">{fmt(summary.totalRevenue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Efectivo esperado</span>
              <span className="text-success font-semibold">{fmt(summary.cashInHand)}</span>
            </div>
            {deliveredAmount > 0 && (
              <div className="flex justify-between gap-3">
                <span className="min-w-0 truncate text-muted">Monto a entregar</span>
                <span className="shrink-0 text-ink">{fmt(deliveredAmount)}</span>
              </div>
            )}
            {showOwnersTotal && (
              <>
                {partialDelivered > 0 && (
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0 truncate text-muted" title="Ya entregado durante el turno">Entregas parciales</span>
                    <span className="shrink-0 text-ink">{fmt(partialDelivered)}</span>
                  </div>
                )}
                {sobreAparte > 0 && (
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0 truncate text-muted" title="Efectivo por digital">Efectivo por digital</span>
                    <span className="shrink-0 text-ink">{fmt(sobreAparte)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 truncate text-ink">Total entregado</span>
                  <span className="shrink-0 font-semibold text-ink">
                    {fmt(totalToOwners)}
                  </span>
                </div>
              </>
            )}
            {declaredLeft !== null && (
              <div className="flex justify-between">
                <span className="text-muted">Queda en la caja</span>
                <span className="text-ink tabular-nums">{fmt(declaredLeft)}</span>
              </div>
            )}
            {declaredLeft !== null && (
              <div className={`flex justify-between border-t border-line pt-2 ${LIVE_STATUS_TONE[liveStatus.kind]}`}>
                <span>Caja</span>
                <span className="font-semibold tabular-nums">
                  {liveStatus.kind === 'ok' && '✓ '}{shiftCashStatusText(liveStatus, fmt)}
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </Modal>
    </>
  )
}

// ---------------------------------------------------------------------------
// Componentes internos
// ---------------------------------------------------------------------------

const COPY_IMAGE_DELAY_MS = 400

/** Resumen final: a la izquierda el detalle del turno; a la derecha cómo dio la caja y la cuenta. */
function ClosedRecap({ recap, onFinish }: { recap: CloseShiftRecap; onFinish: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null)

  // La imagen queda copiada sola, lista para pegar en WhatsApp. Espera a que se vaya la ventana de confirmar.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!rootRef.current) return
      void copyScreenImage(rootRef.current).then(copied => {
        if (copied) showAppToast('Resumen copiado al portapapeles')
        else showAppToast('No se pudo copiar el resumen', 'warning')
      })
    }, COPY_IMAGE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  const { result } = recap
  // Con cantidad impar, la última tarjeta (o las notas) ocupa el renglón entero.
  const lastFillsRow = (recap.groups.length + (recap.notes ? 1 : 0)) % 2 === 1
  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app text-ink">
      <div className="flex shrink-0 items-baseline justify-between gap-4 border-b border-line bg-panel px-6 py-3">
        <h1 className="text-2xl font-bold">Caja cerrada</h1>
        <p className="text-base text-muted">{recap.shiftLabel} · quedó registrado</p>
      </div>

      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1">
        <div data-capture-fit className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
          <div className={`grid grid-cols-2 gap-4 ${lastFillsRow ? '[&>*:last-child]:col-span-2' : ''}`}>
            {recap.groups.map(group => (
              <section key={group.title} className="min-w-0 rounded-xl border border-line bg-panel p-4">
                <h2 className="mb-2 text-base font-semibold">{group.title}</h2>
                <RecapLines lines={group.lines} />
              </section>
            ))}
            {recap.notes && (
              <section className="min-w-0 rounded-xl border border-line bg-panel p-4">
                <h2 className="mb-2 text-base font-semibold">Notas</h2>
                <p className="whitespace-pre-wrap break-words text-base">{recap.notes}</p>
              </section>
            )}
          </div>
        </div>

        <aside className="flex min-h-0 w-80 shrink-0 flex-col border-l border-line bg-panel xl:w-[26rem]">
          <div data-capture-fit className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <div role="status" className={`rounded-xl px-5 py-4 ${RESULT_TONE[result.kind]}`}>
              {result.kind === 'ok' ? (
                <>
                  <p className="text-4xl font-bold">{result.title}</p>
                  {result.detail && <p className="mt-1 text-lg font-medium tabular-nums">{result.detail}</p>}
                </>
              ) : (
                <>
                  <p className="text-lg font-medium">{result.title}</p>
                  <p className="text-4xl font-bold tabular-nums">{result.detail}</p>
                </>
              )}
            </div>
            <div>
              <RecapLines lines={recap.account} />
              <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-3">
                <span className="text-lg font-medium">{recap.left.label}</span>
                <span className="shrink-0 text-2xl font-bold tabular-nums">{recap.left.value}</span>
              </div>
            </div>
          </div>
          <div className="shrink-0 border-t border-line p-4">
            <Button size="lg" fullWidth onClick={onFinish}>Finalizar sesión</Button>
          </div>
        </aside>
      </div>
    </div>
  )
}

function RecapLines({ lines }: { lines: CloseRecapLine[] }) {
  return (
    <div className="space-y-1.5 text-base">
      {lines.map(line => (
        <div
          key={line.label}
          className={`flex items-baseline justify-between gap-3 ${line.indent ? 'pl-4' : ''} ${line.total ? 'border-t border-line pt-1.5' : ''}`}
        >
          <span className={`min-w-0 ${line.freeText ? 'truncate' : ''} ${line.total ? 'text-ink' : 'text-muted'}`} title={line.freeText ? line.label : undefined}>{line.label}</span>
          <span className={`shrink-0 tabular-nums ${line.total ? 'font-bold' : 'font-medium'}`}>{line.value}</span>
        </div>
      ))}
    </div>
  )
}

function fmt(n: number) {
  return `$${n.toLocaleString('es-AR')}`
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="text-sm text-muted">{label}</label>
      {children}
    </div>
  )
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="truncate text-sm text-muted" title={label}>{label}</p>
      <p className={`truncate text-xl font-semibold tabular-nums ${highlight ? 'text-success-ink' : 'text-ink'}`} title={value}>{value}</p>
    </div>
  )
}
