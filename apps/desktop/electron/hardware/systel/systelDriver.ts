/**
 * Driver real de la Systel Cuora Max por puerto serie (USB → COM, 115200 8N1).
 *
 * Abre el puerto para cada operación y lo cierra al terminar: el cable del local
 * se pasa de una balanza a otra, así que nunca queda tomado.
 *
 * No toca nada de Kretz. Cada byte que sale y entra va al `log` que recibe,
 * para poder diagnosticar en el local.
 */

import type { ScaleDriver, ScalePlu, ScaleSignature } from '../scaleDriver'
import {
  buildF61Data,
  buildF62Request,
  buildFrame,
  canWritePlus,
  diffSystelPlu,
  parseControlResponse,
  parseF62Data,
  parseSignature,
  readFrame,
  scalePluFromSystelFields,
  SYSTEL_FN_READ_PLU,
  SYSTEL_FN_SIGNATURE,
  SYSTEL_FN_WRITE_PLU,
  systelFieldsFromScalePlu,
  SystelCodecError,
  type SystelFrame,
  type SystelPluFields,
  type SystelPluRead,
} from './frame'

/** Configuración de la balanza (F39): ahí viven los formatos de etiqueta. */
export const SYSTEL_FN_CONFIG = 39

export const SYSTEL_BAUD_RATE = 115200
const DEFAULT_TIMEOUT_MS = 3_000
/** Al buscar la balanza: una Systel enchufada contesta la firma enseguida. */
const PROBE_TIMEOUT_MS = 1_500
/** Silencio después de que cierra el XOR para dar la trama por terminada. */
const DEFAULT_QUIET_MS = 80
/** Respuesta `I` (en proceso): cuántas veces se vuelve a preguntar. */
const BUSY_RETRIES = 5
const BUSY_WAIT_MS = 300

/** Lo mínimo que el driver necesita de un puerto abierto. */
export interface SystelLink {
  write(bytes: Buffer): Promise<void>
  onData(listener: (chunk: Buffer) => void): void
  close(): Promise<void>
}

export type OpenSystelLink = (path: string) => Promise<SystelLink>

export interface SystelDriverOptions {
  port: string
  /** Dirección de la balanza. En el local respondió como 20. */
  address: number
  /** Sector de los PLUs. En la balanza del local es 2 (CARNICERIA). */
  sector: number
  open?: OpenSystelLink
  log?: (line: string) => void
  timeoutMs?: number
  quietMs?: number
}

export interface SystelConfigRead {
  /** Lo que contestó la balanza, tal cual. */
  raw: string
  /** Formato de la etiqueta pesable (`E_P`), si se encontró. Ej: `23PPPPIIIIII`. */
  weighedFormat: string | null
  /** Formato de la etiqueta unitaria (`E_U`), si se encontró. */
  unitFormat: string | null
}

export interface SystelPluTest {
  sent: SystelPluFields
  read: SystelPluRead | null
  /** Campos que la balanza guardó distinto. Vacío = quedó igual. */
  differences: (keyof SystelPluFields)[]
}

/**
 * Formatos de etiqueta que la caja sabe cobrar: PLU de 4 y pesos de 6.
 * Por peso empieza con 23 y por unidad con 21. De fábrica la Systel imprime 20,
 * que la caja confundiría con una etiqueta Kretz.
 */
export const SYSTEL_REQUIRED_WEIGHED_FORMAT = '23PPPPIIIIII'
export const SYSTEL_REQUIRED_UNIT_FORMAT = '21PPPPIIIIII'

/** Seguidas sin respuesta: la balanza se desenchufó o se apagó. Se corta la carga. */
const MAX_SILENT_PLUS = 3

export type SystelNotReadyReason = 'protocol' | 'weighed_format' | 'unit_format'

/** La balanza contesta, pero todavía no se le puede cargar el catálogo. */
export class SystelNotReadyError extends Error {
  constructor(readonly reason: SystelNotReadyReason, message: string) {
    super(message)
    this.name = 'SystelNotReadyError'
  }
}

/** La balanza no contestó a tiempo. */
export class SystelTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SystelTimeoutError'
  }
}

export interface SystelReady {
  signature: ScaleSignature
  config: SystelConfigRead
}

export type SystelLoadOutcome =
  | { status: 'ok' }
  /** La balanza aceptó el PLU pero al releerlo hay campos distintos. */
  | { status: 'differs'; fields: (keyof SystelPluFields)[] }
  | { status: 'error'; error: string }

export interface SystelCatalogLoad {
  ready: SystelReady
  results: { plu: ScalePlu; outcome: SystelLoadOutcome }[]
  /** Si la balanza dejó de contestar en el medio, por qué se cortó. Los que faltaban no están en `results`. */
  stoppedEarly: string | null
}

/** Antes de mandar cada PLU (`outcome` null) y después, con cómo quedó. */
export type SystelLoadStep = (index: number, plu: ScalePlu, outcome: SystelLoadOutcome | null) => void

/** Bytes en hexa y, al lado, lo que se puede leer como texto. */
export function describeBytes(bytes: Uint8Array): string {
  const hex = Buffer.from(bytes).toString('hex').replace(/(..)/g, '$1 ').trim()
  const text = Buffer.from(bytes).toString('latin1').replace(/[^\x20-\x7e]/g, '·')
  return `${hex}  "${text}"`
}

/** Saca un formato de 12 letras de la respuesta de F39 (`E_P=23PPPPIIIIII`). */
export function findEanFormat(raw: string, key: 'E_P' | 'E_U'): string | null {
  const match = new RegExp(`${key}\\s*[=:]?\\s*([0-9A-Z]{12})`).exec(raw)
  return match ? match[1]! : null
}

async function openSerialLink(path: string): Promise<SystelLink> {
  const { SerialPort } = await import('serialport')
  const port = new SerialPort({ path, baudRate: SYSTEL_BAUD_RATE, dataBits: 8, parity: 'none', stopBits: 1, autoOpen: false })
  await new Promise<void>((resolve, reject) => {
    port.open(err => {
      if (err) {
        reject(new Error(
          `No se pudo abrir ${path}: ${err.message}. ` +
          'Fijate que el cable esté en la Systel y que el programa de Systel y la app instalada estén cerrados.',
        ))
      } else {
        resolve()
      }
    })
  })
  return {
    write: bytes => new Promise((resolve, reject) => {
      port.write(bytes, err => {
        if (err) { reject(err); return }
        port.drain(drainErr => (drainErr ? reject(drainErr) : resolve()))
      })
    }),
    onData: listener => { port.on('data', listener) },
    close: () => new Promise(resolve => {
      if (!port.isOpen) { resolve(); return }
      port.close(() => resolve())
    }),
  }
}

/** «La etiqueta por peso empieza con 20 y tiene que empezar con 23.» */
function describeFormat(kind: string, format: string | null, expected: string): string {
  if (!format) return `No se pudo leer cómo arma la etiqueta ${kind} (tiene que empezar con ${expected}).`
  if (!format.startsWith(expected)) {
    return `Esta Systel imprime las etiquetas ${kind} con ${format.slice(0, 2)} adelante y tienen que empezar con ${expected}.`
  }
  return `La etiqueta ${kind} está armada como ${format} y la caja espera ${expected}PPPPIIIIII.`
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export class SystelSerialDriver implements ScaleDriver {
  private readonly open: OpenSystelLink
  private readonly log: (line: string) => void
  private readonly timeoutMs: number
  private readonly quietMs: number

  constructor(private readonly options: SystelDriverOptions) {
    this.open = options.open ?? openSerialLink
    this.log = options.log ?? (() => {})
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.quietMs = options.quietMs ?? DEFAULT_QUIET_MS
  }

  // -------------------------------------------------------------------------
  // Contrato
  // -------------------------------------------------------------------------

  leerFirma(): Promise<ScaleSignature> {
    return this.withLink(session => this.readSignature(session))
  }

  async leerPlu(pluNumber: number): Promise<ScalePlu | null> {
    const fields = await this.leerPluCampos(pluNumber)
    return fields ? scalePluFromSystelFields(fields) : null
  }

  escribirPlu(plu: ScalePlu): Promise<void> {
    return this.withLink(async session => { await this.writePlu(session, plu) })
  }

  // -------------------------------------------------------------------------
  // Diagnóstico
  // -------------------------------------------------------------------------

  /** F62 con todos los campos, para ver qué guardó la balanza. */
  leerPluCampos(pluNumber: number): Promise<SystelPluRead | null> {
    return this.withLink(session => this.readPluFields(session, pluNumber))
  }

  /** F39: la configuración, para ver los formatos de etiqueta. Solo lectura. */
  leerConfiguracion(): Promise<SystelConfigRead> {
    return this.withLink(session => this.readConfig(session))
  }

  /** Manda un PLU con F61, lo vuelve a leer con F62 y compara campo a campo. */
  probarPlu(plu: ScalePlu): Promise<SystelPluTest> {
    return this.withLink(async session => {
      const sent = await this.writePlu(session, plu)
      const read = await this.readPluFields(session, plu.pluNumber)
      const differences = read ? diffSystelPlu(sent, read) : []
      if (read && differences.length === 0) this.log('La balanza guardó el PLU igual a lo enviado')
      else if (read) this.log(`La balanza guardó distinto: ${differences.join(', ')}`)
      else this.log('La balanza aceptó el PLU pero al leerlo dice que no existe')
      return { sent, read, differences }
    })
  }

  // -------------------------------------------------------------------------
  // Carga del catálogo
  // -------------------------------------------------------------------------

  /**
   * Solo lectura (F2 y F39): ¿se le puede cargar el catálogo?
   * Lanza `SystelNotReadyError` si el protocolo no es el probado o si las
   * etiquetas no salen con 23 (peso) y 21 (unidad).
   */
  revisarParaCargar(): Promise<SystelReady> {
    return this.withLink(session => this.checkReady(session))
  }

  /**
   * Carga masiva con el puerto abierto una sola vez. Revisa la balanza igual
   * que `revisarParaCargar` y después, por cada PLU, F61 y relectura con F62.
   * Un PLU que falla no corta la carga; tres seguidos sin respuesta, sí.
   */
  cargarCatalogo(plus: readonly ScalePlu[], onStep?: SystelLoadStep): Promise<SystelCatalogLoad> {
    return this.withLink(async session => {
      const ready = await this.checkReady(session)
      const results: SystelCatalogLoad['results'] = []
      let silent = 0
      let stoppedEarly: string | null = null

      for (let i = 0; i < plus.length; i++) {
        const plu = plus[i]!
        onStep?.(i, plu, null)
        let outcome: SystelLoadOutcome
        try {
          const sent = await this.sendPlu(session, plu, ready.signature)
          const read = await this.readPluFields(session, plu.pluNumber)
          if (!read) {
            outcome = { status: 'error', error: 'La balanza lo aceptó pero al releerlo dice que no existe' }
          } else {
            const fields = diffSystelPlu(sent, read)
            outcome = fields.length === 0 ? { status: 'ok' } : { status: 'differs', fields }
          }
          silent = 0
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          outcome = { status: 'error', error: message }
          silent = err instanceof SystelTimeoutError ? silent + 1 : 0
        }
        results.push({ plu, outcome })
        onStep?.(i, plu, outcome)

        if (silent >= MAX_SILENT_PLUS) {
          stoppedEarly =
            `La balanza dejó de contestar después del PLU ${plu.pluNumber}. ` +
            'Revisá que siga enchufada y prendida, y volvé a cargar.'
          this.log(`✗ ${stoppedEarly}`)
          break
        }
      }
      return { ready, results, stoppedEarly }
    })
  }

  // -------------------------------------------------------------------------
  // Operaciones sobre un puerto abierto
  // -------------------------------------------------------------------------

  private async readConfig(session: SystelSession): Promise<SystelConfigRead> {
    const frame = await session.exchange(SYSTEL_FN_CONFIG, '')
    this.throwOnControlError(frame, 'leer la configuración')
    return {
      raw: frame.data,
      weighedFormat: findEanFormat(frame.data, 'E_P'),
      unitFormat: findEanFormat(frame.data, 'E_U'),
    }
  }

  private async checkReady(session: SystelSession): Promise<SystelReady> {
    const signature = await this.readSignature(session)
    if (!canWritePlus(signature)) {
      throw new SystelNotReadyError(
        'protocol',
        `Esta Systel dice protocolo ${signature.protocol} y precios con ${signature.priceDecimals} decimales. ` +
        'La app solo sabe cargar Systel con protocolo 0060 y precios sin decimales. No se cargó nada.',
      )
    }
    const config = await this.readConfig(session)
    if (config.weighedFormat !== SYSTEL_REQUIRED_WEIGHED_FORMAT) {
      throw new SystelNotReadyError(
        'weighed_format',
        `${describeFormat('por peso', config.weighedFormat, '23')} ` +
        'Antes de cargarla hay que prepararla con la guía de la Systel (lo hace el desarrollador). No se cargó nada.',
      )
    }
    if (config.unitFormat !== SYSTEL_REQUIRED_UNIT_FORMAT) {
      throw new SystelNotReadyError(
        'unit_format',
        `${describeFormat('por unidad', config.unitFormat, '21')} ` +
        'Antes de cargarla hay que prepararla con la guía de la Systel (lo hace el desarrollador). No se cargó nada.',
      )
    }
    this.log(`Etiquetas: por peso ${config.weighedFormat}, por unidad ${config.unitFormat}`)
    return { signature, config }
  }

  private async readSignature(session: SystelSession): Promise<ScaleSignature> {
    const frame = await session.exchange(SYSTEL_FN_SIGNATURE, '')
    this.throwOnControlError(frame, 'leer la firma')
    const signature = parseSignature(frame.data)
    if (!signature) throw new SystelCodecError(`La firma no se entiende: "${frame.data}"`)
    this.log(
      `Firma: protocolo ${signature.protocol}, ${signature.priceDecimals} decimales, ` +
      `${signature.maxPlus} PLUs, ${signature.capacityGrams / 1000} kg`,
    )
    return signature
  }

  private async readPluFields(session: SystelSession, pluNumber: number): Promise<SystelPluRead | null> {
    const frame = await session.exchange(SYSTEL_FN_READ_PLU, buildF62Request(pluNumber))
    const control = parseControlResponse(frame.data)
    if (control?.kind === 'error' && control.code === 7) {
      this.log(`El PLU ${pluNumber} no está en la balanza`)
      return null
    }
    this.throwOnControlError(frame, `leer el PLU ${pluNumber}`)
    return parseF62Data(frame.data)
  }

  private async writePlu(session: SystelSession, plu: ScalePlu): Promise<SystelPluFields> {
    const signature = await this.readSignature(session)
    return this.sendPlu(session, plu, signature)
  }

  /** F61 con la firma ya leída. Devuelve lo que se mandó, para compararlo. */
  private async sendPlu(session: SystelSession, plu: ScalePlu, signature: ScaleSignature): Promise<SystelPluFields> {
    if (!canWritePlus(signature)) {
      throw new SystelCodecError(
        `La balanza dice protocolo ${signature.protocol} y ${signature.priceDecimals} decimales. ` +
        'Solo se escribe con protocolo 0060 y 0 decimales, que es lo probado.',
      )
    }
    if (plu.pluNumber > signature.maxPlus) {
      throw new SystelCodecError(`El PLU ${plu.pluNumber} supera los ${signature.maxPlus} de la balanza`)
    }
    const fields = systelFieldsFromScalePlu(plu, this.options.sector)
    const frame = await session.exchange(SYSTEL_FN_WRITE_PLU, buildF61Data(fields))
    const control = parseControlResponse(frame.data)
    if (control?.kind !== 'ack') {
      this.throwOnControlError(frame, `mandar el PLU ${plu.pluNumber}`)
      throw new SystelCodecError(`La balanza no contestó ACK al PLU ${plu.pluNumber}: "${frame.data}"`)
    }
    this.log(`PLU ${plu.pluNumber} aceptado (ACK)`)
    return fields
  }

  private throwOnControlError(frame: SystelFrame, what: string): void {
    const control = parseControlResponse(frame.data)
    if (control?.kind === 'error') {
      throw new SystelCodecError(`La balanza contestó E${control.code} al ${what}: ${control.message}`)
    }
  }

  private async withLink<T>(work: (session: SystelSession) => Promise<T>): Promise<T> {
    const { port, address } = this.options
    this.log(`Abriendo ${port} (dirección ${address}, ${SYSTEL_BAUD_RATE})`)
    const link = await this.open(port)
    const session = new SystelSession(link, address, this.log, this.timeoutMs, this.quietMs)
    try {
      return await work(session)
    } finally {
      await link.close()
      this.log(`Puerto ${port} cerrado`)
    }
  }
}

export interface SystelFound {
  port: string
  address: number
  signature: ScaleSignature
}

export interface FindSystelOptions {
  ports: readonly string[]
  /** En orden: la de `business.json` primero y después 0. Las repetidas se prueban una vez. */
  addresses: readonly number[]
  open?: OpenSystelLink
  log?: (line: string) => void
  timeoutMs?: number
  quietMs?: number
}

/**
 * Busca una Systel preguntando la firma (F2), que es solo lectura.
 * Un COM que no abre o no contesta se saltea. Devuelve la primera que contesta.
 */
export async function findSystel(options: FindSystelOptions): Promise<SystelFound | null> {
  const log = options.log ?? (() => {})
  const addresses = [...new Set(options.addresses)]
  for (const port of options.ports) {
    for (const address of addresses) {
      const driver = new SystelSerialDriver({
        port,
        address,
        sector: 0,
        log,
        timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
        ...(options.quietMs !== undefined ? { quietMs: options.quietMs } : {}),
        ...(options.open ? { open: options.open } : {}),
      })
      try {
        const signature = await driver.leerFirma()
        log(`Systel encontrada en ${port}, dirección ${address}`)
        return { port, address, signature }
      } catch (err) {
        log(`${port} dirección ${address}: no contestó como Systel (${err instanceof Error ? err.message : String(err)})`)
        // Si el COM ni abre, no tiene sentido probar otra dirección.
        if (!(err instanceof SystelTimeoutError) && !(err instanceof SystelCodecError)) break
      }
    }
  }
  return null
}

/** Una conversación sobre un puerto abierto: pregunta, junta bytes y espera que cierre el XOR. */
class SystelSession {
  private rx: Buffer = Buffer.alloc(0)
  private onChunk: (() => void) | null = null

  constructor(
    private readonly link: SystelLink,
    private readonly address: number,
    private readonly log: (line: string) => void,
    private readonly timeoutMs: number,
    private readonly quietMs: number,
  ) {
    link.onData(chunk => {
      this.rx = Buffer.concat([this.rx, chunk])
      this.onChunk?.()
    })
  }

  async exchange(fn: number, data: string): Promise<SystelFrame> {
    for (let attempt = 0; ; attempt++) {
      const frame = await this.exchangeOnce(fn, data)
      if (parseControlResponse(frame.data)?.kind !== 'busy' || attempt >= BUSY_RETRIES) return frame
      this.log(`La balanza dice que está ocupada (I). Reintento ${attempt + 1} de ${BUSY_RETRIES}`)
      await sleep(BUSY_WAIT_MS)
    }
  }

  private async exchangeOnce(fn: number, data: string): Promise<SystelFrame> {
    const request = buildFrame(this.address, fn, data)
    this.rx = Buffer.alloc(0)
    const response = this.waitFrame(fn)
    this.log(`→ F${fn}  ${describeBytes(request)}`)
    await this.link.write(request)
    const frame = await response
    if (frame.fn !== fn) this.log(`Ojo: preguntamos F${fn} y la respuesta dice F${frame.fn}`)
    return frame
  }

  /**
   * La balanza no manda fin de trama y las respuestas largas llegan en pedazos.
   * La trama está completa cuando cierra el XOR y después hay un rato de silencio.
   */
  private waitFrame(fn: number): Promise<SystelFrame> {
    return new Promise((resolve, reject) => {
      let quiet: ReturnType<typeof setTimeout> | null = null
      const finish = () => {
        clearTimeout(deadline)
        if (quiet) clearTimeout(quiet)
        this.onChunk = null
      }
      const deadline = setTimeout(() => {
        finish()
        const got = this.rx.length > 0 ? ` Llegó: ${describeBytes(this.rx)}` : ' No llegó nada.'
        this.log(`✗ F${fn} sin respuesta completa en ${this.timeoutMs} ms.${got}`)
        reject(new SystelTimeoutError(
          `La balanza no contestó a la función ${fn} en ${this.timeoutMs / 1000} s.` +
          (this.rx.length > 0 ? ' Llegó una respuesta incompleta (ver registro).' : ' Revisá el COM, la dirección y el cable.'),
        ))
      }, this.timeoutMs)
      this.onChunk = () => {
        if (quiet) clearTimeout(quiet)
        if (!readFrame(this.rx)) return
        quiet = setTimeout(() => {
          const frame = readFrame(this.rx)
          if (!frame) return
          finish()
          this.log(`← F${frame.fn}  ${describeBytes(this.rx)}`)
          resolve(frame)
        }, this.quietMs)
      }
    })
  }
}
