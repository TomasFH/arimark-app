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
import { isSobreAparte } from '@carniceria/shared'
import { formatARS, toLocalTime } from '../lib/datetime'
import { buildInjectChains, isCorrection, voidReasonText, type InjectChain } from '../lib/injectChains'
import { Button, CollapseReveal } from './ui'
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
}

function ofKind(kind: ShiftInjectKind) {
  return (row: ShiftInjectRow) => (kind === 'sobre') === isSobreAparte(row.injectReason)
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
    >
      <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d="M12.5 4.5l3 3M4 16l.7-3.3L13.2 4.2a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2l-8.5 8.5L4 16z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CrossIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** Lo que dice cada renglón cuando la persona no escribió una nota. */
const KIND_LABEL: Record<ShiftInjectKind, string> = {
  caja: 'Aporte de efectivo',
  sobre: 'Efectivo por digital',
}

function statusOf(chain: InjectChain): 'Anulado' | 'Corregido' | null {
  if (chain.current.voidedAt) return 'Anulado'
  return chain.entries.length > 1 ? 'Corregido' : null
}

/** Un paso del mini historial. */
function HistoryEntry({ row, isCurrent }: { row: ShiftInjectRow; isCurrent: boolean }) {
  const voided = Boolean(row.voidedAt)
  const who = row.voidedByName ? ` por ${row.voidedByName}` : ''
  const reason = voidReasonText(row)
  return (
    <li className="border-l border-line pl-3">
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

export default function ShiftInjectList({ kind, onChanged, renderHeader, listClassName, empty = null, rows: givenRows }: Props) {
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
          const detailId = `inject-detail-${chain.key}`
          return (
            <li key={chain.key} className="text-xs">
              <button
                type="button"
                onClick={() => setOpenKey(open ? null : chain.key)}
                aria-expanded={open}
                aria-controls={detailId}
                className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <span className="shrink-0 tabular-nums text-muted">{toLocalTime(chain.entries[0].createdAt)}</span>
                <span className="min-w-0 flex-1 truncate text-muted" title={note ?? undefined}>
                  <span className={`font-medium ${voided ? 'text-subtle' : 'text-ink'}`}>{KIND_LABEL[kind]}</span>
                  {note && <> · <span>{note}</span></>}
                </span>
                {status && (
                  <span className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium ${voided ? 'bg-hover text-subtle' : 'bg-accent-soft text-accent'}`}>
                    {status}
                  </span>
                )}
                <span className={`shrink-0 tabular-nums ${voided ? 'text-subtle line-through' : 'text-ink'}`}>
                  {formatARS(current.amount)}
                </span>
                <Chevron open={open} />
              </button>
              <CollapseReveal open={open}>
                <div id={detailId} className="space-y-2.5 pb-2.5 pt-0.5">
                  {chain.entries.length > 1 || voided ? (
                    <ol className="space-y-2">
                      {chain.entries.map((row, i) => (
                        <HistoryEntry key={row.id} row={row} isCurrent={i === chain.entries.length - 1} />
                      ))}
                    </ol>
                  ) : null}
                  {!voided && (
                    <div className="flex justify-end gap-1 border-t border-line pt-2">
                      <Button variant="ghost" size="sm" onClick={() => setFixing({ row: current, mode: 'correct' })}>
                        <PencilIcon />
                        Corregir
                      </Button>
                      <Button variant="ghost" size="sm" className="text-danger" onClick={() => setFixing({ row: current, mode: 'void' })}>
                        <CrossIcon />
                        Anular
                      </Button>
                    </div>
                  )}
                </div>
              </CollapseReveal>
            </li>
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
