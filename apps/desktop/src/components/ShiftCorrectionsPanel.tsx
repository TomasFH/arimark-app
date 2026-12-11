/**
 * Correcciones de un turno cerrado (B3), dentro del detalle del historial.
 *
 * Las acciones no tienen bloque propio: se piden desde cada pestaña (una venta,
 * un gasto, una visita). Acá quedan la lista de lo corregido, que solo aparece
 * si hubo algo, y la ventana que pide los datos y el motivo.
 * La ficha sellada no cambia: cada corrección queda anotada aparte.
 */
import { useEffect, useRef, useState } from 'react'
import {
  SHIFT_REVISION_LABELS,
  SHIFT_REVISION_REASON_MAX,
  isShiftRevisionReasonValid,
  type ShiftRevisionView,
} from '@carniceria/shared'
import NumericInput from './NumericInput'
import { Button, CollapseReveal, Modal } from './ui'
import { parseNumericInput } from '../lib/numericInput'
import type { ClosedSaleMethod } from '../types/hw-api'

export type ShiftCorrectionAction = 'void_sale' | 'add_sale' | 'add_expense' | 'void_expense' | 'correct_inject' | 'sale_method'

type SaleMethod = ClosedSaleMethod

/** «No sé» = «Sin saber el medio»: suma en lo vendido, no en el efectivo ni en lo digital. */
const SALE_METHODS: Array<{ value: SaleMethod; label: string }> = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'debit', label: 'Débito' },
  { value: 'wallet', label: 'Billetera' },
  { value: 'credit', label: 'Crédito' },
  { value: 'unknown', label: 'No sé' },
]

const METHOD_HINT = 'Revisá el posnet (débito, crédito, QR) y las transferencias. Si no está ahí, seguramente fue efectivo.'

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
}

/**
 * Lo que se corrigió en el turno: qué, quién, cuándo, antes y después, motivo.
 * Cerrado de entrada, y no se muestra si no hubo correcciones.
 */
export function ShiftRevisionsCard({ shiftId, version }: { shiftId: string; version: number }) {
  const [revisions, setRevisions] = useState<ShiftRevisionView[]>([])
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    void window.hw.listShiftRevisions({ shiftId }).then(r => {
      if (alive && r.ok) setRevisions(r.data)
    })
    return () => { alive = false }
  }, [shiftId, version])

  if (revisions.length === 0) return null

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">Correcciones ({revisions.length})</span>
        <svg
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden
        >
          <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <CollapseReveal open={open}>
        <ul className="space-y-2 border-t border-line px-4 py-3">
          {revisions.map(revision => {
            const summary = `${SHIFT_REVISION_LABELS[revision.kind]} · ${revision.createdByName ?? 'Usuario desconocido'} · ${whenLabel(revision.createdAt)}`
            const change = [revision.before, revision.after].filter(Boolean).join(' → ')
            return (
              <li key={revision.id} className="min-w-0 space-y-0.5 text-xs">
                <p className="truncate font-medium text-ink" title={summary}>{summary}</p>
                {change && <p className="truncate text-muted" title={change}>{change}</p>}
                <p className="truncate text-muted" title={revision.reason}>Motivo: {revision.reason}</p>
              </li>
            )
          })}
        </ul>
      </CollapseReveal>
    </div>
  )
}

const TITLES: Record<ShiftCorrectionAction, string> = {
  void_sale: 'Anular venta',
  add_sale: 'Agregar venta olvidada',
  add_expense: 'Agregar gasto olvidado',
  void_expense: 'Anular gasto',
  correct_inject: 'Corregir importe del ingreso',
  sale_method: 'Cambiar la forma de pago',
}

const CONFIRM: Record<ShiftCorrectionAction, string> = {
  void_sale: 'Anular venta',
  add_sale: 'Agregar venta',
  add_expense: 'Agregar gasto',
  void_expense: 'Anular gasto',
  correct_inject: 'Guardar importe',
  sale_method: 'Cambiar forma de pago',
}

const FIELD = 'w-full rounded-lg border bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none'

function fieldClass(missing: boolean): string {
  return `${FIELD} ${missing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'}`
}

type Field = 'concept' | 'amount' | 'method' | 'reason'

/**
 * Ventana de una corrección. Anular recibe la venta o el gasto ya elegido.
 * Lo obligatorio se marca y, si falta, se lleva el foco ahí.
 */
export function ShiftCorrectionModal({
  action,
  shiftId,
  target,
  initialAmount,
  initialReason,
  currentMethod,
  onClose,
  onDone,
}: {
  action: ShiftCorrectionAction
  shiftId: string
  /** Lo que se anula o se cambia: id y cómo se lee. */
  target?: { id: string; label: string }
  /** Venta olvidada desde el control de talones: el monto del talón ya puesto. */
  initialAmount?: number
  initialReason?: string
  /** Cambiar la forma de pago: la que tiene hoy. */
  currentMethod?: SaleMethod
  onClose: () => void
  onDone: () => void
}) {
  const adding = action === 'add_sale' || action === 'add_expense'
  const correcting = action === 'correct_inject'
  const asksAmount = adding || correcting
  const [concept, setConcept] = useState('')
  const [amountRaw, setAmountRaw] = useState(
    initialAmount != null && initialAmount > 0 ? Math.round(initialAmount).toLocaleString('es-AR') : '',
  )
  /** Null = sin elegir: la venta olvidada va a «Sin saber el medio». */
  const [method, setMethod] = useState<SaleMethod | null>(null)
  const [reason, setReason] = useState(initialReason ?? '')
  const changingMethod = action === 'sale_method'
  const [missing, setMissing] = useState<Field | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const conceptRef = useRef<HTMLInputElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)
  const methodRef = useRef<HTMLButtonElement>(null)

  function fail(field: Field) {
    setMissing(field)
    const ref = field === 'concept' ? conceptRef : field === 'amount' ? amountRef : field === 'method' ? methodRef : reasonRef
    ref.current?.focus()
  }

  async function save() {
    const amount = parseNumericInput(amountRaw)
    if (action === 'add_expense' && !concept.trim()) return fail('concept')
    if (asksAmount && (amount == null || amount <= 0)) return fail('amount')
    if (changingMethod && (method == null || method === currentMethod)) return fail('method')
    if (!isShiftRevisionReasonValid(reason)) return fail('reason')
    if (!adding && !target) return
    setSaving(true)
    setError(null)
    const why = reason.trim()
    const r = action === 'void_sale'
      ? await window.hw.voidClosedShiftSale({ shiftId, saleId: target!.id, reason: why })
      : action === 'void_expense'
        ? await window.hw.voidClosedShiftExpense({ shiftId, expenseId: target!.id, reason: why })
        : action === 'correct_inject'
          ? await window.hw.correctClosedShiftInject({ shiftId, expenseId: target!.id, amount: Math.round(amount ?? 0), reason: why })
        : action === 'sale_method'
          ? await window.hw.changeClosedShiftSaleMethod({ shiftId, saleId: target!.id, method: method!, reason: why })
        : action === 'add_sale'
          ? await window.hw.addClosedShiftSale({ shiftId, amount: amount ?? 0, method: method ?? undefined, reason: why })
          : await window.hw.addClosedShiftExpense({ shiftId, concept: concept.trim(), amount: amount ?? 0, reason: why })
    setSaving(false)
    if (!r.ok) {
      setError(r.error ?? 'No se pudo guardar.')
      return
    }
    onDone()
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      closeOnOverlay={!saving}
      size="md"
      title={TITLES[action]}
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={saving}>Volver</Button>
          <Button variant={asksAmount || changingMethod ? 'primary' : 'danger'} loading={saving} onClick={() => void save()}>
            {CONFIRM[action]}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {target && (
          <p className="min-w-0 truncate rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink" title={target.label}>
            {target.label}
          </p>
        )}
        <p className="text-xs text-muted">
          El cierre de ese turno no cambia: la corrección queda anotada aparte, con tu nombre y el motivo.
          {action === 'void_sale' && ' Si era un fiado, el cliente deja de deberlo (salvo que ya se haya cancelado en Fiados). Si era a cuenta de proveedor, la deuda con el proveedor vuelve.'}
          {action === 'add_sale' && ' Es un ticket que no se cargó: entra con la hora del cierre del turno.'}
          {correcting && ' El ingreso de antes queda tachado y se suma uno nuevo con el importe correcto.'}
        </p>

        {action === 'add_expense' && (
          <div>
            <label htmlFor="correction-concept" className="mb-1 block text-xs text-muted">
              Qué se pagó <span className="text-danger">(obligatorio)</span>
            </label>
            <input
              id="correction-concept"
              ref={conceptRef}
              type="text"
              value={concept}
              onChange={e => { setConcept(e.target.value); if (missing === 'concept') setMissing(null) }}
              maxLength={80}
              disabled={saving}
              aria-invalid={missing === 'concept'}
              placeholder="ej. supermercado"
              className={fieldClass(missing === 'concept')}
            />
          </div>
        )}

        {asksAmount && (
          <div>
            <label htmlFor="correction-amount" className="mb-1 block text-xs text-muted">
              {action === 'add_sale' ? 'Total del ticket' : correcting ? 'Importe correcto' : 'Monto'} <span className="text-danger">(obligatorio)</span>
            </label>
            <NumericInput
              id="correction-amount"
              ref={amountRef}
              value={amountRaw}
              onChange={value => { setAmountRaw(value); if (missing === 'amount') setMissing(null) }}
              disabled={saving}
              aria-invalid={missing === 'amount'}
              className={fieldClass(missing === 'amount')}
            />
            {missing === 'amount' && (
              <p className="mt-1 text-[11px] text-danger">
                {action === 'add_sale' ? 'Escribí el total del ticket.' : correcting ? 'Escribí el importe que entró de verdad. Si no entró nada, usá «Anular ingreso».' : 'Escribí cuánto se pagó.'}
              </p>
            )}
          </div>
        )}

        {(action === 'add_sale' || changingMethod) && (
          <fieldset>
            <legend className="mb-1 block text-xs text-muted">
              Cómo se cobró{' '}
              {changingMethod
                ? <span className="text-danger">(obligatorio)</span>
                : <span className="text-subtle">(si no lo sabés, dejalo sin elegir)</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
              {SALE_METHODS.map((option, index) => (
                <button
                  key={option.value}
                  ref={index === 0 ? methodRef : undefined}
                  type="button"
                  aria-pressed={method === option.value}
                  onClick={() => {
                    // Tocar el elegido de nuevo lo deja sin elegir.
                    setMethod(current => (current === option.value && !changingMethod ? null : option.value))
                    if (missing === 'method') setMissing(null)
                  }}
                  disabled={saving || option.value === currentMethod}
                  className={`rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40 ${
                    method === option.value
                      ? 'border-line-accent bg-accent-soft text-ink'
                      : missing === 'method' ? 'border-danger text-muted hover:bg-hover' : 'border-line text-muted hover:bg-hover'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className={`mt-1 text-[11px] ${missing === 'method' ? 'text-danger' : 'text-subtle'}`}>
              {missing === 'method' ? 'Elegí la forma de pago nueva. ' : ''}{METHOD_HINT}
            </p>
            {action === 'add_sale' && (method == null || method === 'unknown') && (
              <p className="mt-1 text-[11px] text-muted">
                Sin elegir, la venta queda en «Sin saber el medio»: suma en lo vendido, pero no en el efectivo esperado ni en lo digital. Si después aparece, se puede cambiar.
              </p>
            )}
          </fieldset>
        )}

        <div>
          <label htmlFor="correction-reason-shift" className="mb-1 block text-xs text-muted">
            Motivo <span className="text-danger">(obligatorio)</span>
          </label>
          <input
            id="correction-reason-shift"
            ref={reasonRef}
            type="text"
            value={reason}
            onChange={e => { setReason(e.target.value); if (missing === 'reason') setMissing(null) }}
            maxLength={SHIFT_REVISION_REASON_MAX}
            disabled={saving}
            aria-invalid={missing === 'reason'}
            placeholder={adding ? 'ej. se olvidó de cargarlo' : 'ej. se cobró dos veces'}
            className={fieldClass(missing === 'reason')}
          />
          <p className={`mt-1 text-[11px] ${missing === 'reason' ? 'text-danger' : 'text-subtle'}`}>
            Contá por qué se corrige.
          </p>
        </div>

        {error && <p className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  )
}
