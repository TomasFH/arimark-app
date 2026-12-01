/**
 * Reglas del tablero de Fiados: qué cuentas se ven, en qué orden y qué
 * movimientos viejos de la nube se agregan a la ficha.
 */
import type { CustomerHistoryMove } from '@carniceria/shared'
import type { CustomerDebtSummary } from '../types/hw-api'

/** Igual que la PC: menos de un centavo es cero. */
const DUST = 0.01

export type DebtsFilter = 'owe' | 'credit' | 'all'
export type DebtsSortKey = 'name' | 'last' | 'balance'
export interface DebtsSort {
  key: DebtsSortKey
  dir: 'asc' | 'desc'
}

/** De entrada: el que más debe arriba. */
export const DEFAULT_DEBTS_SORT: DebtsSort = { key: 'balance', dir: 'desc' }

/** Un cliente puede tener cuenta en dos locales: la cuenta es cliente + local. */
export function accountKey(row: Pick<CustomerDebtSummary, 'customerId' | 'storeId'>): string {
  return `${row.customerId}\u0000${row.storeId}`
}

export function owes(row: Pick<CustomerDebtSummary, 'balance'>): boolean {
  return row.balance > DUST
}

export function hasCredit(row: Pick<CustomerDebtSummary, 'balance'>): boolean {
  return row.balance < -DUST
}

export function filterCounts(rows: readonly CustomerDebtSummary[]): Record<DebtsFilter, number> {
  let owe = 0
  let credit = 0
  for (const row of rows) {
    if (owes(row)) owe += 1
    else if (hasCredit(row)) credit += 1
  }
  return { owe, credit, all: rows.length }
}

function normalized(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Busca por nombre, teléfono o DNI. */
function matches(row: CustomerDebtSummary, query: string): boolean {
  const q = normalized(query)
  if (!q) return true
  if (normalized(row.customerName).includes(q)) return true
  const digits = q.replace(/\D/g, '')
  if (!digits) return false
  return [row.customerPhone, row.customerDni].some(value => (value ?? '').replace(/\D/g, '').includes(digits))
}

/**
 * Lo que se ve en la tabla. Si se está buscando, se busca entre todos,
 * también los que están al día: el filtro no esconde a nadie que se busca.
 */
export function visibleAccounts(
  rows: readonly CustomerDebtSummary[],
  filter: DebtsFilter,
  search: string,
): CustomerDebtSummary[] {
  if (search.trim()) return rows.filter(row => matches(row, search))
  if (filter === 'owe') return rows.filter(owes)
  if (filter === 'credit') return rows.filter(hasCredit)
  return [...rows]
}

export function sortAccounts(rows: readonly CustomerDebtSummary[], sort: DebtsSort): CustomerDebtSummary[] {
  const sign = sort.dir === 'asc' ? 1 : -1
  const byName = (a: CustomerDebtSummary, b: CustomerDebtSummary) =>
    a.customerName.localeCompare(b.customerName, 'es', { sensitivity: 'base' })
    || a.storeName.localeCompare(b.storeName, 'es')
  return [...rows].sort((a, b) => {
    let diff = 0
    if (sort.key === 'name') diff = byName(a, b)
    else if (sort.key === 'last') diff = a.lastEventAt.localeCompare(b.lastEventAt)
    else diff = a.balance - b.balance
    return diff !== 0 ? diff * sign : byName(a, b)
  })
}

/** Al tocar una columna: la misma da vuelta el orden; otra arranca en su orden natural. */
export function nextSort(current: DebtsSort, key: DebtsSortKey): DebtsSort {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  return { key, dir: key === 'name' ? 'asc' : 'desc' }
}

/**
 * Movimientos de la nube que esta PC no muestra ya. La primera página de la
 * nube repite los recientes: esos ya están en la ficha.
 */
export function olderMoves(
  localIds: ReadonlySet<string>,
  loaded: readonly CustomerHistoryMove[],
): CustomerHistoryMove[] {
  const seen = new Set<string>()
  const out: CustomerHistoryMove[] = []
  for (const move of loaded) {
    if (localIds.has(move.id) || seen.has(move.id)) continue
    seen.add(move.id)
    out.push(move)
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
