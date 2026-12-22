import { forwardRef, type ChangeEvent, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import {
  calcCursorPosition,
  formatNumericInputValue,
  formatSumInputValue,
  hasPendingSum,
  resolveSumInput,
} from '../lib/numericInput'

type NumericInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'inputMode' | 'onChange' | 'value'
> & {
  value: string
  onChange: (formattedValue: string) => void
  /**
   * Deja escribir una suma ("45.000+12.000"). Enter o salir del campo la resuelve.
   * El contenedor tiene que leer el valor con parseSumInput, no con parseNumericInput.
   */
  allowSum?: boolean
}

/**
 * Input numérico entero con autoformateo de miles (es-AR: 1.000).
 *
 * Reglas del proyecto (AGENTS.md — UI campos numéricos):
 * - type="text" + inputMode="numeric" (nunca type="number")
 * - NO usar pattern: rompe el submit con valores formateados (ej. 1.250.000)
 * - Validación al enviar: parseNumericInput() en el contenedor padre
 *
 * Preservación del cursor: tras cada reformateo se restaura el cursor a la
 * posición equivalente en dígitos, evitando que salte al final cuando la
 * edición cambia la cantidad de separadores de miles.
 */
const NumericInput = forwardRef<HTMLInputElement, NumericInputProps>(
  function NumericInput({ value, onChange, allowSum = false, onBlur, onKeyDown, ...rest }, ref) {
    function handleChange(e: ChangeEvent<HTMLInputElement>) {
      const el = e.target
      const rawValue = el.value
      const rawCursor = el.selectionStart ?? rawValue.length
      const formatted = allowSum ? formatSumInputValue(rawValue) : formatNumericInputValue(rawValue)
      const newCursor = calcCursorPosition(rawValue, rawCursor, formatted, allowSum ? /[\d+]/ : undefined)

      onChange(formatted)

      // Restaurar el cursor después de que React aplique el nuevo valor al DOM.
      requestAnimationFrame(() => {
        el.setSelectionRange(newCursor, newCursor)
      })
    }

    const pendingSum = allowSum && hasPendingSum(value)

    function handleBlur(e: FocusEvent<HTMLInputElement>) {
      if (pendingSum) onChange(resolveSumInput(value))
      onBlur?.(e)
    }

    function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
      // Como el «=» de una calculadora: el primer Enter resuelve, no envía el formulario.
      if (pendingSum && e.key === 'Enter') {
        e.preventDefault()
        onChange(resolveSumInput(value))
      }
      onKeyDown?.(e)
    }

    return (
      <input
        {...rest}
        ref={ref}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
    )
  }
)

export default NumericInput
