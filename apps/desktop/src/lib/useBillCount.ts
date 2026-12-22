/**
 * Estado del conteo de billetes como herramienta suelta del turno.
 * Lo escrito queda como borrador del turno (`billCountDraft`).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearBillCountDraft,
  loadBillCountDraft,
  saveBillCountDraft,
} from './billCountDraft'
import {
  billRowsCountedTotal,
  billRowsHaveError,
  billRowsHaveInput,
  emptyBillRows,
  restoreBillRow,
  updateBillRows,
  type BillField,
  type BillRowState,
} from './billCountUi'

export interface BillCountState {
  rows: BillRowState[]
  updateRow: (denomination: number, field: BillField, value: string) => void
  reset: () => void
  /** Cuándo se tocó por última vez (ISO), o null si no hay nada escrito. */
  savedAt: string | null
  countedTotal: number
  hasInput: boolean
  /** Algún monto no es múltiplo de su billete. */
  hasError: boolean
}

function rowsFromDraft(draft: ReturnType<typeof loadBillCountDraft>): BillRowState[] {
  const saved = new Map((draft?.rows ?? []).map(r => [r.denomination, r]))
  return emptyBillRows().map(row => {
    const found = saved.get(row.denomination)
    return found ? restoreBillRow(row, found) : row
  })
}

export function useBillCount(shiftId: string): BillCountState {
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

  const updateRow = useCallback((denomination: number, field: BillField, value: string) => {
    edited.current = true
    setRows(prev => updateBillRows(prev, denomination, field, value))
  }, [])

  const reset = useCallback(() => {
    edited.current = true
    setRows(emptyBillRows())
  }, [])

  return {
    rows,
    updateRow,
    reset,
    savedAt,
    countedTotal: billRowsCountedTotal(rows),
    hasInput: billRowsHaveInput(rows),
    hasError: billRowsHaveError(rows),
  }
}
