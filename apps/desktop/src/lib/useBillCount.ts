/**
 * Estado del conteo de billetes como herramienta suelta del turno.
 * El modo (cantidad / monto) se recuerda y es el mismo que usan la apertura y el cierre.
 * Lo escrito queda como borrador del turno (`billCountDraft`).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatBillDenomination } from '@carniceria/shared'
import { parseNumericInput } from './numericInput'
import {
  clearBillCountDraft,
  loadBillCountDraft,
  saveBillCountDraft,
} from './billCountDraft'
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
  /** Cuándo se tocó por última vez (ISO), o null si no hay nada escrito. */
  savedAt: string | null
  countedTotal: number
  hasInput: boolean
  /** Alguna fila en modo monto no es múltiplo de su billete. */
  hasError: boolean
}

function rowsFromDraft(draft: ReturnType<typeof loadBillCountDraft>): BillRowState[] {
  const saved = new Map((draft?.rows ?? []).map(r => [r.denomination, r]))
  return emptyBillRows().map(row => {
    const found = saved.get(row.denomination)
    if (!found) return row
    return {
      ...row,
      quantity: found.quantity,
      total: found.total,
      totalError: totalMultipleError(row.denomination, found.total),
    }
  })
}

export function useBillCount(shiftId: string): BillCountState {
  const [mode, setModeState] = useState<BillMode>(loadBillMode)
  const [draft] = useState(() => loadBillCountDraft(shiftId))
  const [rows, setRows] = useState<BillRowState[]>(() => rowsFromDraft(draft))
  const [savedAt, setSavedAt] = useState<string | null>(draft?.savedAt ?? null)
  const edited = useRef(false)

  // Guarda en cada cambio que hace la cajera (no al abrir con un borrador).
  useEffect(() => {
    if (!edited.current) return
    if (billRowsHaveInput(rows)) {
      const at = new Date().toISOString()
      saveBillCountDraft(shiftId, {
        rows: rows.map(r => ({ denomination: r.denomination, quantity: r.quantity, total: r.total })),
        savedAt: at,
      })
      setSavedAt(at)
    } else {
      clearBillCountDraft(shiftId)
      setSavedAt(null)
    }
  }, [rows, shiftId])

  const setMode = useCallback((next: BillMode) => {
    localStorage.setItem(BILL_MODE_KEY, next)
    setModeState(next)
    // Sin errores que limpiar, las filas no cambian (no se toca la hora del borrador).
    setRows(prev => (prev.some(r => r.totalError !== null) ? prev.map(r => ({ ...r, totalError: null })) : prev))
  }, [])

  const updateRow = useCallback((denomination: number, field: 'quantity' | 'total', value: string) => {
    edited.current = true
    setRows(prev => prev.map(r => {
      if (r.denomination !== denomination) return r
      return {
        ...r,
        [field]: value,
        totalError: field === 'total' ? totalMultipleError(denomination, value) : null,
      }
    }))
  }, [])

  const reset = useCallback(() => {
    edited.current = true
    setRows(emptyBillRows())
  }, [])

  return {
    rows,
    mode,
    setMode,
    updateRow,
    reset,
    savedAt,
    countedTotal: billRowsCountedTotal(rows, mode),
    hasInput: billRowsHaveInput(rows),
    hasError: rows.some(r => r.totalError !== null),
  }
}
