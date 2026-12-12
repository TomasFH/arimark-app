/**
 * Estado del conteo de billetes como herramienta suelta (sin turno de por medio).
 * El modo (cantidad / monto) se recuerda y es el mismo que usan la apertura y el cierre.
 */
import { useCallback, useState } from 'react'
import { formatBillDenomination } from '@carniceria/shared'
import { parseNumericInput } from './numericInput'
import {
  billRowsCountedTotal,
  billRowsHaveInput,
  emptyBillRows,
  type BillMode,
  type BillRowState,
} from './billCountUi'

const BILL_MODE_KEY = 'close-shift-bill-mode'

function loadBillMode(): BillMode {
  return localStorage.getItem(BILL_MODE_KEY) === 'total' ? 'total' : 'quantity'
}

export function totalMultipleError(denomination: number, value: string): string | null {
  if (value === '' || value === '0') return null
  const parsed = parseNumericInput(value)
  if (parsed === null || parsed <= 0 || parsed % denomination === 0) return null
  return `Debe ser múltiplo de ${formatBillDenomination(denomination)}`
}

export interface BillCountState {
  rows: BillRowState[]
  mode: BillMode
  setMode: (mode: BillMode) => void
  updateRow: (denomination: number, field: 'quantity' | 'total', value: string) => void
  reset: () => void
  countedTotal: number
  hasInput: boolean
  /** Alguna fila en modo monto no es múltiplo de su billete. */
  hasError: boolean
}

export function useBillCount(): BillCountState {
  const [mode, setModeState] = useState<BillMode>(loadBillMode)
  const [rows, setRows] = useState<BillRowState[]>(emptyBillRows)

  const setMode = useCallback((next: BillMode) => {
    localStorage.setItem(BILL_MODE_KEY, next)
    setModeState(next)
    setRows(prev => prev.map(r => ({ ...r, totalError: null })))
  }, [])

  const updateRow = useCallback((denomination: number, field: 'quantity' | 'total', value: string) => {
    setRows(prev => prev.map(r => {
      if (r.denomination !== denomination) return r
      return {
        ...r,
        [field]: value,
        totalError: field === 'total' ? totalMultipleError(denomination, value) : null,
      }
    }))
  }, [])

  const reset = useCallback(() => setRows(emptyBillRows()), [])

  return {
    rows,
    mode,
    setMode,
    updateRow,
    reset,
    countedTotal: billRowsCountedTotal(rows, mode),
    hasInput: billRowsHaveInput(rows),
    hasError: rows.some(r => r.totalError !== null),
  }
}
