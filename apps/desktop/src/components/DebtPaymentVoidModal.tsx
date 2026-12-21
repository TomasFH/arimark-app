/**
 * Ventana chica, al frente, para anular un cobro de fiado del turno abierto.
 * Se abre desde «Consultar turno» → Fiados → Cobros de fiado. Pide motivo.
 * El cobro queda tachado; lo que pagó vuelve a la deuda del cliente.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { DEBT_CANCEL_REASON_MAX, DEBT_CANCEL_REASON_MIN } from '@carniceria/shared'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Button, Modal } from './ui'
import type { DebtPaymentMethod } from '../types/hw-api'
import { showAppToast } from './ui/AppToast'

export interface DebtPaymentToVoid {
  /** Cualquier parte del cobro: el motor anula todas. */
  eventId: string
  customerName: string
  amount: number
  createdAt: string
  paymentMethod: DebtPaymentMethod | null
}

const METHOD_LABEL: Record<DebtPaymentMethod, string> = {
  cash: 'efectivo',
  debit: 'débito',
  wallet: 'billetera virtual',
  credit: 'crédito',
}

interface Props {
  payment: DebtPaymentToVoid
  onClose: () => void
  /** Tras anular: refrescar la caja y la lista. */
  onDone: () => void
}

function fieldClass(invalid: boolean): string {
  return [
    'w-full rounded-xl border bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none',
    invalid ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent',
  ].join(' ')
}

export default function DebtPaymentVoidModal({ payment, onClose, onDone }: Props) {
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const reasonRef = useRef<HTMLInputElement>(null)
  const atLimit = reason.length >= DEBT_CANCEL_REASON_MAX

  useEffect(() => { reasonRef.current?.focus() }, [])

  async function confirm() {
    if (reason.trim().length < DEBT_CANCEL_REASON_MIN) {
      setReasonError(`Escribí por qué (al menos ${DEBT_CANCEL_REASON_MIN} letras). Queda anotado.`)
      reasonRef.current?.focus()
      return
    }
    setBusy(true)
    const r = await window.hw.voidDebtPayment({ eventId: payment.eventId, reason: reason.trim() })
    setBusy(false)
    if (!r.ok) {
      setReasonError(r.error)
      reasonRef.current?.focus()
      return
    }
    showAppToast('Cobro anulado', 'warning')
    onDone()
  }

  function onEnter(e: KeyboardEvent) {
    if (e.key === 'Enter') void confirm()
  }

  const method = payment.paymentMethod ? METHOD_LABEL[payment.paymentMethod] : null
  const effect = payment.paymentMethod === 'cash'
    ? `Los ${formatARS(payment.amount)} vuelven a la deuda de ${payment.customerName} y la caja deja de contarlos.`
    : `Los ${formatARS(payment.amount)} vuelven a la deuda de ${payment.customerName}${method ? ` y dejan de contar como cobrados con ${method}` : ''}.`

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="sm"
      title="Anular cobro"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Volver</Button>
          <Button variant="danger" onClick={() => void confirm()} loading={busy}>Anular cobro</Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-muted" title={payment.customerName}>
            {payment.customerName} · {toLocalTime(payment.createdAt)}{method ? ` · ${method}` : ''}
          </span>
          <span className="shrink-0 tabular-nums text-ink">{formatARS(payment.amount)}</span>
        </div>
        <p className="leading-relaxed text-ink">{effect}</p>
        <div className="space-y-1.5">
          <label className="text-xs text-muted" htmlFor="debt-payment-void-reason">Motivo de la anulación</label>
          <input
            id="debt-payment-void-reason"
            ref={reasonRef}
            type="text"
            value={reason}
            onChange={e => { setReason(e.target.value); setReasonError(null) }}
            onKeyDown={onEnter}
            placeholder="Ej.: lo cargué dos veces"
            maxLength={DEBT_CANCEL_REASON_MAX}
            aria-describedby="debt-payment-void-count"
            className={fieldClass(Boolean(reasonError))}
            aria-invalid={Boolean(reasonError)}
          />
          <div className="flex items-start justify-between gap-3 text-xs">
            <p className="min-w-0 text-danger">{reasonError}</p>
            <p
              id="debt-payment-void-count"
              className={`shrink-0 tabular-nums ${atLimit ? 'text-danger' : 'text-subtle'}`}
              aria-live="polite"
            >
              {atLimit && 'Límite máximo de caracteres alcanzado · '}
              {reason.length}/{DEBT_CANCEL_REASON_MAX}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  )
}
