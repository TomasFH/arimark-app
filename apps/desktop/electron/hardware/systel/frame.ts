/**
 * Codec de tramas de la Systel Cuora Max (protocolo 0060, PDF V6.0).
 *
 * Trama, en los dos sentidos:
 *   [dirección 1 byte] [función 1 byte] [datos ASCII/Latin-1] [XOR 1 byte]
 * Dirección y función son bytes con el valor numérico (función 61 = 0x3D).
 * No hay byte de fin: la trama está completa cuando el XOR cierra.
 *
 * Solo arma y lee bytes. No abre puertos ni escribe logs: eso es del driver.
 * Referencia: docs/SYSTEL_CUORA_MAX_PROTOCOLO.md, sección 0.
 */

import type { ScalePlu, ScaleSignature } from '../scaleDriver'
import { isSystelName, SYSTEL_NAME_LENGTH } from './systelName'

export const SYSTEL_FN_SIGNATURE = 2
export const SYSTEL_FN_WRITE_PLU = 61
export const SYSTEL_FN_READ_PLU = 62

/** Único protocolo validado en campo (28/11/2026). */
export const SYSTEL_VALIDATED_PROTOCOL = '0060'

/** Largo de los datos de F61 sin ingredientes. */
export const F61_DATA_LENGTH = 155
/** F62 devuelve lo mismo que F61 más un byte de gestión después del número de PLU. */
export const F62_DATA_LENGTH = F61_DATA_LENGTH + 1
/** Largo del bloque de ingredientes cuando el PLU dice `S`. */
export const SYSTEL_INGREDIENTS_LENGTH = 100

export const SYSTEL_MAX_PRICE = 999_999
export const SYSTEL_MAX_PLU_CODE = 99_997

/** Tipo de EAN `0`: el PDF lo llama «EAN General». */
export const SYSTEL_EAN_TYPE_GENERAL = 0
/**
 * Formato de 12 letras que dio ACK el 28/11. Hasta escanear una etiqueta impresa
 * con el prefijo 23 ya puesto en la balanza, el codec repite lo validado.
 */
export const SYSTEL_EAN_FORMAT_VALIDATED = '20PPPPIIIIII'

export class SystelCodecError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SystelCodecError'
  }
}

// ---------------------------------------------------------------------------
// Trama
// ---------------------------------------------------------------------------

export interface SystelFrame {
  address: number
  fn: number
  data: string
}

export function xorChecksum(bytes: Uint8Array): number {
  let xor = 0
  for (const byte of bytes) xor ^= byte
  return xor
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new SystelCodecError(`${label} fuera de rango: ${value}`)
  }
}

export function buildFrame(address: number, fn: number, data = ''): Buffer {
  assertByte(address, 'Dirección')
  assertByte(fn, 'Función')
  const body = Buffer.concat([Buffer.from([address, fn]), Buffer.from(data, 'latin1')])
  return Buffer.concat([body, Buffer.from([xorChecksum(body)])])
}

/**
 * Lee una trama completa. Devuelve `null` si todavía no cierra el XOR:
 * la balanza manda respuestas largas en pedazos y hay que seguir juntando bytes.
 */
export function readFrame(bytes: Uint8Array): SystelFrame | null {
  if (bytes.length < 3) return null
  const body = bytes.subarray(0, bytes.length - 1)
  if (xorChecksum(body) !== bytes[bytes.length - 1]) return null
  return {
    address: bytes[0]!,
    fn: bytes[1]!,
    data: Buffer.from(bytes.subarray(2, bytes.length - 1)).toString('latin1'),
  }
}

export type SystelControlResponse =
  | { kind: 'ack' }
  | { kind: 'busy' }
  | { kind: 'error'; code: number; message: string }

const CONTROL_ERRORS: Record<number, string> = {
  1: 'XOR incorrecto',
  2: 'Buffer de recepción lleno',
  3: 'Se desatendieron datos',
  4: 'Función desconocida',
  5: 'Sobran o faltan datos',
  6: 'Dato fuera de límites',
  7: 'El dato pedido no existe',
  8: 'Contenido inválido',
  9: 'Desborde de un acumulador de ventas',
}

/** `ACK`, `I` (en proceso) o `E1`…`E9`. `null` si los datos son otra cosa. */
export function parseControlResponse(data: string): SystelControlResponse | null {
  if (data === 'ACK') return { kind: 'ack' }
  if (data === 'I') return { kind: 'busy' }
  const match = /^E([1-9])$/.exec(data)
  if (!match) return null
  const code = Number(match[1])
  return { kind: 'error', code, message: CONTROL_ERRORS[code]! }
}

// ---------------------------------------------------------------------------
// F2 — firma
// ---------------------------------------------------------------------------

const SIGNATURE_PATTERN = /C(\d{6})S(\d{4})P(\d{5})A(\d{3})D(\d)/

/**
 * Ejemplo de campo: `F2000 C030000 S0060 P08000 A060 D0`
 * (30 kg, protocolo 0060, 8000 PLUs, 60 accesos directos, 0 decimales).
 */
export function parseSignature(data: string): ScaleSignature | null {
  const match = SIGNATURE_PATTERN.exec(data.replace(/\s+/g, ''))
  if (!match) return null
  return {
    capacityGrams: Number(match[1]),
    protocol: match[2]!,
    maxPlus: Number(match[3]),
    priceDecimals: Number(match[5]),
  }
}

/** F61 solo con el protocolo validado y precios en pesos enteros (`D0`). */
export function canWritePlus(signature: ScaleSignature): boolean {
  return signature.protocol === SYSTEL_VALIDATED_PROTOCOL && signature.priceDecimals === 0
}

// ---------------------------------------------------------------------------
// F61 / F62 — PLU
// ---------------------------------------------------------------------------

export type SystelSaleType = 'P' | 'U' | 'E' | 'C'
export type SystelEanType = 0 | 1 | 2 | 3
/** `0` balanza, `1` PC, `2` modificado en la balanza. */
export type SystelManagement = '0' | '1' | '2'

/** Los campos de F61 que la app usa. El resto va en ceros o `N`. */
export interface SystelPluFields {
  pluNumber: number
  name: string
  price1: number
  price2: number
  pluCode: number
  sector: number
  expiryDays: number
  saleType: SystelSaleType
  tareGrams: number
  eanType: SystelEanType
  eanFormat: string
}

export interface SystelPluRead extends SystelPluFields {
  management: SystelManagement
}

type F61FieldKey =
  | 'pluNumber' | 'name' | 'price1' | 'price2' | 'pluCode' | 'sector' | 'expiryDays'
  | 'saleType' | 'tareGrams' | 'waterPercent' | 'hasNutrition' | 'portionDescription'
  | 'nutritionValues' | 'origin' | 'conservation' | 'recipe' | 'lotNumber'
  | 'eanType' | 'eanFormat' | 'hasIngredients'

/** Layout V6.0 de F61, en orden. La suma de anchos es 155. */
const F61_LAYOUT: readonly { key: F61FieldKey; width: number }[] = [
  { key: 'pluNumber', width: 4 },
  { key: 'name', width: SYSTEL_NAME_LENGTH },
  { key: 'price1', width: 6 },
  { key: 'price2', width: 6 },
  { key: 'pluCode', width: 5 },
  { key: 'sector', width: 2 },
  { key: 'expiryDays', width: 4 },
  { key: 'saleType', width: 1 },
  { key: 'tareGrams', width: 4 },
  { key: 'waterPercent', width: 4 },
  { key: 'hasNutrition', width: 1 },
  { key: 'portionDescription', width: 30 },
  { key: 'nutritionValues', width: 32 },
  { key: 'origin', width: 4 },
  { key: 'conservation', width: 4 },
  { key: 'recipe', width: 4 },
  { key: 'lotNumber', width: 12 },
  { key: 'eanType', width: 1 },
  { key: 'eanFormat', width: 12 },
  { key: 'hasIngredients', width: 1 },
]

/** Offset de cada campo dentro de los datos de F61. */
export const F61_OFFSETS: Readonly<Record<F61FieldKey, number>> = (() => {
  const offsets = {} as Record<F61FieldKey, number>
  let offset = 0
  for (const { key, width } of F61_LAYOUT) {
    offsets[key] = offset
    offset += width
  }
  if (offset !== F61_DATA_LENGTH) {
    throw new SystelCodecError(`Layout F61 suma ${offset}, se esperaban ${F61_DATA_LENGTH}`)
  }
  return offsets
})()

const F61_WIDTHS = Object.fromEntries(
  F61_LAYOUT.map(({ key, width }) => [key, width]),
) as Readonly<Record<F61FieldKey, number>>

const SALE_TYPES: readonly SystelSaleType[] = ['P', 'U', 'E', 'C']
const EAN_FORMAT_PATTERN = /^[0-9A-Z]{12}$/

function digits(value: number, width: number, label: string, min = 0): string {
  const max = 10 ** width - 1
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SystelCodecError(`${label} fuera de rango (${min} a ${max}): ${value}`)
  }
  return String(value).padStart(width, '0')
}

function encodeF61Fields(plu: SystelPluFields): Record<F61FieldKey, string> {
  if (!isSystelName(plu.name)) {
    throw new SystelCodecError(`Nombre no apto para la balanza: "${plu.name}"`)
  }
  if (plu.pluCode > SYSTEL_MAX_PLU_CODE) {
    throw new SystelCodecError(`Código de PLU fuera de rango (1 a ${SYSTEL_MAX_PLU_CODE}): ${plu.pluCode}`)
  }
  if (!SALE_TYPES.includes(plu.saleType)) {
    throw new SystelCodecError(`Tipo de venta inválido: ${plu.saleType}`)
  }
  if (!EAN_FORMAT_PATTERN.test(plu.eanFormat)) {
    throw new SystelCodecError(`Formato EAN inválido: ${plu.eanFormat}`)
  }
  return {
    pluNumber: digits(plu.pluNumber, 4, 'Número de PLU', 1),
    name: plu.name.padEnd(SYSTEL_NAME_LENGTH, ' '),
    price1: digits(plu.price1, 6, 'Precio lista 1'),
    price2: digits(plu.price2, 6, 'Precio lista 2'),
    pluCode: digits(plu.pluCode, 5, 'Código de PLU', 1),
    sector: digits(plu.sector, 2, 'Sector', 1),
    expiryDays: digits(plu.expiryDays, 4, 'Días de vencimiento'),
    saleType: plu.saleType,
    tareGrams: digits(plu.tareGrams, 4, 'Tara'),
    waterPercent: '0000',
    hasNutrition: 'N',
    portionDescription: '0'.repeat(30),
    nutritionValues: '0'.repeat(32),
    origin: '0000',
    conservation: '0000',
    recipe: '0000',
    lotNumber: '0'.repeat(12),
    eanType: digits(plu.eanType, 1, 'Tipo de EAN'),
    eanFormat: plu.eanFormat,
    hasIngredients: 'N',
  }
}

/** Datos de F61 (155 bytes, sin ingredientes), armados campo por campo. */
export function buildF61Data(plu: SystelPluFields): string {
  const encoded = encodeF61Fields(plu)
  const data = F61_LAYOUT.map(({ key }) => encoded[key]).join('')
  if (data.length !== F61_DATA_LENGTH) {
    throw new SystelCodecError(`F61 armó ${data.length} bytes, se esperaban ${F61_DATA_LENGTH}`)
  }
  return data
}

function numberAt(value: string, label: string): number {
  if (!/^\d+$/.test(value)) throw new SystelCodecError(`${label} no es numérico: "${value}"`)
  return Number(value)
}

/**
 * Lee la respuesta de F62. Mismo layout que F61 con un byte de gestión
 * después del número de PLU. Si el PLU tiene ingredientes, vienen 100 bytes más y se ignoran.
 */
export function parseF62Data(data: string): SystelPluRead {
  const hasIngredients = data.length === F62_DATA_LENGTH + SYSTEL_INGREDIENTS_LENGTH
  if (data.length !== F62_DATA_LENGTH && !hasIngredients) {
    throw new SystelCodecError(`F62 trajo ${data.length} bytes, se esperaban ${F62_DATA_LENGTH}`)
  }
  const management = data[4]!
  if (management !== '0' && management !== '1' && management !== '2') {
    throw new SystelCodecError(`Byte de gestión inválido: "${management}"`)
  }
  // Sin el byte de gestión, el resto se lee con los mismos offsets que F61.
  const f61 = data.slice(0, 4) + data.slice(5, F62_DATA_LENGTH)
  const field = (key: F61FieldKey): string =>
    f61.slice(F61_OFFSETS[key], F61_OFFSETS[key] + F61_WIDTHS[key])
  const ingredientsFlag = field('hasIngredients')
  if ((ingredientsFlag === 'S') !== hasIngredients) {
    throw new SystelCodecError(`F62 dice ingredientes "${ingredientsFlag}" y trajo ${data.length} bytes`)
  }
  const saleType = field('saleType')
  if (!SALE_TYPES.includes(saleType as SystelSaleType)) {
    throw new SystelCodecError(`Tipo de venta inválido: "${saleType}"`)
  }
  const eanType = parseEanTypeByte(field('eanType'))
  return {
    pluNumber: numberAt(field('pluNumber'), 'Número de PLU'),
    management,
    name: field('name').trimEnd(),
    price1: numberAt(field('price1'), 'Precio lista 1'),
    price2: numberAt(field('price2'), 'Precio lista 2'),
    pluCode: numberAt(field('pluCode'), 'Código de PLU'),
    sector: numberAt(field('sector'), 'Sector'),
    expiryDays: numberAt(field('expiryDays'), 'Días de vencimiento'),
    saleType: saleType as SystelSaleType,
    tareGrams: numberAt(field('tareGrams'), 'Tara'),
    eanType: eanType as SystelEanType,
    eanFormat: field('eanFormat'),
  }
}

/**
 * Tipo de EAN leído con F62. Se manda como letra (`'0'`), pero la balanza lo
 * devuelve como byte crudo (`0x00`): visto en el local el 8/12/2026.
 * Se aceptan las dos formas.
 */
function parseEanTypeByte(value: string): SystelEanType {
  const code = value.charCodeAt(0)
  const eanType = code <= 3 ? code : Number(value)
  if (value.length !== 1 || !Number.isInteger(eanType) || eanType < 0 || eanType > 3) {
    throw new SystelCodecError(`Tipo de EAN inválido: byte 0x${code.toString(16).padStart(2, '0')}`)
  }
  return eanType as SystelEanType
}

/** Datos de la pregunta F62: el número de PLU en 4 dígitos. */
export function buildF62Request(pluNumber: number): string {
  return digits(pluNumber, 4, 'Número de PLU', 1)
}

const COMPARED_FIELDS: readonly (keyof SystelPluFields)[] = [
  'pluNumber', 'name', 'price1', 'price2', 'pluCode', 'sector',
  'expiryDays', 'saleType', 'tareGrams', 'eanType', 'eanFormat',
]

/** Campos que la balanza guardó distinto de lo enviado. Vacío = todo igual. */
export function diffSystelPlu(sent: SystelPluFields, read: SystelPluFields): (keyof SystelPluFields)[] {
  return COMPARED_FIELDS.filter(key => sent[key] !== read[key])
}

// ---------------------------------------------------------------------------
// Conversión con el contrato de la app
// ---------------------------------------------------------------------------

/** PLU de la app → campos F61. Mismo precio en las dos listas. */
export function systelFieldsFromScalePlu(plu: ScalePlu, sector: number): SystelPluFields {
  if (plu.price > SYSTEL_MAX_PRICE) {
    throw new SystelCodecError(`El precio ${plu.price} no entra en 6 dígitos (tope ${SYSTEL_MAX_PRICE})`)
  }
  return {
    pluNumber: plu.pluNumber,
    name: plu.name,
    price1: plu.price,
    price2: plu.price,
    pluCode: plu.pluCode,
    sector,
    expiryDays: 0,
    saleType: plu.saleType === 'unit' ? 'U' : 'P',
    tareGrams: 0,
    eanType: SYSTEL_EAN_TYPE_GENERAL,
    eanFormat: SYSTEL_EAN_FORMAT_VALIDATED,
  }
}

/** Campos leídos con F62 → PLU de la app. Unitario = `U`; el resto se vende por peso. */
export function scalePluFromSystelFields(fields: SystelPluFields): ScalePlu {
  return {
    pluNumber: fields.pluNumber,
    name: fields.name,
    price: fields.price1,
    pluCode: fields.pluCode,
    saleType: fields.saleType === 'U' ? 'unit' : 'weighed',
  }
}
