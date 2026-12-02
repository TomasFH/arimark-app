/**
 * Mock de la Systel Cuora Max para tests y modo dev sin balanza.
 * NUNCA se incluye en el bundle de producción (`__mocks__` lo excluye el afterPack).
 *
 * Guarda los PLUs como los guardaría la balanza: arma F61 con el codec real
 * y responde F62 con el byte de gestión `1` (gestionado desde la PC).
 */

import type { ScaleDriver, ScalePlu, ScaleSignature } from '../../scaleDriver'
import {
  buildF61Data,
  canWritePlus,
  parseF62Data,
  scalePluFromSystelFields,
  SystelCodecError,
  systelFieldsFromScalePlu,
} from '../frame'

/** Firma vista en campo el 28/11/2026: `F2000 C030000 S0060 P08000 A060 D0`. */
export const FIELD_SIGNATURE: ScaleSignature = {
  protocol: '0060',
  priceDecimals: 0,
  maxPlus: 8000,
  capacityGrams: 30000,
}

export interface SystelMockOptions {
  signature?: ScaleSignature
  /** Sector de los PLUs. En la balanza del local es `02` (CARNICERIA). */
  sector?: number
}

export class SystelMockDriver implements ScaleDriver {
  private readonly signature: ScaleSignature
  private readonly sector: number
  /** Datos de F62 por número de PLU, tal como los devolvería la balanza. */
  private readonly memory = new Map<number, string>()

  constructor(options: SystelMockOptions = {}) {
    this.signature = options.signature ?? FIELD_SIGNATURE
    this.sector = options.sector ?? 2
  }

  async leerFirma(): Promise<ScaleSignature> {
    return { ...this.signature }
  }

  async leerPlu(pluNumber: number): Promise<ScalePlu | null> {
    const data = this.memory.get(pluNumber)
    if (data == null) return null
    return scalePluFromSystelFields(parseF62Data(data))
  }

  async escribirPlu(plu: ScalePlu): Promise<void> {
    if (!canWritePlus(this.signature)) {
      throw new SystelCodecError(
        `La balanza dice protocolo ${this.signature.protocol} y ${this.signature.priceDecimals} decimales: no se escribe`,
      )
    }
    if (plu.pluNumber > this.signature.maxPlus) {
      throw new SystelCodecError(`El PLU ${plu.pluNumber} supera los ${this.signature.maxPlus} de la balanza`)
    }
    const f61 = buildF61Data(systelFieldsFromScalePlu(plu, this.sector))
    this.memory.set(plu.pluNumber, `${f61.slice(0, 4)}1${f61.slice(4)}`)
  }
}
