import { useState, useEffect, useRef } from 'react'
import NumericInput from '../components/NumericInput'
import BillCountGrid from '../components/BillCountGrid'
import SumHint from '../components/SumHint'
import ShiftCloseAmountsForm from '../components/ShiftCloseAmountsForm'
import { Button, Modal } from '../components/ui'
import { showAppToast } from '../components/ui/AppToast'
import { toLocalTime, toVisitDayLabel } from '../lib/datetime'
import { detectShiftType } from '../lib/detectShiftType'
import { civilYmd, hoursForDate, storeHoursSourceFromRecord, billLinesTotal, formatBillDenomination } from '@carniceria/shared'
import { parseSumInput } from '../lib/numericInput'
import {
  billRowsCountedTotal,
  billRowsFromLines,
  billRowsHaveError,
  billRowsToLines,
  cashAmountToInput,
  emptyBillRows,
  updateBillRows,
  type BillField,
  type BillRowState,
} from '../lib/billCountUi'
import type { BillLine, CashHandoverSnapshot, ShiftInfo, ShiftType, StoreOpenShift } from '../types/hw-api'

interface Props {
  onShiftOpened: (shift: ShiftInfo) => void
  onCancel?: () => void
  /** ID del local activo (para autodetección de turno y pre-verificación). */
  storeId?: string
  /** ID del usuario actual (para comparar con el turno abierto del local). */
  userId?: string
  /** Label del botón de cancelar. Por defecto "← Cambiar local". */
  cancelLabel?: string
}

function fmt(n: number): string {
  return `$${n.toLocaleString('es-AR')}`
}

/** Lo que dejó el turno anterior: lo que escribió o, si solo contó billetes, su suma. */
function handoverAmount(handover: CashHandoverSnapshot | null): number | undefined {
  if (!handover) return undefined
  if (handover.cashLeft != null) return handover.cashLeft
  return handover.bills.length > 0 ? billLinesTotal(handover.bills) : undefined
}

export default function OpenShiftScreen({ onShiftOpened, onCancel, storeId, userId, cancelLabel = '← Cambiar local' }: Props) {
  const [shiftType, setShiftType] = useState<ShiftType>('morning')
  const [openingCash, setOpeningCash] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [blockingShift, setBlockingShift] = useState<StoreOpenShift | null>(null)
  /** La ventana que avisa del turno ajeno: sale sola al llegar. */
  const [closingOther, setClosingOther] = useState(false)
  const [checking, setChecking] = useState(true)
  const submittingRef = useRef(false)
  const openingCashTouched = useRef(false)
  /** El cambio inicial salió del contador (y no se tocó después). */
  const amountFromCount = useRef(false)

  const [billRows, setBillRows] = useState<BillRowState[]>(emptyBillRows)
  const [handover, setHandover] = useState<CashHandoverSnapshot | null>(null)
  /** El contador arranca escondido, como en «Cerrar caja». */
  const [showBills, setShowBills] = useState(false)
  /** Se abrió el contador: recién ahí los billetes cargados valen como contados. */
  const [countUsed, setCountUsed] = useState(false)

  function applyHandover(snapshot: CashHandoverSnapshot): void {
    setHandover(snapshot)
    // Si ya empezó a contar o a escribir, no se le pisa.
    if (!amountFromCount.current) setBillRows(billRowsFromLines(snapshot.bills))
    const left = handoverAmount(snapshot)
    // Sin anotar queda vacío: lo de un turno más viejo ya no vale.
    if (!openingCashTouched.current) setOpeningCash(left === undefined ? '' : cashAmountToInput(left))
  }

  async function checkExistingShift(): Promise<boolean> {
    setError('')
    setBlockingShift(null)
    const ownShift = await window.hw.getActiveShift()
    if (ownShift.ok && ownShift.data) {
      onShiftOpened(ownShift.data)
      return true
    }
    const storeShift = await window.hw.getStoreOpenShift()
    if (storeShift.ok && storeShift.data && storeShift.data.userId !== userId) {
      setBlockingShift(storeShift.data)
      setClosingOther(true)
    }
    return false
  }

  useEffect(() => {
    if (!storeId || !userId) {
      setChecking(false)
      return
    }
    void (async () => {
      setChecking(true)
      const resumed = await checkExistingShift()
      if (!resumed) {
        setChecking(false)
        const handoverRes = await window.hw.getCashHandover()
        if (handoverRes.ok && handoverRes.data) {
          applyHandover(handoverRes.data)
        }
      }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, userId])

  useEffect(() => {
    if (!storeId) return
    void window.hw.getStores({ includeArchived: false }).then(r => {
      if (!r.ok) return
      const store = r.data.find(s => s.id === storeId)
      if (!store) return

      const now = new Date()
      const nowMinutes = now.getHours() * 60 + now.getMinutes()
      const todayHours = hoursForDate(storeHoursSourceFromRecord(store), civilYmd(now))

      const detected = detectShiftType(
        nowMinutes,
        todayHours.morningStart,
        todayHours.morningEnd,
        todayHours.afternoonStart,
        todayHours.afternoonEnd,
      )
      setShiftType(detected)
    })
  }, [storeId])

  function updateBillRow(denomination: number, field: BillField, value: string) {
    const next = updateBillRows(billRows, denomination, field, value)
    setBillRows(next)
    openingCashTouched.current = true
    amountFromCount.current = true
    setOpeningCash(cashAmountToInput(billRowsCountedTotal(next)))
    setError('')
  }

  /** El desglose se guarda solo si se contó y suma lo mismo que el cambio inicial. */
  function countedBills(cash: number): BillLine[] | undefined {
    if (!countUsed || billRowsHaveError(billRows)) return undefined
    const lines = billRowsToLines(billRows)
    return lines.length > 0 && billLinesTotal(lines) === cash ? lines : undefined
  }

  async function submitOpen() {
    if (submittingRef.current) return
    if (blockingShift) {
      setClosingOther(true)
      return
    }
    const cash = parseSumInput(openingCash)
    if (cash === null || cash < 0) {
      setError('Ingresá un monto de cambio inicial válido.')
      return
    }

    if (amountFromCount.current && billRowsHaveError(billRows)) {
      setShowBills(true)
      setError('Revisá el contador: hay un monto que no corresponde a ese billete.')
      return
    }

    submittingRef.current = true
    setLoading(true)
    setError('')

    try {
      const result = await window.hw.openShift({
        shiftType,
        openingCash: cash,
        openingBillDenominations: countedBills(cash),
        handoverFromShiftId: handover?.fromShiftId,
        handoverFromCashierName: handover?.fromCashierName,
        handoverFromClosedAt: handover?.fromClosedAt,
        handoverExpectedBills: handover?.bills,
      })
      if (!result.ok) {
        setError(result.error ?? 'No se pudo abrir el turno.')
        if (result.code === 'SHIFT_ALREADY_OPEN') {
          const storeShift = await window.hw.getStoreOpenShift()
          if (storeShift.ok && storeShift.data) {
            setError('')
            setBlockingShift(storeShift.data)
            setClosingOther(true)
          }
        }
        return
      }
      onShiftOpened(result.data)
    } catch {
      setError('Error de comunicación. Reintentar.')
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  async function closeBlockingShift(shift: StoreOpenShift, patch: { cashLeft?: number; withdrawn?: number }): Promise<void> {
    const r = await window.hw.closeOtherShift({ shiftId: shift.shiftId, ...patch })
    // Si justo lo cerró otra persona, ya se puede abrir igual.
    if (!r.ok && r.code !== 'ALREADY_CLOSED') throw new Error(r.error ?? 'No se pudo cerrar el turno.')
    setBlockingShift(null)
    setClosingOther(false)
    setError('')
    showAppToast(r.ok ? `Turno de ${shift.userName} cerrado` : 'Ese turno ya estaba cerrado')
    const handoverRes = await window.hw.getCashHandover()
    if (handoverRes.ok && handoverRes.data) applyHandover(handoverRes.data)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await submitOpen()
  }

  const previousLeft = handoverAmount(handover)

  if (checking) {
    return (
      <div className="flex flex-1 min-h-0 h-full flex-col items-center justify-center bg-app text-ink">
        <p className="text-sm text-muted">Comprobando turno abierto…</p>
      </div>
    )
  }

  return (
    <div className="flex flex-1 min-h-0 h-full flex-col bg-app text-ink overflow-hidden">
      <div className="shrink-0 text-center space-y-1 px-6 pt-5 pb-3 border-b border-line bg-panel">
        <h1 className="text-2xl font-bold">Abrir turno</h1>
        <p className="truncate text-sm text-muted">
          {handover && previousLeft !== undefined
            ? `Ya está cargado lo que dejó ${handover.fromCashierName}. Si no coincide, corregilo.`
            : 'Escribí con cuánto efectivo arranca la caja.'}
        </p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
        <form
          onSubmit={handleSubmit}
          className="mx-auto grid w-full max-w-5xl grid-cols-1 items-stretch gap-4 p-4 md:grid-cols-[clamp(calc(16rem*var(--letter)),calc(100vw-42rem*var(--letter)),calc(22rem*var(--letter)))_minmax(0,1fr)] md:gap-x-6 md:p-5"
        >
          <div className="flex h-full min-w-0 flex-col gap-4 rounded-xl border border-line bg-raised p-5">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-ink">Turno</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setShiftType('morning')}
                  className={`rounded-lg border-2 py-3 text-sm font-semibold transition-colors ${
                    shiftType === 'morning'
                      ? 'border-line-accent bg-accent-soft text-ink'
                      : 'border-line bg-app text-muted hover:bg-hover'
                  }`}
                >
                  🌅 Mañana
                </button>
                <button
                  type="button"
                  onClick={() => setShiftType('evening')}
                  className={`rounded-lg border-2 py-3 text-sm font-semibold transition-colors ${
                    shiftType === 'evening'
                      ? 'border-line-accent bg-accent-soft text-ink'
                      : 'border-line bg-app text-muted hover:bg-hover'
                  }`}
                >
                  🌙 Tarde
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="opening-cash" className="text-sm font-medium text-ink">Cambio inicial en caja</label>
                <button
                  type="button"
                  aria-expanded={showBills}
                  aria-controls="open-bill-count"
                  onClick={() => {
                    setCountUsed(true)
                    setShowBills(value => !value)
                  }}
                  className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {showBills ? 'Ocultar contador' : 'Contar billetes'}
                </button>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-muted">
                  $
                </span>
                <NumericInput
                  allowSum
                  id="opening-cash"
                  value={openingCash}
                  onChange={value => {
                    openingCashTouched.current = true
                    amountFromCount.current = false
                    setOpeningCash(value)
                  }}
                  placeholder="0"
                  className="w-full rounded-lg border border-line bg-input py-3 pl-8 pr-4 text-ink placeholder-subtle focus:border-line-accent focus:outline-none"
                  required
                />
              </div>
              <SumHint value={openingCash} />
            </div>

            {blockingShift && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5">
                <p className="min-w-0 break-words text-sm text-ink">El turno de {blockingShift.userName} sigue abierto.</p>
                <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={() => setClosingOther(true)}>
                  Cerrarlo
                </Button>
              </div>
            )}

            {error && (
              <div className="space-y-2">
                <p className="rounded-lg border border-danger bg-panel px-3 py-2 text-sm text-danger">{error}</p>
                <button
                  type="button"
                  onClick={() => {
                    setChecking(true)
                    void checkExistingShift().finally(() => setChecking(false))
                  }}
                  disabled={checking}
                  className="w-full rounded-lg border border-line py-2 text-sm text-ink transition-colors hover:bg-hover disabled:opacity-50"
                >
                  {checking ? 'Comprobando…' : 'Volver a comprobar'}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <Button
                type="submit"
                fullWidth
                size="lg"
                loading={loading}
              >
                {loading ? 'Abriendo turno…' : 'Abrir turno'}
              </Button>
              {onCancel && (
                <Button type="button" variant="secondary" fullWidth onClick={onCancel}>
                  {cancelLabel}
                </Button>
              )}
            </div>
          </div>

          <div id="open-bill-count" className="h-full min-w-0">
            {showBills ? (
              <BillCountGrid
                className="h-full"
                rows={billRows}
                onUpdate={updateBillRow}
                countedTotal={billRowsCountedTotal(billRows)}
                expectedTotal={previousLeft}
                showExpectedDiff={previousLeft !== undefined}
                columns={2}
                autoFocus
                title="Lo que encontré en la registradora"
                subtitle={handover ? `Dejó ${handover.fromCashierName} al cerrar` : undefined}
              />
            ) : (
              <PreviousShiftCard handover={handover} amount={previousLeft} />
            )}
          </div>
        </form>
      </div>

      {blockingShift && closingOther && (
        <Modal open onClose={() => setClosingOther(false)} title={`El turno de ${blockingShift.userName} quedó abierto`} size="md">
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-ink">
                {`${toVisitDayLabel(blockingShift.startedAt)} · ${blockingShift.shiftType === 'morning' ? 'Mañana' : 'Tarde'} · desde las ${toLocalTime(blockingShift.startedAt)}`}
              </p>
              <p className="text-sm text-muted">Cerralo para abrir el tuyo. Lo que no sepas, dejalo vacío.</p>
            </div>
            <ShiftCloseAmountsForm
              mode="close"
              submitLabel="Cerrar ese turno"
              onSubmit={patch => closeBlockingShift(blockingShift, patch)}
              onCancel={() => setClosingOther(false)}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}

/** Lo que dejó el turno anterior, para comparar con lo que hay en la registradora. */
function PreviousShiftCard({ handover, amount }: { handover: CashHandoverSnapshot | null; amount: number | undefined }) {
  if (!handover) {
    return (
      <div className="flex h-full items-center justify-center rounded-xl border border-line bg-raised p-5">
        <p className="text-sm text-muted">No hay un cierre anterior en este local.</p>
      </div>
    )
  }
  return (
    <section className="h-full rounded-xl border border-line bg-raised p-5">
      <h2 className="truncate text-sm font-semibold" title={handover.fromCashierName}>Dejó {handover.fromCashierName} al cerrar</h2>
      {handover.fromClosedAt && (
        <p className="mt-0.5 text-xs text-muted">
          {new Date(handover.fromClosedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}
        </p>
      )}
      <p className="mt-3 text-3xl font-bold tabular-nums">{amount === undefined ? 'Sin anotar' : fmt(amount)}</p>
      {handover.bills.length > 0 && (
        <ul className="mt-4 grid max-w-md grid-cols-2 gap-x-8 gap-y-1.5 border-t border-line pt-4 text-sm tabular-nums">
          {handover.bills.map(line => (
            <li key={line.denomination} className="flex justify-between gap-3">
              <span className="text-muted">{line.quantity} × {formatBillDenomination(line.denomination)}</span>
              <span>{fmt(line.quantity * line.denomination)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
