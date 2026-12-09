/**
 * Parser de códigos de barras de tickets físicos de las balanzas KRETZ REPORT NX.
 *
 * Formato (13 dígitos, EAN-13):
 *   [20] [PLU 3 dígitos] [importe 7 dígitos] [check EAN-13]
 *
 * Configuración de la balanza, en iTegra → Archivo → Configuración → Código de barras:
 *   - Inicio de código de barras: `20`, en pesables y en no pesables
 *   - Formato 6: 2 de inicio - 3 de cod.PLU - 7 de importe
 *   - Decimales truncados en Importe: **2**
 *
 * **El importe viene en PESOS ENTEROS, sin centavos** (cambio del 8/12/2026).
 * Hasta esa fecha el mismo código traía centavos, el tope era $99.999,99 y los
 * tickets de más de $100.000 directamente no imprimían el código de barras.
 * Con el truncado, esos mismos 7 dígitos llegan hasta $9.999.999.
 *
 * Los centavos se cobran y se suman en las estadísticas de la balanza: solo no
 * entran en el código. La balanza **trunca, no redondea** ($103.499,9 → `0103499`).
 * La app ya cobraba el entero (`floorTicketPesos`), así que lo que se cobra no cambia.
 *
 * Un código viejo (centavos) y uno nuevo (pesos) son indistinguibles: los dos son
 * 13 dígitos que empiezan con `20`. Por eso el cambio en las balanzas y el cambio
 * en la app van juntos, y no puede quedar una balanza con el formato viejo.
 * Detalle y pasos: `docs/privado/KRETZ_CODIGO_DE_BARRAS_EN_TALON.md`.
 *
 * El importe es el TOTAL del ítem impreso:
 *   - Productos por unidad: precio unitario × cantidad
 *   - Productos por peso: precio/kg × kg
 *
 * Las etiquetas de la Systel son otro formato y las lee `systelBarcode.ts`.
 */

export const KRETZ_BARCODE_PREFIX = '20'
export const KRETZ_BARCODE_LENGTH = 13

/**
 * El total del ticket se imprime con el **código de suma** en el lugar del PLU
 * (iTegra → Configurar equipos → «Código de suma», hoy `999` en las tres balanzas).
 * No es un producto: `parseKretzBarcode` lo descarta, como la suma `22` de la Systel.
 * Si alguna vez se cambia el código de suma en las balanzas, se cambia también acá.
 */
export const KRETZ_SUM_PLU = '999'

export interface KretzTicketBarcode {
  /** Número de PLU, 3 dígitos con ceros a la izquierda. Ej: "005" */
  pluNumber: string
  /** Importe total del ítem, en pesos enteros. Ej: 42502 = $42.502 */
  totalPesos: number
}

/**
 * Parsea un barcode EAN-13 de ticket KRETZ.
 * Retorna null si el barcode no es válido (longitud, prefijo o check digit
 * incorrectos) y también si es el código del total del ticket (PLU `999`),
 * que no es un producto y no se cobra.
 *
 * Compatible con lectoras USB que emiten la cadena de dígitos como teclado.
 */
export function parseKretzBarcode(rawInput: string): KretzTicketBarcode | null {
  const digits = rawInput.replace(/\D/g, '')

  if (digits.length !== KRETZ_BARCODE_LENGTH) return null
  if (!digits.startsWith(KRETZ_BARCODE_PREFIX)) return null
  if (!verifyEan13CheckDigit(digits)) return null

  const pluNumber = digits.slice(2, 5)
  if (pluNumber === KRETZ_SUM_PLU) return null
  const totalPesos = parseInt(digits.slice(5, 12), 10)

  return { pluNumber, totalPesos }
}

/**
 * Dígito de control EAN-13 estándar de los primeros 12 dígitos.
 *
 * Algoritmo:
 *   - Posiciones impares (1,3,5,...,11) × 1
 *   - Posiciones pares  (2,4,6,...,12) × 3
 *   - check = (10 − (suma mod 10)) mod 10
 */
export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error(`EAN-13 necesita 12 dígitos: "${first12}"`)
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const d = parseInt(first12[i]!, 10)
    sum += i % 2 === 0 ? d : d * 3
  }
  return (10 - (sum % 10)) % 10
}

/** Verifica el dígito de control EAN-13 de un código de 13 dígitos. */
export function verifyEan13CheckDigit(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false
  return ean13CheckDigit(digits.slice(0, 12)) === parseInt(digits[12]!, 10)
}

/**
 * Pesos enteros que se cobran de un ticket. Los centavos se descartan,
 * para que 10.537,5 quede en 10537 y coincida con la parte entera impresa.
 * Con el formato nuevo el importe ya llega entero: queda como red de seguridad
 * y para la carga manual, donde la cajera sí puede escribir centavos.
 * No usar este valor para calcular kilos: el peso sale del importe completo.
 */
export function floorTicketPesos(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0
  return Math.floor(amount + 1e-6)
}
