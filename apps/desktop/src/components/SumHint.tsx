import { hasPendingSum, parseSumInput } from '../lib/numericInput'

/**
 * Renglón debajo de un campo que acepta sumas: el resultado mientras se escribe
 * la suma y, si no, que se puede sumar. Siempre ocupa lo mismo, para que los
 * botones de abajo no se corran al salir del campo.
 */
export default function SumHint({ value }: { value: string }) {
  return hasPendingSum(value) ? (
    <p className="truncate text-sm font-semibold tabular-nums text-ink">
      = ${(parseSumInput(value) ?? 0).toLocaleString('es-AR')}
    </p>
  ) : (
    <p className="truncate text-sm text-muted">Podés sumar: 45.000+12.000</p>
  )
}
