import { applyKgDelta, applyUnitsDelta, formatNumericInputValue, formatWeightEdit } from './numericInput'

/** Campo del conteo que acepta una cuenta escrita: «12,5+2,3» o «12,5-2». */
export type CountUnit = 'kg' | 'unit'
export type CountOperator = '+' | '-'

const OPERATION = /^([^+-]*)([+-])([^+-]*)(?:([+-])(.*))?$/

function formatPart(raw: string, previous: string, unit: CountUnit): string {
  return unit === 'kg' ? formatWeightEdit(raw, previous) : formatNumericInputValue(raw)
}

/** Las dos partes de la cuenta. Null si es una cantidad sola. */
export function countOperation(text: string): { left: string; operator: CountOperator; right: string } | null {
  const match = OPERATION.exec(text)
  return match ? { left: match[1]!, operator: match[2] as CountOperator, right: match[3]! } : null
}

/** Cantidad que resulta. Nunca baja de 0, y restar todo es 0 («No queda»), no vacío. */
export function countTotal(text: string, unit: CountUnit): string {
  const operation = countOperation(text)
  if (!operation) return text
  const apply = unit === 'kg' ? applyKgDelta : applyUnitsDelta
  const total = apply(operation.left, operation.right, operation.operator === '+' ? 1 : -1)
  return total === null ? operation.left : total || '0'
}

/**
 * Texto del campo después de cada tecla. Un segundo «+» resuelve lo anterior y sigue
 * («12,5+2,3+» → «14,8+»): sirve para ir sumando pesos sin que la cuenta se alargue.
 */
export function editCountText(raw: string, previous: string, unit: CountUnit): string {
  const match = OPERATION.exec(raw.replace(/−/g, '-'))
  const before = countOperation(previous)
  if (!match) return formatPart(raw, before?.left ?? previous, unit)

  const left = formatPart(match[1]!, before?.left ?? previous, unit).replace(/,$/, '')
  const right = formatPart(match[3]!, before?.right ?? '', unit)
  // Sin una cantidad anotada no hay a qué sumarle: queda lo escrito.
  if (!left) return right
  const text = `${left}${match[2]}${right}`
  if (!match[4]) return text
  const total = countTotal(text, unit)
  return editCountText(`${total}${match[4]}${match[5]}`, total, unit)
}
