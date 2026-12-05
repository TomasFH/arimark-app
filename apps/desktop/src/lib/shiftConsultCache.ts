/**
 * Lo que muestra «Consultar turno», guardado en memoria mientras la app está
 * abierta.
 *
 * La caja lo actualiza cada vez que refresca «en caja»: después de registrar
 * algo (venta, gasto, vale, aporte, cobro de fiado, entrega parcial), cada 30
 * segundos y al volver a la pantalla. Así la ventana abre con los datos ya
 * listos, sin «…», y por detrás vuelve a pedirlos por si algo cambió.
 *
 * Todo sale de la base de esta PC (`localOnly`): no lee Firestore.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { ExpenseRow, HistoryShiftDetail, ShiftInjectRow, ShiftSaleRow } from '../types/hw-api'

export interface ShiftConsultSnapshot {
  sales: ShiftSaleRow[] | null
  salesError: string | null
  detail: HistoryShiftDetail | null
  detailError: string | null
  injects: ShiftInjectRow[] | null
  expenses: ExpenseRow[] | null
}

const EMPTY: ShiftConsultSnapshot = {
  sales: null,
  salesError: null,
  detail: null,
  detailError: null,
  injects: null,
  expenses: null,
}

const snapshots = new Map<string, ShiftConsultSnapshot>()
const listeners = new Set<() => void>()
/** Un pedido a la vez por turno; si llega otro mientras tanto, se repite una vez al terminar. */
const running = new Map<string, Promise<void>>()
const again = new Set<string>()

function notify(): void {
  for (const listener of listeners) listener()
}

export function getShiftConsultSnapshot(shiftId: string): ShiftConsultSnapshot {
  return snapshots.get(shiftId) ?? EMPTY
}

async function fetchOnce(shiftId: string): Promise<void> {
  const [sales, detail, injects, expenses] = await Promise.all([
    window.hw.getShiftSales(),
    window.hw.getHistoryShiftDetail({ shiftId, localOnly: true }),
    window.hw.listShiftInjects(),
    window.hw.getShiftExpenses(),
  ])
  const prev = getShiftConsultSnapshot(shiftId)
  snapshots.set(shiftId, {
    sales: sales.ok ? sales.data : prev.sales,
    salesError: sales.ok ? null : sales.error,
    detail: detail.ok ? detail.data : prev.detail,
    detailError: detail.ok ? null : detail.error,
    injects: injects.ok ? injects.data : prev.injects,
    expenses: expenses.ok ? expenses.data : prev.expenses,
  })
  notify()
}

/** Vuelve a pedir todo lo del turno. Seguro de llamar seguido. */
export function refreshShiftConsult(shiftId: string): Promise<void> {
  const current = running.get(shiftId)
  if (current) {
    again.add(shiftId)
    return current
  }
  const run = (async () => {
    try {
      do {
        again.delete(shiftId)
        await fetchOnce(shiftId)
      } while (again.has(shiftId))
    } catch {
      // Sin datos nuevos: queda lo último que se trajo.
    } finally {
      running.delete(shiftId)
    }
  })()
  running.set(shiftId, run)
  return run
}

/** Para las pruebas. */
export function clearShiftConsultCache(): void {
  snapshots.clear()
  running.clear()
  again.clear()
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Lo guardado del turno; al montar, pide datos frescos por detrás. */
export function useShiftConsult(shiftId: string): ShiftConsultSnapshot {
  const snapshot = useSyncExternalStore(subscribe, () => getShiftConsultSnapshot(shiftId))
  useEffect(() => { void refreshShiftConsult(shiftId) }, [shiftId])
  return snapshot
}
