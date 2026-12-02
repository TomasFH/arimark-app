import { describe, it, expect } from 'vitest'
import { buildFrame, readFrame, SYSTEL_FN_READ_PLU, SYSTEL_FN_SIGNATURE, SYSTEL_FN_WRITE_PLU } from '../frame'
import { findEanFormat, SYSTEL_FN_CONFIG, SystelSerialDriver, type SystelLink } from '../systelDriver'
import type { ScalePlu } from '../../scaleDriver'

const FIELD_SIGNATURE = 'F2000 C030000 S0060 P08000 A060 D0'

interface FakeScaleOptions {
  signature?: string
  silent?: boolean
  /** Cuántas veces contesta `I` antes de contestar de verdad. */
  busyTimes?: number
  /** Responde como dirección 20 aunque se le pregunte a otra. */
  replyAddress?: number
}

/** Balanza de mentira: contesta como la del local, a veces en dos pedazos. */
function fakeScale(options: FakeScaleOptions = {}) {
  const plus = new Map<string, string>()
  const opened: string[] = []
  let closed = 0
  let busy = options.busyTimes ?? 0
  const open = async (path: string): Promise<SystelLink> => {
    opened.push(path)
    let listener: ((chunk: Buffer) => void) | null = null
    const reply = (fn: number, data: string) => {
      const frame = buildFrame(options.replyAddress ?? 20, fn, data)
      const half = Math.floor(frame.length / 2)
      setTimeout(() => listener?.(frame.subarray(0, half)), 1)
      setTimeout(() => listener?.(frame.subarray(half)), 8)
    }
    return {
      onData: cb => { listener = cb },
      close: async () => { closed++ },
      write: async bytes => {
        if (options.silent) return
        const request = readFrame(bytes)
        if (!request) throw new Error('trama mal armada')
        if (busy > 0) { busy--; reply(request.fn, 'I'); return }
        if (request.fn === SYSTEL_FN_SIGNATURE) reply(request.fn, options.signature ?? FIELD_SIGNATURE)
        else if (request.fn === SYSTEL_FN_CONFIG) reply(request.fn, 'CPr=0 Sinc=0 PeP=3 E_P=23PPPPIIIIII E_U=21PPPPIIIIII')
        else if (request.fn === SYSTEL_FN_WRITE_PLU) {
          plus.set(request.data.slice(0, 4), `${request.data.slice(0, 4)}1${request.data.slice(4)}`)
          reply(request.fn, 'ACK')
        } else if (request.fn === SYSTEL_FN_READ_PLU) reply(request.fn, plus.get(request.data) ?? 'E7')
        else reply(request.fn, 'E4')
      },
    }
  }
  return { open, opened, plus, get closed() { return closed } }
}

const PLU_999: ScalePlu = { pluNumber: 999, name: 'PRUEBA 999', price: 15_000, pluCode: 999, saleType: 'weighed' }

function driver(scale: ReturnType<typeof fakeScale>, lines: string[] = []) {
  return new SystelSerialDriver({
    port: 'COM12', address: 20, sector: 2, open: scale.open,
    log: line => lines.push(line), timeoutMs: 300, quietMs: 15,
  })
}

describe('SystelSerialDriver', () => {
  it('lee la firma juntando los pedazos y cierra el puerto', async () => {
    const scale = fakeScale()
    const lines: string[] = []
    const signature = await driver(scale, lines).leerFirma()
    expect(signature).toEqual({ protocol: '0060', priceDecimals: 0, maxPlus: 8000, capacityGrams: 30000 })
    expect(scale.opened).toEqual(['COM12'])
    expect(scale.closed).toBe(1)
    // Lo que sale y lo que entra queda en el registro, en hexa.
    expect(lines.some(line => line.startsWith('→ F2  14 02 16'))).toBe(true)
    expect(lines.some(line => line.startsWith('← F2'))).toBe(true)
  })

  it('manda el PLU de prueba, lo relee y dice que quedó igual', async () => {
    const scale = fakeScale()
    const lines: string[] = []
    const result = await driver(scale, lines).probarPlu(PLU_999)
    expect(result.differences).toEqual([])
    expect(result.read?.price1).toBe(15_000)
    expect(result.read?.name).toBe('PRUEBA 999')
    expect(result.read?.management).toBe('1')
    expect(lines).toContain('La balanza guardó el PLU igual a lo enviado')
    // Un solo abrir y cerrar para toda la prueba.
    expect(scale.opened).toHaveLength(1)
    expect(scale.closed).toBe(1)
  })

  it('un PLU que no está devuelve null', async () => {
    expect(await driver(fakeScale()).leerPlu(5)).toBeNull()
  })

  it('no escribe si la balanza no es la probada (otro protocolo o con decimales)', async () => {
    const scale = fakeScale({ signature: 'F2000 C030000 S0062 P08000 A060 D2' })
    await expect(driver(scale).escribirPlu(PLU_999)).rejects.toThrow(/Solo se escribe con protocolo 0060/)
    expect(scale.plus.size).toBe(0)
    expect(scale.closed).toBe(1)
  })

  it('lee los formatos de etiqueta de la configuración', async () => {
    const config = await driver(fakeScale()).leerConfiguracion()
    expect(config.weighedFormat).toBe('23PPPPIIIIII')
    expect(config.unitFormat).toBe('21PPPPIIIIII')
  })

  it('si la balanza dice que está ocupada, vuelve a preguntar', async () => {
    const lines: string[] = []
    const signature = await driver(fakeScale({ busyTimes: 2 }), lines).leerFirma()
    expect(signature.protocol).toBe('0060')
    expect(lines.filter(line => line.includes('ocupada'))).toHaveLength(2)
  })

  it('sin respuesta avisa con un mensaje claro y suelta el puerto', async () => {
    const scale = fakeScale({ silent: true })
    await expect(driver(scale).leerFirma()).rejects.toThrow(/no contestó a la función 2/)
    expect(scale.closed).toBe(1)
  })
})

describe('findEanFormat', () => {
  it('encuentra el formato con o sin signo igual', () => {
    expect(findEanFormat('E_P=20PPPPIIIIII', 'E_P')).toBe('20PPPPIIIIII')
    expect(findEanFormat('E_U 21PPPPIIIIII', 'E_U')).toBe('21PPPPIIIIII')
    expect(findEanFormat('sin datos', 'E_P')).toBeNull()
  })
})
