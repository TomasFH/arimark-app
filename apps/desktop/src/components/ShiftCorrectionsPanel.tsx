/**
 * Correcciones de un turno cerrado (B3), dentro del detalle del historial.
 *
 * Lista lo corregido (qué, quién, cuándo, motivo, antes y después) y, si el turno
 * se puede corregir, ofrece anular una venta, agregar un gasto olvidado o anular
 * un gasto. Un gasto de visita se corrige o anula desde la visita.
 * La ficha sellada no cambia: cada corrección queda anotada aparte.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  SHIFT_REVISION_LABELS,
  SHIFT_REVISION_REASON_MAX,
  isShiftRevisionReasonValid,
  type ShiftRevisionView,
} from '@carniceria/shared'
import NumericInput from './NumericInput'
import { Button, Modal } from './ui'
import { formatARS } from '../lib/datetime'
import { parseNumericInput } from '../lib/numericInput'
import { PAYMENT_LABELS } from '../lib/paymentMethod'
import MerchVisitCorrectionModal, { type MerchVisitCorrectionMode } from '../routes/MerchVisitCorrectionModal'
import type { HistoryExpenseRow, HistorySaleRow } from '../types/hw-api'

type Action = 'void_sale' | 'add_expense' | 'void_expense'

interface Props {
  shiftId: string
  sales: HistorySaleRow[]
  expenses: HistoryExpenseRow[]
  /** El turno está cerrado y dentro de esta semana o la anterior. */
  canCorrect: boolean
  /** Se llama después de corregir, para volver a leer el detalle. */
  onChanged: () => void
}

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

function saleLabel(sale: HistorySaleRow): string {
  const methods = [...new Set(sale.paymentMethods)].map(method => PAYMENT_LABELS[method]).join(' + ') || 'Fiado'
  return `${timeLabel(sale.createdAt)} · ${formatARS(sale.total)} · ${methods}`
}

function expenseLabel(expense: HistoryExpenseRow): string {
  return `${timeLabel(expense.createdAt)} · ${expense.provider ?? expense.concept ?? 'Gasto'} · ${formatARS(expense.amount)}`
}

export default function ShiftCorrectionsPanel({ shiftId, sales, expenses, canCorrect, onChanged }: Props) {
  const [revisions, setRevisions] = useState<ShiftRevisionView[]>([])
  const [action, setAction] = useState<Action | null>(null)
  const [visit, setVisit] = useState<{ intakeId: string; mode: MerchVisitCorrectionMode } | null>(null)

  const load = useCallback(() => {
    void window.hw.listShiftRevisions({ shiftId }).then(r => {
      if (r.ok) setRevisions(r.data)
    })
  }, [shiftId])

  useEffect(() => { load() }, [load])

  function done() {
    setAction(null)
    setVisit(null)
    load()
    onChanged()
  }

  if (revisions.length === 0 && !canCorrect) return null

  const openSales = sales.filter(sale => sale.status === 'confirmed')
  const openExpenses = expenses.filter(expense => !expense.voidedAt && !expense.intakeId)
  const visitExpenses = expenses.filter(expense => !expense.voidedAt && expense.intakeId)

  return (
    <section className="space-y-3 rounded-xl border border-line bg-panel p-3">
      <h3 className="text-sm font-semibold text-ink">Correcciones</h3>

      {revisions.length === 0 ? (
        <p className="text-xs text-muted">Este turno no tiene correcciones.</p>
      ) : (
        <ul className="space-y-2">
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
      )}

      {canCorrect && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button size="sm" variant="secondary" onClick={() => setAction('void_sale')} disabled={openSales.length === 0}>
            Anular una venta
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAction('add_expense')}>
            Agregar gasto olvidado
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAction('void_expense')} disabled={openExpenses.length === 0}>
            Anular un gasto
          </Button>
        </div>
      )}

      {canCorrect && visitExpenses.length > 0 && (
        <div className="space-y-1 border-t border-line pt-3">
          <p className="text-xs text-muted">Visitas de proveedor de este turno</p>
          {visitExpenses.map(expense => (
            <div key={expense.id} className="flex min-w-0 items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-ink" title={expenseLabel(expense)}>{expenseLabel(expense)}</span>
              <button
                type="button"
                className="shrink-0 rounded-md border border-line px-2 py-1 text-ink hover:bg-hover"
                onClick={() => setVisit({ intakeId: expense.intakeId!, mode: 'correct' })}
              >
                Corregir visita
              </button>
              <button
                type="button"
                className="shrink-0 rounded-md border border-danger/30 px-2 py-1 text-danger hover:bg-hover"
                onClick={() => setVisit({ intakeId: expense.intakeId!, mode: 'void' })}
              >
                Anular visita
              </button>
            </div>
          ))}
        </div>
      )}

      {action && (
        <ShiftCorrectionModal
          action={action}
          shiftId={shiftId}
          sales={openSales}
          expenses={openExpenses}
          onClose={() => setAction(null)}
          onDone={done}
        />
      )}
      {visit && (
        <MerchVisitCorrectionModal
          intakeId={visit.intakeId}
          mode={visit.mode}
          onClose={() => setVisit(null)}
          onDone={done}
        />
      )}
    </section>
  )
}

const TITLES: Record<Action, string> = {
  void_sale: 'Anular una venta',
  add_expense: 'Agregar gasto olvidado',
  void_expense: 'Anular un gasto',
}

const FIELD = 'w-full rounded-lg border bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none'

function fieldClass(missing: boolean): string {
  return `${FIELD} ${missing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'}`
}

/** Ventana de una corrección. Lo obligatorio se marca y, si falta, se lleva el foco ahí. */
export function ShiftCorrectionModal({
  action,
  shiftId,
  sales,
  expenses,
  onClose,
  onDone,
}: {
  action: Action
  shiftId: string
  sales: HistorySaleRow[]
  expenses: HistoryExpenseRow[]
  onClose: () => void
  onDone: () => void
}) {
  const [pickedId, setPickedId] = useState('')
  const [concept, setConcept] = useState('')
  const [amountRaw, setAmountRaw] = useState('')
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState<'pick' | 'concept' | 'amount' | 'reason' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pickRef = useRef<HTMLSelectElement>(null)
  const conceptRef = useRef<HTMLInputElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)

  function fail(field: 'pick' | 'concept' | 'amount' | 'reason') {
    setMissing(field)
    const ref = field === 'pick' ? pickRef : field === 'concept' ? conceptRef : field === 'amount' ? amountRef : reasonRef
    ref.current?.focus()
  }

  async function save() {
    if (action !== 'add_expense' && !pickedId) return fail('pick')
    const amount = parseNumericInput(amountRaw)
    if (action === 'add_expense' && !concept.trim()) return fail('concept')
    if (action === 'add_expense' && (amount == null || amount <= 0)) return fail('amount')
    if (!isShiftRevisionReasonValid(reason)) return fail('reason')
    setSaving(true)
    setError(null)
    const why = reason.trim()
    const r = action === 'void_sale'
      ? await window.hw.voidClosedShiftSale({ shiftId, saleId: pickedId, reason: why })
      : action === 'void_expense'
        ? await window.hw.voidClosedShiftExpense({ shiftId, expenseId: pickedId, reason: why })
        : await window.hw.addClosedShiftExpense({ shiftId, concept: concept.trim(), amount: amount ?? 0, reason: why })
    setSaving(false)
    if (!r.ok) {
      setError(r.error ?? 'No se pudo guardar.')
      return
    }
    onDone()
  }

  const options = action === 'void_sale'
    ? sales.map(sale => ({ id: sale.id, label: saleLabel(sale) }))
    : expenses.map(expense => ({ id: expense.id, label: expenseLabel(expense) }))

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
          <Button variant={action === 'add_expense' ? 'primary' : 'danger'} loading={saving} onClick={() => void save()}>
            {action === 'add_expense' ? 'Agregar gasto' : 'Anular'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-muted">
          El cierre de ese turno no cambia: la corrección queda anotada aparte, con tu nombre y el motivo.
          {action === 'void_sale' && ' Si era un fiado, el cliente deja de deberlo (salvo que ya se haya cancelado en Fiados). Si era a cuenta de proveedor, la deuda con el proveedor vuelve.'}
        </p>

        {action !== 'add_expense' && (
          <div>
            <label htmlFor="correction-pick" className="mb-1 block text-xs text-muted">
              {action === 'void_sale' ? 'Venta' : 'Gasto'} <span className="text-danger">(obligatorio)</span>
            </label>
            <select
              id="correction-pick"
              ref={pickRef}
              value={pickedId}
              onChange={e => { setPickedId(e.target.value); if (missing === 'pick') setMissing(null) }}
              disabled={saving}
              aria-invalid={missing === 'pick'}
              className={fieldClass(missing === 'pick')}
            >
              <option value="">Elegí…</option>
              {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            {missing === 'pick' && (
              <p className="mt-1 text-[11px] text-danger">Elegí cuál se anula.</p>
            )}
          </div>
        )}

        {action === 'add_expense' && (
          <>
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
            <div>
              <label htmlFor="correction-amount" className="mb-1 block text-xs text-muted">
                Monto <span className="text-danger">(obligatorio)</span>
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
              {missing === 'amount' && <p className="mt-1 text-[11px] text-danger">Escribí cuánto se pagó.</p>}
            </div>
          </>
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
            placeholder="ej. se cobró dos veces"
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
