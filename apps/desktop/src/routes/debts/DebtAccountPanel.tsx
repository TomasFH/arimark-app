/**
 * Ficha de una cuenta de Fiados: saldo, acciones y movimientos en columnas.
 * Los movimientos son los que tiene esta PC. Los más viejos se piden a la nube
 * solo si el admin los pide, de a una página.
 */
import { useState } from 'react'
import {
  civilDayFromStoredDue,
  customerDueState,
  dueRelativeLabel,
  type CustomerHistoryMove,
} from '@carniceria/shared'
import { formatARS, formatYmd } from '../../lib/datetime'
import { hasCredit, olderMoves, owes } from '../../lib/debtsBoard'
import { ActionMenu, Button } from '../../components/ui'
import UnconfirmedBalanceNotice from '../../components/UnconfirmedBalanceNotice'
import type { CustomerDebtSummary, DebtEventRow } from '../../types/hw-api'

/** Un movimiento viejo de una cajera que esta PC no conoce. */
const UNKNOWN_AUTHOR = 'Usuario desconocido'

const EVENT_LABELS: Record<string, string> = {
  created: 'Deuda registrada',
  debt: 'Deuda registrada',
  partial_payment: 'Pago parcial',
  paid: 'Pago total',
  cancelled: 'Deuda cancelada',
  reopened: 'Cobro anulado',
}

const PAYMENT_METHOD_LABELS: Record<NonNullable<DebtEventRow['paymentMethod']>, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera virtual',
  credit: 'Crédito',
}

function when(iso: string): { day: string; time: string } {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return { day: '', time: '' }
  const date = new Date(time)
  return {
    day: date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }),
    time: date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
  }
}

/** El signo dice si la deuda subió (+) o bajó (−). */
function Amount({ amount }: { amount: number }) {
  if (amount === 0) return <span className="font-mono text-sm tabular-nums text-subtle">{formatARS(0)}</span>
  return (
    <span className={`font-mono text-sm tabular-nums ${amount > 0 ? 'text-ink' : 'text-success-ink'}`}>
      {amount > 0 ? '+' : '−'}{formatARS(Math.abs(amount))}
    </span>
  )
}

function MoveRow({
  createdAt,
  label,
  detail,
  amount,
  muted = false,
}: {
  createdAt: string | null
  label: string
  detail: string[]
  amount: number
  muted?: boolean
}) {
  const stamp = createdAt ? when(createdAt) : null
  const detailText = detail.filter(Boolean).join(' · ')
  return (
    <tr className="align-top">
      <td className="border-b border-line py-2.5 pl-6 pr-3 text-xs tabular-nums text-muted">
        {stamp && (
          <>
            <span className="block text-ink">{stamp.day}</span>
            <span className="block">{stamp.time}</span>
          </>
        )}
      </td>
      <td className="border-b border-line px-3 py-2.5">
        <span className={`block text-sm ${muted ? 'text-muted' : 'text-ink'}`}>{label}</span>
        {detailText && <span className="mt-0.5 block break-words text-xs text-muted">{detailText}</span>}
      </td>
      <td className="border-b border-line py-2.5 pl-3 pr-6 text-right">
        <Amount amount={amount} />
      </td>
    </tr>
  )
}

interface OlderState {
  moves: CustomerHistoryMove[]
  hasMore: boolean
  loading: boolean
  error: string | null
  asked: boolean
}

export function DebtAccountPanel({
  account,
  showStore,
  canReadOlder,
  onPayment,
  onCancel,
}: {
  account: CustomerDebtSummary
  showStore: boolean
  /** Solo el admin puede pedir a la nube los movimientos más viejos. */
  canReadOlder: boolean
  onPayment: () => void
  onCancel: () => void
}) {
  const [older, setOlder] = useState<OlderState>({ moves: [], hasMore: false, loading: false, error: null, asked: false })

  const now = new Date()
  const due = customerDueState({
    events: account.events,
    openingBalance: account.openingBalance,
    balance: account.balance,
    now,
  })
  const events = [...account.events].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const localIds = new Set(events.map(event => event.id))
  const extra = olderMoves(localIds, older.moves)

  async function loadOlder(more: boolean) {
    const read = window.hw.getCustomerDebtHistory
    if (!read) return
    setOlder(prev => ({ ...prev, loading: true, error: null, asked: true }))
    try {
      const result = await read({ customerId: account.customerId, storeId: account.storeId, more })
      if (!result.ok) {
        setOlder(prev => ({ ...prev, loading: false, error: result.error ?? 'No se pudieron leer los movimientos.' }))
        return
      }
      setOlder(prev => ({
        moves: more ? [...prev.moves, ...result.data.moves] : result.data.moves,
        hasMore: result.data.hasMore,
        loading: false,
        error: null,
        asked: true,
      }))
    } catch {
      setOlder(prev => ({ ...prev, loading: false, error: 'No se pudieron leer los movimientos.' }))
    }
  }

  const status = owes(account) ? 'debe' : hasCredit(account) ? 'saldo a favor' : 'al día'
  const meta = [showStore ? account.storeName : null, account.customerPhone, account.customerDni ? `DNI ${account.customerDni}` : null]
    .filter(Boolean)
    .join(' · ')
  const empty = events.length === 0 && account.openingBalance === 0

  return (
    <section aria-label={`Cuenta de ${account.customerName}`} className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line px-6 pb-4 pt-5">
        <div className="flex min-w-0 items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-ink" title={account.customerName}>{account.customerName}</h2>
            {meta && <p className="mt-0.5 truncate text-xs text-muted" title={meta}>{meta}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p
              className={`font-mono text-2xl font-semibold tabular-nums ${
                hasCredit(account) ? 'text-success-ink' : owes(account) ? 'text-ink' : 'text-subtle'
              }`}
            >
              {formatARS(Math.abs(account.balance))}
            </p>
            <p className="text-xs text-muted">{status}</p>
          </div>
        </div>
        {due.nextDueDay && (
          <p className={`mt-2 text-xs ${due.overdue ? 'text-danger' : 'text-muted'}`}>
            {due.overdue ? 'Vencida. ' : ''}Fecha acordada: {formatYmd(due.nextDueDay)}
          </p>
        )}
        {account.confirmed === false && <UnconfirmedBalanceNotice className="mt-2" />}
        {owes(account) && (
          <div className="mt-4 flex items-center gap-2">
            <Button size="sm" onClick={onPayment}>Registrar pago</Button>
            <ActionMenu items={[{ id: 'cancel', label: 'Cancelar deuda', danger: true, onSelect: onCancel }]} />
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {empty && !older.asked ? (
          <p className="px-6 py-8 text-sm text-muted">
            Sin movimientos en esta PC.
          </p>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col className="w-[calc(6.5rem*var(--letter))]" />
              <col />
              <col className="w-[calc(9rem*var(--letter))]" />
            </colgroup>
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="sticky top-0 border-b border-line bg-panel py-2 pl-6 pr-3 font-medium">Fecha</th>
                <th scope="col" className="sticky top-0 border-b border-line bg-panel px-3 py-2 font-medium">Movimiento</th>
                <th scope="col" className="sticky top-0 border-b border-line bg-panel py-2 pl-3 pr-6 text-right font-medium">Monto</th>
              </tr>
            </thead>
            <tbody>
              {events.map(event => {
                const dueDay = due.labeledEventIds.has(event.id) ? civilDayFromStoredDue(event.dueDate) : null
                return (
                  <MoveRow
                    key={event.id}
                    createdAt={event.createdAt}
                    label={[
                      EVENT_LABELS[event.eventType] ?? 'Movimiento',
                      event.paymentMethod ? PAYMENT_METHOD_LABELS[event.paymentMethod] : null,
                    ].filter(Boolean).join(' · ')}
                    detail={[
                      event.notes ?? '',
                      dueDay ? `vence ${dueRelativeLabel(dueDay, now)}` : '',
                      event.createdByName ?? UNKNOWN_AUTHOR,
                    ]}
                    amount={event.amount}
                    muted={event.eventType === 'cancelled'}
                  />
                )
              })}
              {account.openingBalance !== 0 && (
                <MoveRow createdAt={null} label="Deuda anterior" detail={['Lo que se debía antes de estos movimientos']} amount={account.openingBalance} muted />
              )}
              {extra.map(move => (
                <MoveRow
                  key={move.id}
                  createdAt={move.createdAt}
                  label={EVENT_LABELS[move.eventType] ?? 'Movimiento'}
                  detail={[move.notes ?? '', move.createdByName ?? UNKNOWN_AUTHOR]}
                  amount={move.amount}
                />
              ))}
            </tbody>
          </table>
        )}

        {canReadOlder && (
          <div className="space-y-2 px-6 py-4">
            {older.error && <p className="text-sm text-danger">{older.error}</p>}
            {older.asked && !older.loading && !older.error && !older.hasMore && (
              <p className="text-xs text-muted">
                {extra.length === 0 ? 'No hay movimientos más viejos.' : 'No hay más movimientos.'}
              </p>
            )}
            {(!older.asked || older.hasMore || older.error) && (
              <Button
                size="sm"
                variant="secondary"
                loading={older.loading}
                onClick={() => { void loadOlder(older.asked && older.hasMore && !older.error) }}
              >
                {older.asked && older.hasMore ? 'Ver más' : 'Ver movimientos más viejos'}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
