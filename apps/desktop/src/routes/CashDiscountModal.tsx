/**
 * Descuentos del local: pago en efectivo y vales en mercadería de los empleados.
 * Los números los cargan las cajeras o los jefes; no hay valores fijos.
 * La frase debajo de cada bloque resume lo cargado: reemplaza al texto explicativo.
 */
import { useEffect, useRef, useState } from 'react'
import NumericInput from '../components/NumericInput'
import CashDiscountScheduleEditor from '../components/CashDiscountScheduleEditor'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import { formatARS, toLocalDateTime } from '../lib/datetime'
import type { CashDiscountBlock } from '@carniceria/shared'
import type { DiscountAuditView } from '../types/hw-api'
import { Button, CollapseReveal, Modal } from '../components/ui'

type AuditRow = DiscountAuditView
type PercentField = 'cash' | 'above' | 'below'

interface Props {
  onClose: () => void
}

/** Cuántos cambios se ven sin abrir el resto. */
const RECENT_AUDITS = 2

const fieldClass =
  'w-full rounded-xl border border-line bg-input px-3 py-2 text-sm text-ink tabular-nums placeholder:text-subtle focus:outline-none focus:border-line-accent'

function amountText(value: number): string {
  return value > 0 ? formatNumericInputValue(String(value)) : ''
}

function cashSummary(min: number, percent: number, hasSchedule: boolean): string {
  if (percent <= 0) return hasSchedule ? 'Sin descuento, salvo los días de abajo.' : 'Sin descuento.'
  const base = min > 0 ? `${percent}% desde ${formatARS(min)}` : `${percent}% en todos los tickets`
  return hasSchedule ? `${base}, salvo los días de abajo.` : `${base}.`
}

function butcherSummary(min: number, above: number, below: number): string {
  if (above <= 0 && below <= 0) return 'Sin descuento.'
  if (min <= 0) return `${above}% en todos los vales.`
  return `${above}% desde ${formatARS(min)} · ${below}% por debajo.`
}

function cashRuleText(min: number, percent: number): string {
  if (percent <= 0) return 'sin descuento'
  return min > 0 ? `${percent}% desde ${formatARS(min)}` : `${percent}% en todos`
}

function butcherRuleText(min: number, above: number, below: number): string {
  if (above <= 0 && below <= 0) return 'sin descuento'
  return min > 0 ? `${above}% desde ${formatARS(min)}, ${below}% por debajo` : `${above}% en todos`
}

function auditChange(a: AuditRow): { what: string; detail: string } {
  if (a.kind === 'butcher_vale') {
    const now = butcherRuleText(a.nextMinAmount, a.nextPercent, a.nextPercentBelow ?? 0)
    const before = butcherRuleText(a.previousMinAmount, a.previousPercent, a.previousPercentBelow ?? 0)
    return { what: 'Vales', detail: `${now} (antes: ${before})` }
  }
  const now = cashRuleText(a.nextMinAmount, a.nextPercent)
  const before = cashRuleText(a.previousMinAmount, a.previousPercent)
  return { what: 'Efectivo', detail: `${now} (antes: ${before})` }
}

function AuditItem({ audit }: { audit: AuditRow }) {
  const { what, detail } = auditChange(audit)
  return (
    <li className="min-w-0 py-1.5">
      <div className="flex min-w-0 items-baseline gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-medium text-ink" title={audit.actorName}>{audit.actorName}</span>
        <span className="shrink-0 tabular-nums text-subtle">{toLocalDateTime(audit.createdAt)}</span>
      </div>
      <p className="min-w-0 truncate text-xs tabular-nums text-muted" title={`${what}: ${detail}`}>
        <span className="text-ink/80">{what}:</span> {detail}
      </p>
    </li>
  )
}

export default function CashDiscountModal({ onClose }: Props) {
  const [minRaw, setMinRaw] = useState('')
  const [percentRaw, setPercentRaw] = useState('')
  const [schedule, setSchedule] = useState<CashDiscountBlock[]>([])
  const [butcherMinRaw, setButcherMinRaw] = useState('')
  const [butcherAboveRaw, setButcherAboveRaw] = useState('')
  const [butcherBelowRaw, setButcherBelowRaw] = useState('')
  const [badField, setBadField] = useState<PercentField | null>(null)
  const [audits, setAudits] = useState<AuditRow[]>([])
  const [showOlder, setShowOlder] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const percentRef = useRef<HTMLInputElement>(null)
  const aboveRef = useRef<HTMLInputElement>(null)
  const belowRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.hw.getCashDiscountRule().then(r => {
      setLoading(false)
      if (!r.ok) {
        setError(r.error)
        return
      }
      setMinRaw(amountText(r.data.minAmount))
      setPercentRaw(amountText(r.data.percent))
      setSchedule(r.data.schedule)
      setButcherMinRaw(amountText(r.data.butcherVale.minAmount))
      setButcherAboveRaw(amountText(r.data.butcherVale.percentAbove))
      setButcherBelowRaw(amountText(r.data.butcherVale.percentBelow))
      setAudits(r.data.audits)
    })
  }, [])

  const cashMin = parseNumericInput(minRaw) ?? 0
  const cashPercent = parseNumericInput(percentRaw) ?? 0
  const butcherMin = parseNumericInput(butcherMinRaw) ?? 0
  const butcherAbove = parseNumericInput(butcherAboveRaw) ?? 0
  const butcherBelow = parseNumericInput(butcherBelowRaw) ?? 0

  function clearError() {
    setError(null)
    setBadField(null)
  }

  function rejectPercent(field: PercentField, message: string) {
    setBadField(field)
    setError(message)
    const ref = field === 'cash' ? percentRef : field === 'above' ? aboveRef : belowRef
    ref.current?.focus()
  }

  async function handleSave() {
    if (cashPercent > 100) {
      rejectPercent('cash', 'El descuento en efectivo va de 0 a 100 %.')
      return
    }
    for (const block of schedule) {
      if (block.morning.percent > 100 || block.afternoon.percent > 100) {
        setError('El porcentaje de cada turno va de 0 a 100.')
        return
      }
    }
    if (butcherAbove > 100) {
      rejectPercent('above', 'El porcentaje va de 0 a 100.')
      return
    }
    if (butcherBelow > 100) {
      rejectPercent('below', 'El porcentaje va de 0 a 100.')
      return
    }
    setSaving(true)
    clearError()
    const r = await window.hw.setCashDiscountRule({
      minAmount: cashMin,
      percent: cashPercent,
      schedule,
      butcherVale: { minAmount: butcherMin, percentAbove: butcherAbove, percentBelow: butcherBelow },
    })
    setSaving(false)
    if (!r.ok) {
      setError(r.error)
      return
    }
    setAudits(r.data.audits)
    onClose()
  }

  const recent = audits.slice(0, RECENT_AUDITS)
  const older = audits.slice(RECENT_AUDITS)

  function percentClass(field: PercentField): string {
    return `${fieldClass}${badField === field ? ' border-danger' : ''}`
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeOnOverlay={!saving}
      closeOnEscape={!saving}
      title="Descuentos"
      size="md"
      footer={(
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void handleSave()} loading={saving} disabled={loading}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      )}
    >
      {loading ? (
        <p className="text-sm text-muted">Cargando…</p>
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="discount-cash">
            <h3 id="discount-cash" className="mb-2 text-sm font-semibold text-ink">Pago en efectivo</h3>
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
              <div className="min-w-0 space-y-1">
                <label htmlFor="cash-min" className="block truncate text-xs text-muted">Ticket desde ($)</label>
                <NumericInput
                  id="cash-min"
                  value={minRaw}
                  onChange={v => { setMinRaw(v); clearError() }}
                  placeholder="0"
                  className={fieldClass}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label htmlFor="cash-percent" className="block truncate text-xs text-muted">Descuento %</label>
                <NumericInput
                  id="cash-percent"
                  ref={percentRef}
                  value={percentRaw}
                  onChange={v => { setPercentRaw(v); clearError() }}
                  placeholder="0"
                  aria-invalid={badField === 'cash' || undefined}
                  className={percentClass('cash')}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-muted">{cashSummary(cashMin, cashPercent, schedule.length > 0)}</p>
            <CashDiscountScheduleEditor schedule={schedule} onChange={next => { setSchedule(next); clearError() }} />
          </section>

          <section aria-labelledby="discount-butcher" className="border-t border-line pt-5">
            <h3 id="discount-butcher" className="mb-2 text-sm font-semibold text-ink">Vales de empleados</h3>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem_6rem] gap-3">
              <div className="min-w-0 space-y-1">
                <label htmlFor="butcher-vale-min" className="block truncate text-xs text-muted">Vale desde ($)</label>
                <NumericInput
                  id="butcher-vale-min"
                  value={butcherMinRaw}
                  onChange={v => { setButcherMinRaw(v); clearError() }}
                  placeholder="0"
                  className={fieldClass}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label htmlFor="butcher-vale-above" className="block truncate text-xs text-muted" title="Si el vale llega al monto">Llega %</label>
                <NumericInput
                  id="butcher-vale-above"
                  ref={aboveRef}
                  value={butcherAboveRaw}
                  onChange={v => { setButcherAboveRaw(v); clearError() }}
                  placeholder="0"
                  aria-invalid={badField === 'above' || undefined}
                  className={percentClass('above')}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label htmlFor="butcher-vale-below" className="block truncate text-xs text-muted" title="Si el vale no llega al monto">No llega %</label>
                <NumericInput
                  id="butcher-vale-below"
                  ref={belowRef}
                  value={butcherBelowRaw}
                  onChange={v => { setButcherBelowRaw(v); clearError() }}
                  placeholder="0"
                  aria-invalid={badField === 'below' || undefined}
                  className={percentClass('below')}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-muted">{butcherSummary(butcherMin, butcherAbove, butcherBelow)}</p>
          </section>

          {error && <p role="alert" className="text-sm text-danger">{error}</p>}

          {audits.length > 0 && (
            <section aria-labelledby="discount-history" className="border-t border-line pt-5">
              <h3 id="discount-history" className="mb-2 text-sm font-semibold text-ink">Últimos cambios</h3>
              <ul className="divide-y divide-line">
                {recent.map(a => <AuditItem key={a.id} audit={a} />)}
              </ul>
              {older.length > 0 && (
                <>
                  <CollapseReveal open={showOlder}>
                    <ul className="divide-y divide-line border-t border-line">
                      {older.map(a => <AuditItem key={a.id} audit={a} />)}
                    </ul>
                  </CollapseReveal>
                  <button
                    type="button"
                    onClick={() => setShowOlder(v => !v)}
                    aria-expanded={showOlder}
                    className="mt-1 rounded text-xs font-medium text-accent hover:underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-line-accent"
                  >
                    {showOlder ? 'Ver menos' : `Ver ${older.length} ${older.length === 1 ? 'anterior' : 'anteriores'}`}
                  </button>
                </>
              )}
            </section>
          )}

        </div>
      )}
    </Modal>
  )
}
