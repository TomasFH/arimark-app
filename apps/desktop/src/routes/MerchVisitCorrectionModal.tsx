/**
 * Corregir o anular una visita de proveedor ya confirmada, con su turno abierto.
 *
 * Corregir: se editan los renglones y lo pagado de esa mercadería.
 * Anular: la visita queda en $0, marcada, y vuelve lo pagado a la caja.
 * En los dos casos se pide un motivo y se muestra antes y después.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MERCH_INTAKE_NOTES_MAX,
  MERCH_VISIT_REVISION_REASON_MAX,
  MERCH_VISIT_REVISION_REASON_MIN,
  computeMerchVisitCorrection,
  merchSnapshotToFormLine,
  merchVisitReceiptItems,
  merchVisitTotal,
  visitLinesFromForm,
  type MerchVisitFormLine,
  type MerchVisitReceiptItem,
} from '@carniceria/shared'
import NumericInput from '../components/NumericInput'
import PaymentReceipt from '../components/PaymentReceipt'
import { Button, Modal } from '../components/ui'
import { formatARS } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import { usePurchaseMemory, useVisitCatalog } from '../lib/useVisitCatalog'
import { providerBalanceLabel } from '../lib/providerBalance'
import type { MerchandiseIntakeRow } from '../types/hw-api'
import ProviderVisitMerchBlock from './ProviderVisitMerchBlock'

export type MerchVisitCorrectionMode = 'correct' | 'void'

interface CorrectionReceipt {
  date: string
  totalBefore: number
  totalAfter: number
  /** Entregado por la mercadería después de corregir (pagado + de más). */
  handed: number
  /** Quedó debiendo de esta visita. */
  debtAmount: number
  oldDebtDelta: number
  cashDelta: number
  balanceBefore: number | null
  balanceAfter: number | null
  items: MerchVisitReceiptItem[]
}

/** Mismo verde que el comprobante de Gastos. */
const successNoticeClass =
  'border-line-strong bg-[color-mix(in_srgb,var(--success)_12%,transparent)]'

/**
 * Cómo quedó todo después de corregir o anular, con el mismo diseño que el
 * comprobante de Gastos: la visita, la caja y el saldo con el proveedor.
 */
function CorrectionReceiptModal({
  businessName,
  providerName,
  storeName,
  voided,
  receipt,
  onClose,
}: {
  businessName: string
  providerName: string
  storeName: string | null
  voided: boolean
  receipt: CorrectionReceipt
  onClose: () => void
}) {
  const after = receipt.balanceAfter
  const owes = after != null && after > 0
  const storeLabel = storeName ? `Saldo en ${storeName}` : 'Saldo de este local'
  return (
    <PaymentReceipt
      title={voided ? 'Comprobante de la anulación' : 'Comprobante de la corrección'}
      businessName={businessName || 'Nombre del negocio'}
      date={receipt.date}
      providerName={providerName}
      concept={voided ? 'Visita anulada' : 'Visita corregida'}
      items={receipt.items}
      onClose={onClose}
      resultClassName={owes ? 'border border-amber-500/30 bg-amber-500/10' : `border ${successNoticeClass}`}
      result={
        <>
          <p className={`text-xs font-semibold uppercase tracking-wide ${owes ? 'text-amber-700' : 'text-success'}`}>
            {storeLabel}
          </p>
          <p className={`mt-1 text-2xl font-bold ${owes ? 'text-amber-600' : 'text-success'}`}>
            {after == null ? 'Sin dato' : providerBalanceLabel(after)}
          </p>
          {receipt.balanceBefore != null && receipt.balanceBefore !== after && (
            <p className="mt-1 text-[11px] text-muted">Antes: {providerBalanceLabel(receipt.balanceBefore)}</p>
          )}
        </>
      }
    >
      <div className="space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted">Total de la visita</span>
          <span className="shrink-0 tabular-nums">
            <span className="text-subtle line-through">{formatARS(receipt.totalBefore)}</span>{' '}
            <span className="font-semibold text-ink">{voided ? 'Anulada' : formatARS(receipt.totalAfter)}</span>
          </span>
        </div>
        {!voided && (
          <div className="flex justify-between gap-2">
            <span className="text-muted">Entregado por la mercadería</span>
            <span className="font-semibold tabular-nums text-ink">{formatARS(receipt.handed)}</span>
          </div>
        )}
        {!voided && receipt.debtAmount > 0 && (
          <div className="flex justify-between gap-2">
            <span className="text-muted">Quedó debiendo de esta visita</span>
            <span className="font-semibold tabular-nums text-ink">{formatARS(receipt.debtAmount)}</span>
          </div>
        )}
        {receipt.oldDebtDelta !== 0 && (
          <div className="flex justify-between gap-2">
            <span className="text-muted">Pago de deuda anterior</span>
            <span className="font-semibold tabular-nums text-ink">
              {receipt.oldDebtDelta > 0 ? '+' : '−'} {formatARS(Math.abs(receipt.oldDebtDelta))}
            </span>
          </div>
        )}
        <div className="flex justify-between gap-2 border-t border-line pt-2">
          <span className="font-medium text-muted">Caja</span>
          <span className="min-w-0 text-right font-semibold text-ink">{cashLabel(receipt.cashDelta)}</span>
        </div>
      </div>
    </PaymentReceipt>
  )
}

interface Props {
  intakeId: string
  mode: MerchVisitCorrectionMode
  onClose: () => void
  /** Se llama después de guardar, para refrescar la caja y la lista. */
  onDone: () => void
}

/** Una visita del turno abierto puede haber quedado en la semana anterior (turno que cruza el lunes). */
async function findVisit(intakeId: string): Promise<MerchandiseIntakeRow | null> {
  for (const weekOffset of [0, -1]) {
    const r = await window.hw.listShiftMerch({ weekOffset })
    if (!r.ok) continue
    const row = r.data.find(visit => visit.id === intakeId)
    if (row) return row
  }
  return null
}

function cashLabel(delta: number): string {
  if (delta > 0) return `Salen ${formatARS(delta)} más de la caja`
  if (delta < 0) return `Vuelven ${formatARS(-delta)} a la caja`
  return 'La caja no cambia'
}

export default function MerchVisitCorrectionModal({ intakeId, mode, onClose, onDone }: Props) {
  const voiding = mode === 'void'
  const [visit, setVisit] = useState<MerchandiseIntakeRow | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [storeId, setStoreId] = useState('')
  const [lines, setLines] = useState<MerchVisitFormLine[]>([])
  const [paidRaw, setPaidRaw] = useState('')
  const [oldDebtRaw, setOldDebtRaw] = useState('')
  const [notes, setNotes] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Se tocó guardar con el motivo vacío: el campo se marca en rojo. */
  const [reasonMissing, setReasonMissing] = useState(false)
  const reasonRef = useRef<HTMLInputElement>(null)
  /** Saldo con el proveedor en este local antes de corregir. Null si no se pudo leer. */
  const [balanceBefore, setBalanceBefore] = useState<number | null>(null)
  /** Comprobante después de guardar: cómo quedó la visita, la caja y el saldo. */
  const [receipt, setReceipt] = useState<CorrectionReceipt | null>(null)
  const [businessName, setBusinessName] = useState('')
  const [storeName, setStoreName] = useState<string | null>(null)

  const catalog = useVisitCatalog(storeId)
  const memory = usePurchaseMemory(visit?.providerId ?? null)

  useEffect(() => {
    let alive = true
    void window.hw.getUserOpenShift().then(async r => {
      if (!alive || !r.ok || !r.data) return
      const id = r.data.storeId
      setStoreId(id)
      const stores = await window.hw.getStores()
      if (alive && stores.ok) setStoreName(stores.data.find(store => store.id === id)?.name ?? null)
    })
    void window.hw.getInitStatus().then(r => {
      if (alive && r.ok) setBusinessName(r.data.businessName)
    })
    void findVisit(intakeId).then(row => {
      if (!alive) return
      if (!row) {
        setLoadError('No se encontró la visita.')
        return
      }
      if (!row.canCorrect) {
        setLoadError('Esta visita ya no se puede corregir: su turno no es el que está abierto.')
        return
      }
      setVisit(row)
      if (row.providerId) {
        void window.hw.getProviderDebt({ providerId: row.providerId }).then(debt => {
          if (alive && debt.ok) setBalanceBefore(debt.data?.balance ?? 0)
        })
      }
      setLines(row.lines.map(merchSnapshotToFormLine))
      setPaidRaw(formatNumericInputValue(String(row.paidAmount + row.overpaidAmount)))
      setOldDebtRaw(row.oldDebtPaid > 0 ? formatNumericInputValue(String(row.oldDebtPaid)) : '')
      setNotes(row.notes ?? '')
    })
    return () => { alive = false }
  }, [intakeId])

  const beforeTotal = visit ? merchVisitTotal(visit.lines) : 0
  const resolved = useMemo(() => (voiding ? null : visitLinesFromForm(lines)), [voiding, lines])
  const newTotal = voiding ? 0 : (resolved?.ok ? resolved.total : null)
  const newPaid = voiding ? 0 : parseNumericInput(paidRaw)
  // Vacío es cero. Repartido entre locales o al anular, no cambia.
  const oldDebtEditable = !voiding && !!visit && !visit.oldDebtSplit
  const newOldDebtPaid = oldDebtEditable ? (parseNumericInput(oldDebtRaw) ?? 0) : undefined
  const correction = visit && newTotal != null && newPaid != null
    ? computeMerchVisitCorrection({
      before: {
        paidAmount: visit.paidAmount,
        debtAmount: visit.debtAmount,
        overpaidAmount: visit.overpaidAmount,
        oldDebtPaid: visit.oldDebtPaid,
        paymentChannel: visit.paymentChannel,
      },
      newTotal,
      newPaid,
      newOldDebtPaid,
    })
    : null
  const reasonOk = reason.trim().length >= MERCH_VISIT_REVISION_REASON_MIN
  const formError = !voiding && resolved && !resolved.ok ? resolved.error : null
  const amountError = correction && !correction.ok ? correction.error : null
  const canSave = !!visit && !!correction?.ok && !saving

  async function save() {
    if (!visit || !canSave) return
    if (!reasonOk) {
      setReasonMissing(true)
      reasonRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    const r = await window.hw.correctMerchVisit({
      intakeId: visit.id,
      reason: reason.trim(),
      void: voiding,
      lines: !voiding && resolved?.ok ? resolved.drafts : [],
      paidAmount: voiding ? 0 : (newPaid ?? 0),
      ...(newOldDebtPaid !== undefined ? { paysOldDebt: newOldDebtPaid } : {}),
      ...(voiding ? {} : { notes }),
    })
    if (!r.ok) {
      setSaving(false)
      setError(r.error ?? 'No se pudo guardar.')
      return
    }
    let balanceAfter: number | null = null
    if (visit.providerId) {
      const debt = await window.hw.getProviderDebt({ providerId: visit.providerId })
      if (debt.ok) balanceAfter = debt.data?.balance ?? 0
    }
    setSaving(false)
    setReceipt({
      date: new Date().toISOString(),
      totalBefore: beforeTotal,
      totalAfter: newTotal ?? 0,
      handed: r.data.paidAmount + r.data.overpaidAmount,
      debtAmount: r.data.debtAmount,
      oldDebtDelta: r.data.oldDebtDelta,
      cashDelta: r.data.cashDelta,
      balanceBefore,
      balanceAfter,
      items: !voiding && resolved?.ok ? merchVisitReceiptItems(resolved.drafts) : [],
    })
  }

  const title = voiding ? 'Anular visita' : 'Corregir visita'
  const providerName = visit?.providerName ?? 'Proveedor'

  if (receipt) {
    return (
      <CorrectionReceiptModal
        businessName={businessName}
        providerName={providerName}
        storeName={storeName}
        voided={voiding}
        receipt={receipt}
        onClose={onDone}
      />
    )
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      closeOnOverlay={!saving}
      size={voiding ? 'md' : 'xl'}
      title={title}
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={saving}>
            Volver
          </Button>
          <Button
            variant={voiding ? 'danger' : 'primary'}
            loading={saving}
            disabled={!canSave}
            onClick={() => void save()}
          >
            {voiding ? 'Anular visita' : 'Guardar corrección'}
          </Button>
        </>
      }
    >
      {loadError && <p className="text-sm text-danger">{loadError}</p>}
      {!loadError && !visit && <p className="text-sm text-muted">Cargando la visita…</p>}
      {visit && (
        <div className="space-y-4">
          <p className="min-w-0 truncate text-sm text-ink" title={providerName}>
            {providerName}
          </p>

          {voiding ? (
            <p className="text-sm text-muted">
              La visita queda en $0 y se sigue viendo, marcada como anulada. Se guarda cómo era.
            </p>
          ) : (
            <>
              <ProviderVisitMerchBlock
                products={catalog}
                memory={memory}
                lines={lines}
                onChange={setLines}
                invalid={!!formError}
              />
              <div>
                <label htmlFor="correction-paid" className="mb-1 block text-xs text-muted">
                  Entregado por esta mercadería
                </label>
                <NumericInput
                  id="correction-paid"
                  value={paidRaw}
                  onChange={setPaidRaw}
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-line-accent focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-subtle">
                  {visit.paymentChannel === 'digital'
                    ? 'Se pagó por digital: no mueve la caja.'
                    : 'Si es más que el total, lo de más queda a favor con el proveedor.'}
                </p>
              </div>
              <div>
                <label htmlFor="correction-old-debt" className="mb-1 block text-xs text-muted">
                  Pago de deuda anterior
                </label>
                <NumericInput
                  id="correction-old-debt"
                  value={oldDebtRaw}
                  onChange={setOldDebtRaw}
                  disabled={!oldDebtEditable || saving}
                  placeholder="0"
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none disabled:opacity-60"
                />
                <p className="mt-1 text-[11px] text-subtle">
                  {visit.oldDebtSplit
                    ? 'Se repartió entre los dos locales: para cambiarlo, anulá la visita y cargala de nuevo.'
                    : 'Lo que se le pagó de deuda de visitas anteriores, en este mismo gasto.'}
                </p>
              </div>
              <div>
                <label htmlFor="correction-notes" className="mb-1 block text-xs text-muted">Observaciones</label>
                <input
                  id="correction-notes"
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  maxLength={MERCH_INTAKE_NOTES_MAX}
                  disabled={saving}
                  placeholder="Observaciones…"
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
                />
              </div>
            </>
          )}

          <div className="space-y-1 rounded-xl border border-line bg-raised px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Total de la visita</span>
              <span className="tabular-nums text-ink">
                {formatARS(beforeTotal)} → {newTotal != null ? formatARS(newTotal) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Quedó debiendo</span>
              <span className="tabular-nums text-ink">
                {formatARS(visit.debtAmount)} → {correction?.ok ? formatARS(correction.debtAmount) : '—'}
              </span>
            </div>
            {correction?.ok && (correction.overpaidAmount > 0 || visit.overpaidAmount > 0) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Queda a favor</span>
                <span className="tabular-nums text-success">
                  {formatARS(visit.overpaidAmount)} → {formatARS(correction.overpaidAmount)}
                </span>
              </div>
            )}
            <p className="text-xs text-muted">
              {correction?.ok ? cashLabel(correction.cashDelta) : ' '}
            </p>
            {correction?.ok && correction.oldDebtDelta !== 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Pago de deuda anterior</span>
                <span className="tabular-nums text-ink">
                  {formatARS(visit.oldDebtPaid)} → {formatARS(visit.oldDebtPaid + correction.oldDebtDelta)}
                </span>
              </div>
            )}
            {voiding && visit.oldDebtPaid > 0 && (
              <p className="text-[11px] text-subtle">El pago de deuda anterior de esta visita queda como está.</p>
            )}
          </div>

          <div>
            <label htmlFor="correction-reason" className="mb-1 block text-xs text-muted">
              Motivo <span className="text-danger">(obligatorio)</span>
            </label>
            <input
              id="correction-reason"
              ref={reasonRef}
              type="text"
              value={reason}
              onChange={e => {
                setReason(e.target.value)
                if (reasonMissing) setReasonMissing(false)
              }}
              maxLength={MERCH_VISIT_REVISION_REASON_MAX}
              disabled={saving}
              aria-invalid={reasonMissing}
              placeholder={voiding ? 'ej. se cargó dos veces' : 'ej. se cargó mal el peso'}
              className={`w-full rounded-lg border bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none ${
                reasonMissing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'
              }`}
            />
            <p className={`mt-1 text-[11px] ${reasonMissing ? 'text-danger' : 'text-subtle'}`}>
              {voiding ? 'Contá por qué se anula la visita.' : 'Contá por qué se corrige la visita.'}
            </p>
          </div>

          {(formError || amountError || error) && (
            <p className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error ?? amountError ?? formError}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
