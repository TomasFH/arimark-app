/**
 * Modal para registrar un ingreso de efectivo durante el turno activo.
 * Aporte: entra a la caja. Efectivo por digital: va en el sobre aparte y no
 * entra en la caja (se guarda como `sobre_aparte`). La opción vieja que lo
 * sumaba a la caja (`wallet_cash`) ya no se ofrece; lo cargado antes se sigue leyendo.
 *
 * Efectivo por digital puede llevar recargo: viene el % de «Descuentos y recargos»
 * y la cajera lo cambia o lo pone en 0 para esa carga. Se escribe el efectivo que
 * deja el cliente (todo va al sobre) y se ve cuánto acreditarle.
 */
import { useEffect, useRef, useState } from 'react'
import NumericInput from '../components/NumericInput'
import { parseNumericInput } from '../lib/numericInput'
import { formatARS } from '../lib/datetime'
import { digitalCashSurcharge, INJECT_REASON_DISPLAY, type InjectReason } from '@carniceria/shared'
import { Button, Modal } from '../components/ui'

/** Se guarda igual que antes: `sobre_aparte`. */
const SOBRE_LABEL = INJECT_REASON_DISPLAY.sobre_aparte
import { showAppToast } from '../components/ui/AppToast'

interface Props {
  onCancel: () => void
  /** Tras guardar: refresca el saldo de caja. */
  onSaved: () => void
}

const fieldClass =
  'w-full rounded-xl border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent'

function reasonOptionClass(selected: boolean): string {
  return [
    'flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 transition-colors hover:bg-hover',
    selected ? 'border-line-accent bg-accent-soft' : 'border-line bg-raised',
  ].join(' ')
}

export default function CashInjectModal({ onCancel, onSaved }: Props) {
  const [amountRaw, setAmountRaw] = useState('')
  const [notes, setNotes] = useState('')
  const [injectReason, setInjectReason] = useState<InjectReason>('aporte')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [badField, setBadField] = useState<'amount' | 'percent' | null>(null)
  /** % del recargo para esta carga. Arranca con el del local. */
  const [percentRaw, setPercentRaw] = useState('')
  const percentTouched = useRef(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const percentRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    amountRef.current?.focus()
  }, [])

  useEffect(() => {
    let alive = true
    void window.hw.getCashDiscountRule().then(r => {
      if (!alive || !r.ok || percentTouched.current) return
      const p = r.data.digitalCashSurchargePercent
      setPercentRaw(p > 0 ? String(p) : '')
    })
    return () => { alive = false }
  }, [])

  const isSobre = injectReason === 'sobre_aparte'
  const cash = parseNumericInput(amountRaw) ?? 0
  const percent = parseNumericInput(percentRaw) ?? 0
  const surcharge = digitalCashSurcharge(cash, percent)

  function fail(field: 'amount' | 'percent', message: string) {
    setBadField(field)
    setError(message)
    ;(field === 'amount' ? amountRef : percentRef).current?.focus()
  }

  async function handleSubmit() {
    const amount = parseNumericInput(amountRaw)
    if (!amount || amount <= 0) {
      fail('amount', 'Ingresá un monto válido.')
      return
    }
    if (isSobre && (percent > 100 || !Number.isInteger(percent))) {
      fail('percent', 'El recargo va de 0 a 100 %, sin decimales.')
      return
    }

    setSaving(true)
    setError(null)
    setBadField(null)
    const r = await window.hw.registerCashInject({
      amount,
      notes: notes.trim() || undefined,
      injectReason,
      ...(isSobre ? { surchargePercent: percent } : {}),
    })
    setSaving(false)
    if (!r.ok) {
      setError(r.error)
      return
    }
    showAppToast(injectReason === 'sobre_aparte' ? `${SOBRE_LABEL}: guardado` : 'Ingreso guardado')
    onSaved()
    onCancel()
  }

  return (
    <Modal
      open
      onClose={onCancel}
      closeOnOverlay={!saving}
      closeOnEscape={!saving}
      title={injectReason === 'sobre_aparte' ? SOBRE_LABEL : 'Ingreso de efectivo'}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" className="mr-auto" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void handleSubmit()} loading={saving}>
            {saving ? 'Guardando…' : 'Registrar'}
          </Button>
        </>
      )}
    >
      <p className="mb-4 text-sm text-muted">
        {injectReason === 'sobre_aparte'
          ? 'No entra en la caja ni en el conteo. Queda anotado para los dueños.'
          : 'Suma el monto a la caja del turno.'}
      </p>

      <fieldset className="mb-4 space-y-2">
        <legend className="text-sm text-muted">Motivo</legend>
        <label className={reasonOptionClass(injectReason === 'aporte')}>
          <input
            type="radio"
            name="inject-reason"
            checked={injectReason === 'aporte'}
            onChange={() => setInjectReason('aporte')}
            className="mt-1 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-sm text-ink">{INJECT_REASON_DISPLAY.aporte}</span>
            <span className="block text-xs text-muted">Plata que mandan los jefes.</span>
          </span>
        </label>
        <label className={reasonOptionClass(injectReason === 'sobre_aparte')}>
          <input
            type="radio"
            name="inject-reason"
            checked={injectReason === 'sobre_aparte'}
            onChange={() => setInjectReason('sobre_aparte')}
            className="mt-1 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-sm text-ink">{SOBRE_LABEL}</span>
            <span className="block text-xs text-muted">El cliente deja efectivo y la acreditación es afuera. El efectivo se va en el sobre y no entra en la caja.</span>
          </span>
        </label>
      </fieldset>

      <div className={`mb-4 grid gap-3 ${isSobre ? 'grid-cols-[minmax(0,1fr)_calc(6rem*var(--letter))]' : ''}`}>
        <div className="min-w-0 space-y-1">
          <label htmlFor="inject-amount" className="block truncate text-sm text-muted">
            {isSobre ? 'Efectivo que deja ($)' : 'Monto ($)'}
          </label>
          <NumericInput
            id="inject-amount"
            ref={amountRef}
            value={amountRaw}
            onChange={v => { setAmountRaw(v); setError(null); setBadField(null) }}
            placeholder="0"
            aria-invalid={badField === 'amount' || undefined}
            className={`${fieldClass}${badField === 'amount' ? ' border-danger' : ''}`}
          />
        </div>
        {isSobre && (
          <div className="min-w-0 space-y-1">
            <label htmlFor="inject-surcharge" className="block truncate text-sm text-muted">Recargo %</label>
            <NumericInput
              id="inject-surcharge"
              ref={percentRef}
              value={percentRaw}
              onChange={v => { percentTouched.current = true; setPercentRaw(v); setError(null); setBadField(null) }}
              placeholder="0"
              aria-invalid={badField === 'percent' || undefined}
              className={`${fieldClass} tabular-nums${badField === 'percent' ? ' border-danger' : ''}`}
            />
          </div>
        )}
        {isSobre && cash > 0 && surcharge.surcharge > 0 && percent <= 100 && (
          <p className="col-span-2 text-sm tabular-nums text-ink" aria-live="polite">
            Acreditar <span className="font-semibold">{formatARS(surcharge.credited)}</span>
            <span className="text-muted"> · recargo {formatARS(surcharge.surcharge)}</span>
          </p>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-sm text-muted">Nota (opcional)</label>
        <input
          type="text"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder={
            injectReason === 'sobre_aparte'
              ? 'Nombre del cliente (opcional)'
              : 'Quién aportó, motivo…'
          }
          maxLength={200}
          className={fieldClass}
        />
      </div>

      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
    </Modal>
  )
}
