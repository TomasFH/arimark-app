/**
 * Parser de códigos de barras de etiquetas de la Systel Cuora Max.
 *
 * Formato (13 dígitos, EAN-13), con la balanza en pesos enteros (`D0`):
 *   [prefijo 2] [código de PLU 4] [importe en pesos 6] [check EAN-13]
 *
 *   - `23` pesable  (`E_P=23PPPPIIIIII`)
 *   - `21` unitario (`E_U=21PPPPIIIIII`)
 *   - `22` suma de ticket (`E_S`): no es un producto y no se cobra.
 *
 * El `20` sigue siendo de la Kretz (ver `kretzBarcode.ts`).
 * Referencia: docs/SYSTEL_IMPLEMENTACION_PLAN.md.
 */

import { KRETZ_BARCODE_LENGTH, verifyEan13CheckDigit } from './kretzBarcode'

export const SYSTEL_WEIGHED_PREFIX = '23'
export const SYSTEL_UNIT_PREFIX = '21'
export const SYSTEL_SUM_PREFIX = '22'

export interface SystelTicketBarcode {
  /** Código de PLU impreso (4 dígitos). En la app es el número de PLU del catálogo. */
  pluNumber: number
  /** Importe total del ticket en pesos enteros. */
  totalPesos: number
  saleType: 'weighed' | 'unit'
}

/**
 * Parsea una etiqueta Systel de producto. Devuelve `null` si no es de la Systel,
 * si el dígito de control no cierra o si es un ticket de suma (`22`).
 */
export function parseSystelBarcode(rawInput: string): SystelTicketBarcode | null {
  const digits = rawInput.replace(/\D/g, '')
  if (digits.length !== KRETZ_BARCODE_LENGTH) return null

  const prefix = digits.slice(0, 2)
  if (prefix !== SYSTEL_WEIGHED_PREFIX && prefix !== SYSTEL_UNIT_PREFIX) return null
  if (!verifyEan13CheckDigit(digits)) return null

  return {
    pluNumber: parseInt(digits.slice(2, 6), 10),
    totalPesos: parseInt(digits.slice(6, 12), 10),
    saleType: prefix === SYSTEL_UNIT_PREFIX ? 'unit' : 'weighed',
  }
}
