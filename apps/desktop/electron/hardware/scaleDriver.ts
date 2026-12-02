/**
 * Contrato mínimo de una balanza que recibe PLUs (alcance Systel del 29/11/2026).
 *
 * Lo implementan el mock y, más adelante, el driver Systel. Kretz no pasa por
 * acá: sigue con su propio driver (`kretz/kretzDriver.interface.ts`).
 *
 * Los precios son pesos enteros. Cada driver convierte al formato de su balanza.
 */

/** Lo que la balanza dice de sí misma (Systel: función 2). */
export interface ScaleSignature {
  /** Versión de protocolo, 4 dígitos. Ej: `0060`. */
  protocol: string
  /** Decimales del precio. `0` = pesos enteros (`D0`). */
  priceDecimals: number
  /** Cantidad máxima de PLUs del equipo. */
  maxPlus: number
  /** Capacidad en gramos. */
  capacityGrams: number
}

export type ScaleSaleType = 'weighed' | 'unit'

/** Un PLU tal como lo maneja la app: nombre ya listo para la balanza y precio en pesos enteros. */
export interface ScalePlu {
  /** Posición del PLU en la balanza. */
  pluNumber: number
  /** Nombre ya normalizado para la balanza (Systel: 18, mayúsculas, sin tildes). */
  name: string
  /** Precio en pesos enteros. */
  price: number
  /** Código que va al código de barras de la etiqueta. */
  pluCode: number
  saleType: ScaleSaleType
}

export interface ScaleDriver {
  /** Lee la firma de la balanza. Solo lectura. */
  leerFirma(): Promise<ScaleSignature>
  /** Lee un PLU. `null` si la balanza no lo tiene. Solo lectura. */
  leerPlu(pluNumber: number): Promise<ScalePlu | null>
  /** Da de alta o pisa un PLU. Rechaza si la firma no permite escribir. */
  escribirPlu(plu: ScalePlu): Promise<void>
}
