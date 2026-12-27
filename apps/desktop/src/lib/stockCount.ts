import { formatKg } from './datetime'
import { formatKgQuantity, formatNumericInputValue } from './numericInput'

/** Texto del campo de kilos. Se contó y no queda → «0», que no es lo mismo que vacío (sin contar). */
export function countKgText(grams: number | null | undefined): string {
  if (grams == null) return ''
  return formatKgQuantity(grams / 1000) || '0'
}

/** Texto del campo de unidades, con el mismo criterio que los kilos. */
export function countUnitsText(units: number | null | undefined): string {
  if (units == null) return ''
  return units === 0 ? '0' : formatNumericInputValue(String(units))
}

/** Lo contado, para leer: «12,500 kg», «30 u.» o «No queda». */
export function countedLabel(item: { quantityKg: number | null; quantityUnits: number | null }): string {
  const parts: string[] = []
  if (item.quantityKg) parts.push(formatKg(item.quantityKg / 1000))
  if (item.quantityUnits) parts.push(`${formatNumericInputValue(String(item.quantityUnits))} u.`)
  if (parts.length > 0) return parts.join(' · ')
  return item.quantityKg === 0 || item.quantityUnits === 0 ? 'No queda' : '—'
}
