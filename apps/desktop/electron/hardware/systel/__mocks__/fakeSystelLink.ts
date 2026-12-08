/**
 * Systel de mentira a nivel de bytes, para los tests del driver y de la carga.
 * Contesta como la balanza del local (a veces en dos pedazos) y guarda los PLUs.
 * NUNCA se incluye en el bundle de producción (`__mocks__` lo excluye el afterPack).
 */

import { buildFrame, readFrame, SYSTEL_FN_READ_PLU, SYSTEL_FN_SIGNATURE, SYSTEL_FN_WRITE_PLU } from '../frame'
import type { SystelLink } from '../systelDriver'

/** F39 se pide con la función 39 (no se importa del driver para no hacer un ciclo). */
const FN_CONFIG = 39

export const FAKE_FIELD_SIGNATURE = 'F2000 C030000 S0060 P08000 A060 D0'
export const FAKE_READY_CONFIG = 'CPr=0 Sinc=0 PeP=3 E_P=23PPPPIIIIII E_U=21PPPPIIIIII'

export interface FakeSystelOptions {
  signature?: string
  config?: string
  silent?: boolean
  /** Cuántas veces contesta `I` antes de contestar de verdad. */
  busyTimes?: number
  /** Dirección con la que contesta. Por defecto 20. */
  replyAddress?: number
  /** Solo contesta si le preguntan a estas direcciones. Por defecto, a todas. */
  answersTo?: number[]
  /** COM donde está enchufada. En los demás, abrir funciona pero nadie contesta. */
  port?: string
  /** COM que ni abren (otro programa los tiene tomados). */
  busyPorts?: string[]
  /** PLUs que guarda con otro nombre, para simular que no quedó igual. */
  garble?: number[]
  /** Después de tantos F61 deja de contestar (se desenchufó). */
  silentAfterWrites?: number
}

export function fakeSystel(options: FakeSystelOptions = {}) {
  const plus = new Map<string, string>()
  const opened: string[] = []
  const requests: { port: string; address: number; fn: number }[] = []
  let closed = 0
  let writes = 0
  let busy = options.busyTimes ?? 0
  let unplugged = false

  const open = async (path: string): Promise<SystelLink> => {
    if (options.busyPorts?.includes(path)) throw new Error(`No se pudo abrir ${path}: Access denied`)
    opened.push(path)
    let listener: ((chunk: Buffer) => void) | null = null
    const reply = (fn: number, data: string) => {
      const frame = buildFrame(options.replyAddress ?? 20, fn, data)
      const half = Math.floor(frame.length / 2)
      setTimeout(() => listener?.(frame.subarray(0, half)), 1)
      setTimeout(() => listener?.(frame.subarray(half)), 4)
    }
    return {
      onData: cb => { listener = cb },
      close: async () => { closed++ },
      write: async bytes => {
        const request = readFrame(bytes)
        if (!request) throw new Error('trama mal armada')
        const address = bytes[0]!
        requests.push({ port: path, address, fn: request.fn })
        if (options.silent) return
        if (options.port && path !== options.port) return
        if (options.answersTo && !options.answersTo.includes(address)) return
        if (request.fn === SYSTEL_FN_WRITE_PLU && options.silentAfterWrites !== undefined && writes >= options.silentAfterWrites) {
          unplugged = true
        }
        if (unplugged) return
        if (busy > 0) { busy--; reply(request.fn, 'I'); return }
        if (request.fn === SYSTEL_FN_SIGNATURE) reply(request.fn, options.signature ?? FAKE_FIELD_SIGNATURE)
        else if (request.fn === FN_CONFIG) reply(request.fn, options.config ?? FAKE_READY_CONFIG)
        else if (request.fn === SYSTEL_FN_WRITE_PLU) {
          writes++
          const plu = request.data.slice(0, 4)
          let stored = `${plu}1${request.data.slice(4)}`
          if (options.garble?.includes(Number(plu))) stored = `${stored.slice(0, 5)}OTRO NOMBRE       ${stored.slice(23)}`
          plus.set(plu, stored)
          reply(request.fn, 'ACK')
        } else if (request.fn === SYSTEL_FN_READ_PLU) reply(request.fn, plus.get(request.data) ?? 'E7')
        else reply(request.fn, 'E4')
      },
    }
  }

  return {
    open,
    opened,
    plus,
    requests,
    get closed() { return closed },
    get writes() { return writes },
  }
}
