/**
 * Ingresos del turno abierto, uno por renglón.
 *
 * - `caja`: aportes. Va dentro de «Plata en la caja», en la línea
 *   «Ingresos de efectivo».
 * - `sobre`: Efectivo por digital. Va en la ventana que se abre al tocar
 *   «en sobre».
 *
 * Cada movimiento empieza cerrado. Al tocarlo se abre su mini historial: lo
 * anulado con su motivo y quién, y el importe que vale ahora. Ahí están
 * «Corregir» y «Anular», que abren una ventana chica al frente.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { digitalCashCreditedText, isSobreAparte } from '@carniceria/shared'
import { formatARS, toLocalTime } from '../lib/datetime'
import { buildInjectChains, isCorrection, voidReasonText, type InjectChain } from '../lib/injectChains'
import { Button } from './ui'
import MovementRow, { DetailRow, MovementBadge } from './MovementRow'
import { CrossIcon, PencilIcon } from './ActionIcons'
import { ACTION_BUTTON, DANGER_ACTION_BUTTON } from './actionButtonClasses'
import InjectFixModal, { type InjectFixMode } from './InjectFixModal'
import type { ShiftInjectRow } from '../types/hw-api'

export type ShiftInjectKind = 'caja' | 'sobre'

interface Props {
  kind: ShiftInjectKind
  /** Tras corregir o anular: refresca la caja y el sobre. */
  onChanged: () => void
  /**
   * Arriba de la lista, con el total vigente. Solo se muestra si hay ingresos
   * de este tipo (anulados incluidos).
   */
  renderHeader?: (activeTotal: number) => ReactNode
  /** Clases extra para la lista (sangría, borde). */
  listClassName?: string
  /** Mientras carga o si no hay ingresos de este tipo. */
  empty?: ReactNode
  /**
   * Ingresos ya cargados por quien la usa («Consultar turno»). Si viene, la
   * lista no los pide: tras corregir, `onChanged` se encarga de refrescarlos.
   */
  rows?: ShiftInjectRow[] | null
  /** Renglones chicos, para las ventanas angostas. */
  dense?: boolean
}

function ofKind(kind: ShiftInjectKind) {
  return (row: ShiftInjectRow) => (kind === 'sobre') === isSobreAparte(row.injectReason)
}

/** Lo que dice cada renglón cuando la persona no escribió una nota. */
const KIND_LABEL: Record<ShiftInjectKind, string> = {
  caja: 'Aporte de efectivo',
  sobre: 'Efectivo por digital',
}

function statusOf(chain: InjectChain): 'anulado' | 'corregido' | null {
  if (chain.current.voidedAt) return 'anulado'
  return chain.entries.length > 1 ? 'corregido' : null
}

/** Un paso del mini historial. */
function HistoryEntry({ row, isCurrent }: { row: ShiftInjectRow; isCurrent: boolean }) {
  const voided = Boolean(row.voidedAt)
  const who = row.voidedByName ? ` por ${row.voidedByName}` : ''
  const reason = voidReasonText(row)
  return (
    <li className="border-l border-line-strong pl-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="tabular-nums text-muted">{toLocalTime(row.createdAt)}</span>
        <span className={`tabular-nums ${voided ? 'text-subtle line-through' : 'text-ink'}`}>{formatARS(row.amount)}</span>
      </div>
      {voided ? (
        <p className="mt-0.5 text-subtle">
          {isCorrection(row) ? 'Corregido' : 'Anulado'}{who}{reason ? `: ${reason}` : ''}
        </p>
      ) : isCurrent ? (
        <p className="mt-0.5 text-muted">Importe vigente</p>
      ) : null}
    </li>
  )
}

export default function ShiftInjectList({ kind, onChanged, renderHeader, listClassName, empty = null, rows: givenRows, dense = false }: Props) {
  const controlled = givenRows !== undefined
  const [ownRows, setOwnRows] = useState<ShiftInjectRow[] | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [fixing, setFixing] = useState<{ row: ShiftInjectRow; mode: InjectFixMode } | null>(null)

  useEffect(() => { if (!controlled) void load() }, [controlled])

  async function load() {
    const r = await window.hw.listShiftInjects()
    if (r.ok) setOwnRows(r.data)
  }

  const rows = useMemo(() => {
    const all = controlled ? givenRows : ownRows
    return all ? all.filter(ofKind(kind)) : null
  }, [controlled, givenRows, ownRows, kind])

  const chains = useMemo(() => buildInjectChains(rows ?? []), [rows])

  if (rows === null || rows.length === 0) return <>{empty}</>

  const activeTotal = rows.reduce((sum, r) => (r.voidedAt ? sum : sum + r.amount), 0)

  return (
    <div>
      {renderHeader?.(activeTotal)}
      <ul className={['divide-y divide-line', listClassName].filter(Boolean).join(' ')}>
        {chains.map(chain => {
          const open = openKey === chain.key
          const { current } = chain
          const voided = Boolean(current.voidedAt)
          const status = statusOf(chain)
          const note = current.notes ?? chain.entries[0].notes
          const credited = voided ? null : digitalCashCreditedText(current.amount, current.surchargeAmount, current.surchargePercent, formatARS)
          return (
            <MovementRow
              key={chain.key}
              time={toLocalTime(chain.entries[0].createdAt)}
              title={KIND_LABEL[kind]}
              subtitle={[note, credited].filter(Boolean).join(' · ')}
              badge={status && <MovementBadge tone={voided ? 'neutral' : 'warning'}>{status}</MovementBadge>}
              amount={current.amount}
              struck={voided}
              open={open}
              onToggle={() => setOpenKey(open ? null : chain.key)}
              dense={dense}
            >
                  {(note || credited) && (
                    <div className="space-y-1">
                      {note && <DetailRow label="Notas" value={note} />}
                      {credited && <DetailRow label="Recargo" value={credited} />}
                    </div>
                  )}
                  {chain.entries.length > 1 || voided ? (
                    <ol className="space-y-2 text-xs">
                      {chain.entries.map((row, i) => (
                        <HistoryEntry key={row.id} row={row} isCurrent={i === chain.entries.length - 1} />
                      ))}
                    </ol>
                  ) : null}
                  {!voided && (
                    <div className="flex justify-end gap-2 border-t border-line-strong pt-3">
                      <Button variant="secondary" size="sm" className={ACTION_BUTTON} onClick={() => setFixing({ row: current, mode: 'correct' })}>
                        <PencilIcon />
                        Corregir
                      </Button>
                      <Button variant="secondary" size="sm" className={DANGER_ACTION_BUTTON} onClick={() => setFixing({ row: current, mode: 'void' })}>
                        <CrossIcon />
                        Anular
                      </Button>
                    </div>
                  )}
                  {current.createdByName && (
                    <p className="text-xs text-muted">Registrado por {current.createdByName}</p>
                  )}
            </MovementRow>
          )
        })}
      </ul>
      {fixing && (
        <InjectFixModal
          row={fixing.row}
          mode={fixing.mode}
          onClose={() => setFixing(null)}
          onDone={() => {
            setFixing(null)
            if (!controlled) void load()
            onChanged()
          }}
        />
      )}
    </div>
  )
}
