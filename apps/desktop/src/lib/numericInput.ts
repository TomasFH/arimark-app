/**
 * Utilidades para campos numéricos enteros con separador de miles (es-AR: 1.000).
 * Solo dígitos — sin decimales ni signos.
 *
 * Usar junto con NumericInput. No combinar con pattern HTML ni parseFloat
 * sobre el string formateado (ver AGENTS.md — UI campos numéricos).
 */

/** Elimina todo lo que no sea dígito. */
export function stripNonDigits(value: string): string {
  return value.replace(/\D/g, '')
}

/**
 * Formatea una cadena de dígitos con puntos como separador de miles.
 * Ej: "1000" → "1.000", "1000000" → "1.000.000"
 */
export function formatIntegerWithDots(digits: string): string {
  if (!digits) return ''
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Toma el valor crudo del input, lo sanitiza y devuelve la cadena formateada para mostrar.
 */
export function formatNumericInputValue(raw: string): string {
  return formatIntegerWithDots(stripNonDigits(raw))
}

/**
 * Calcula la nueva posición del cursor en el string ya formateado,
 * preservando el conteo de dígitos que había antes del cursor en el
 * string crudo (tal como lo entrega el evento del input, antes de formatear).
 *
 * Uso típico: onChange captura rawCursor = e.target.selectionStart, formatea
 * el valor y llama a esta función para obtener dónde poner el cursor después
 * del reformateo.
 *
 * @param rawValue  - Valor tal como llegó en el evento (puede tener separadores
 *                    parciales o ninguno; e.g. "1.00.000" tras borrar un dígito).
 * @param rawCursor - Posición del cursor en rawValue (selectionStart).
 * @param formatted - Valor ya formateado con separadores de miles.
 */
export function calcCursorPosition(
  rawValue: string,
  rawCursor: number,
  formatted: string,
  /** Qué caracteres cuentan. En los campos que suman, también el «+». */
  significant: RegExp = /\d/,
): number {
  const digitsBeforeCursor = Array.from(rawValue.slice(0, rawCursor)).filter(char => significant.test(char)).length

  if (digitsBeforeCursor === 0) return 0

  let count = 0
  for (let i = 0; i < formatted.length; i++) {
    if (significant.test(formatted[i])) {
      count++
      if (count === digitsBeforeCursor) {
        return i + 1
      }
    }
  }
  return formatted.length
}

/**
 * Convierte el valor formateado del input a número entero.
 * Retorna null si el campo está vacío.
 */
export function parseNumericInput(formatted: string): number | null {
  const digits = stripNonDigits(formatted)
  if (!digits) return null
  const value = Number.parseInt(digits, 10)
  return Number.isNaN(value) ? null : value
}

/**
 * Campos que aceptan una suma escrita: "45000+12000" → "45.000+12.000".
 * Sin «+» adelante ni dos seguidos; el del final queda, porque se está escribiendo.
 */
export function formatSumInputValue(raw: string): string {
  return raw
    .replace(/[^\d+]/g, '')
    .replace(/^\++/, '')
    .replace(/\++/g, '+')
    .split('+')
    .map(formatIntegerWithDots)
    .join('+')
}

/** Tiene una suma escrita que todavía no se resolvió. */
export function hasPendingSum(value: string): boolean {
  return value.includes('+')
}

/**
 * Resultado de un campo que acepta sumas ("10+2" → 12). Null si está vacío.
 * En esos campos no usar parseNumericInput: juntaría los dígitos ("10+2" → 102).
 */
export function parseSumInput(value: string): number | null {
  const parts = value.split('+').map(parseNumericInput).filter((part): part is number => part !== null)
  return parts.length === 0 ? null : parts.reduce((total, part) => total + part, 0)
}

/** La suma ya resuelta, como queda al salir del campo ("10+2" → "12"). */
export function resolveSumInput(value: string): string {
  const total = parseSumInput(value)
  return total === null ? '' : formatNumericInputValue(String(total))
}

export interface FormatDecimalOptions {
  /** Máximo de decimales permitidos (default 2). */
  maxDecimals?: number
  /**
   * Modo peso: activa dos comportamientos específicos para campos de peso en kg.
   *  1. Trata el punto (.) como separador decimal además de la coma (ej. 0.490 → 0,490).
   *  2. Auto-inserta coma después del cero inicial: si el usuario escribe "04" → "0,4"
   *     (un peso < 1 kg siempre tiene decimales).
   */
  weightMode?: boolean
  /** Máximo de dígitos de la parte entera (sin contar decimales). */
  maxWholeDigits?: number
}

/**
 * Formatea un monto con separador de miles (.) y decimales opcionales con coma (,).
 * Estilo es-AR: "17535,50" → "17.535,50"
 *
 * Permite escribir la coma mientras se tipea (ej. "17.535,").
 */
export function formatDecimalInputValue(raw: string, maxDecimals = 2, options: FormatDecimalOptions = {}): string {
  let preprocessed = raw

  if (options.weightMode) {
    // Normalizar punto decimal a coma si no hay coma ya (0.490 → 0,490)
    if (!raw.includes(',') && raw.includes('.')) {
      const lastDot = raw.lastIndexOf('.')
      preprocessed = raw.slice(0, lastDot) + ',' + raw.slice(lastDot + 1)
    }
  }

  // Quitar puntos de miles previos antes de sanitizar (evita duplicar dígitos al re-formatear)
  const withoutDots = preprocessed.replace(/\./g, '')
  let cleaned = withoutDots.replace(/[^\d,]/g, '')

  if (options.weightMode) {
    // Auto-coma después de cero inicial: "04" → "0,4"
    if (/^0\d/.test(cleaned)) {
      cleaned = '0,' + cleaned.slice(1)
    }
  }

  const commaIndex = cleaned.indexOf(',')

  let intPart: string
  let decPart: string
  let hasTrailingComma = false

  if (commaIndex === -1) {
    intPart = cleaned
    decPart = ''
  } else {
    intPart = cleaned.slice(0, commaIndex)
    decPart = cleaned.slice(commaIndex + 1).replace(/,/g, '').slice(0, maxDecimals)
    hasTrailingComma = cleaned.endsWith(',') && decPart.length === 0
  }

  if (options.maxWholeDigits != null && options.maxWholeDigits > 0 && intPart.length > options.maxWholeDigits) {
    intPart = intPart.slice(0, options.maxWholeDigits)
  }

  const formattedInt = intPart ? formatIntegerWithDots(intPart) : ''

  if (hasTrailingComma) {
    return `${formattedInt},`
  }
  if (decPart.length > 0) {
    return `${formattedInt},${decPart}`
  }
  return formattedInt
}

/**
 * Peso tipeado sobre un valor que ya estaba formateado. Los puntos que ya había son de miles
 * («1.250» → «1.2500» al agregar un 0): si no apareció uno nuevo, no son una coma.
 */
export function formatWeightEdit(raw: string, previous: string, maxDecimals = 3, maxWholeDigits?: number): string {
  const dots = (text: string) => text.split('.').length - 1
  const typed = dots(raw) <= dots(previous) ? raw.replace(/\./g, '') : raw
  return formatDecimalInputValue(typed, maxDecimals, { weightMode: true, maxWholeDigits })
}

/** Formatea un peso en kg para DecimalInput (vacío si es 0). */
export function formatKgQuantity(kg: number): string {
  const next = Math.max(0, Math.round(kg * 1000) / 1000)
  if (next === 0) return ''
  return formatDecimalInputValue(String(next).replace('.', ','), 3, { weightMode: true })
}

/** Suma/resta kg al texto es-AR del DecimalInput (mínimo 0; vacío si queda 0). */
export function adjustKgInputValue(current: string, delta: number): string {
  return formatKgQuantity((parseDecimalInput(current) ?? 0) + delta)
}

/**
 * Suma o resta un peso tipeado (es-AR) al total ya anotado.
 * `deltaText` inválido o ≤ 0 → null (no toca el total).
 */
export function applyKgDelta(currentText: string, deltaText: string, sign: 1 | -1): string | null {
  const delta = parseDecimalInput(deltaText)
  if (delta === null || delta <= 0) return null
  return formatKgQuantity((parseDecimalInput(currentText) ?? 0) + sign * delta)
}

/**
 * Suma o resta unidades enteras al total ya anotado.
 * `deltaText` inválido o ≤ 0 → null.
 */
export function applyUnitsDelta(currentText: string, deltaText: string, sign: 1 | -1): string | null {
  const delta = parseNumericInput(deltaText)
  if (delta === null || delta <= 0) return null
  const next = Math.max(0, (parseNumericInput(currentText) ?? 0) + sign * delta)
  return next === 0 ? '' : formatNumericInputValue(String(next))
}

/**
 * Convierte un monto formateado es-AR (1.234,56) a número.
 * Retorna null si el campo está vacío o es inválido.
 */
export function parseDecimalInput(formatted: string): number | null {
  const trimmed = formatted.trim()
  if (!trimmed || trimmed === ',') return null

  const normalized = trimmed.replace(/\./g, '').replace(',', '.')
  const value = Number.parseFloat(normalized)
  return Number.isNaN(value) ? null : value
}
