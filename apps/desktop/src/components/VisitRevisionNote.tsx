/**
 * Marca de una visita corregida o anulada: quién, cuándo, por qué y cuánto era.
 * El texto del motivo es de la cajera: se trunca y el título lo muestra entero.
 */
import { formatARS } from '../lib/datetime'
import type { MerchVisitRevisionInfo as VisitRevisionInfo } from '../types/hw-api'

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
}

/** Etiqueta corta, para una fila. */
export function VisitRevisionBadge({ revision }: { revision: VisitRevisionInfo }) {
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        revision.voided ? 'bg-danger/15 text-danger' : 'bg-amber-500/15 text-amber-600'
      }`}
    >
      {revision.voided ? 'Anulada' : 'Corregida'}
    </span>
  )
}

/** Detalle completo, debajo de la visita. */
export default function VisitRevisionNote({ revision }: { revision: VisitRevisionInfo }) {
  const who = revision.byName ?? 'Usuario desconocido'
  const action = revision.voided ? 'Anulada' : 'Corregida'
  const summary = `${action} por ${who} · ${whenLabel(revision.at)}`
  return (
    <div className="min-w-0 space-y-0.5 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <VisitRevisionBadge revision={revision} />
        <span className="min-w-0 flex-1 truncate text-muted" title={summary}>{summary}</span>
      </div>
      {revision.reason && (
        <p className="min-w-0 truncate text-muted" title={revision.reason}>Motivo: {revision.reason}</p>
      )}
      {revision.originalTotal != null && (
        <p className="min-w-0 truncate text-subtle">Antes: {formatARS(revision.originalTotal)}</p>
      )}
    </div>
  )
}
