import { describe, it, expect } from 'vitest'
import {
  findEanFormat,
  findSystel,
  SystelNotReadyError,
  SystelSerialDriver,
} from '../systelDriver'
import { fakeSystel } from '../__mocks__/fakeSystelLink'
import type { ScalePlu } from '../../scaleDriver'

const fakeScale = fakeSystel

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

const UNIT_997: ScalePlu = { pluNumber: 997, name: 'PRUEBA UNIDAD', price: 1_000, pluCode: 997, saleType: 'unit' }

function catalog(count: number): ScalePlu[] {
  return Array.from({ length: count }, (_, i) => ({
    pluNumber: i + 1, name: `PRODUCTO ${i + 1}`, price: 1_000 + i, pluCode: i + 1, saleType: i % 5 === 0 ? 'unit' : 'weighed',
  }))
}

describe('SystelSerialDriver — revisar antes de cargar', () => {
  it('una Systel preparada (23 y 21) está lista', async () => {
    const ready = await driver(fakeScale()).revisarParaCargar()
    expect(ready.signature.protocol).toBe('0060')
    expect(ready.config.weighedFormat).toBe('23PPPPIIIIII')
  })

  it('una Systel de fábrica (20) no se carga y explica por qué', async () => {
    const scale = fakeScale({ config: 'E_P=20PPPPIIIIII E_U=21PPPPIIIIII' })
    const error = await driver(scale).revisarParaCargar().catch(err => err)
    expect(error).toBeInstanceOf(SystelNotReadyError)
    expect(error.reason).toBe('weighed_format')
    expect(error.message).toMatch(/con 20 adelante y tienen que empezar con 23/)
    expect(scale.closed).toBe(1)
  })

  it('la etiqueta por unidad tiene que empezar con 21', async () => {
    const error = await driver(fakeScale({ config: 'E_P=23PPPPIIIIII E_U=20PPPPIIIIII' })).revisarParaCargar().catch(err => err)
    expect(error.reason).toBe('unit_format')
  })

  it('si F39 no trae el formato, no se carga', async () => {
    const error = await driver(fakeScale({ config: 'CPr=0' })).revisarParaCargar().catch(err => err)
    expect(error.reason).toBe('weighed_format')
    expect(error.message).toMatch(/No se pudo leer/)
  })

  it('con otro protocolo no se carga', async () => {
    const error = await driver(fakeScale({ signature: 'F2000 C030000 S0062 P08000 A060 D2' })).revisarParaCargar().catch(err => err)
    expect(error.reason).toBe('protocol')
  })
})

describe('SystelSerialDriver — cargar el catálogo', () => {
  it('manda y relee todo con el puerto abierto una sola vez', async () => {
    const scale = fakeScale()
    const steps: string[] = []
    const load = await driver(scale).cargarCatalogo([PLU_999, UNIT_997], (i, plu, outcome) => {
      steps.push(`${i}:${plu.pluNumber}:${outcome?.status ?? 'sending'}`)
    })
    expect(load.results.map(r => r.outcome.status)).toEqual(['ok', 'ok'])
    expect(load.stoppedEarly).toBeNull()
    expect(steps).toEqual(['0:999:sending', '0:999:ok', '1:997:sending', '1:997:ok'])
    expect(scale.opened).toHaveLength(1)
    expect(scale.closed).toBe(1)
    // F2 y F39 una vez; F61 y F62 por PLU.
    expect(scale.requests.map(r => r.fn)).toEqual([2, 39, 61, 62, 61, 62])
    expect(scale.plus.get('0997')?.slice(5, 23)).toBe('PRUEBA UNIDAD     ')
  })

  it('un PLU que la balanza guarda distinto queda marcado con el campo', async () => {
    const load = await driver(fakeScale({ garble: [997] })).cargarCatalogo([PLU_999, UNIT_997])
    expect(load.results[0]!.outcome).toEqual({ status: 'ok' })
    expect(load.results[1]!.outcome).toEqual({ status: 'differs', fields: ['name'] })
  })

  it('un PLU que la balanza rechaza no corta la carga', async () => {
    const load = await driver(fakeScale()).cargarCatalogo([{ ...PLU_999, pluNumber: 9000, pluCode: 9000 }, UNIT_997])
    expect(load.results[0]!.outcome.status).toBe('error')
    expect(load.results[1]!.outcome.status).toBe('ok')
  })

  it('si la balanza deja de contestar, corta a los tres PLUs y dice cuál fue el último', async () => {
    const scale = fakeScale({ silentAfterWrites: 2 })
    const load = await driver(scale).cargarCatalogo(catalog(10))
    expect(load.results.map(r => r.outcome.status)).toEqual(['ok', 'ok', 'error', 'error', 'error'])
    expect(load.stoppedEarly).toMatch(/dejó de contestar después del PLU 5/)
    expect(scale.closed).toBe(1)
  })

  it('una Systel en 20 no recibe ningún PLU', async () => {
    const scale = fakeScale({ config: 'E_P=20PPPPIIIIII E_U=21PPPPIIIIII' })
    await expect(driver(scale).cargarCatalogo([PLU_999])).rejects.toBeInstanceOf(SystelNotReadyError)
    expect(scale.writes).toBe(0)
  })
})

describe('findSystel', () => {
  it('prueba la dirección de la configuración y después la 0', async () => {
    const scale = fakeScale({ answersTo: [0] })
    const found = await findSystel({ ports: ['COM12'], addresses: [20, 0], open: scale.open, timeoutMs: 200 })
    expect(found).toMatchObject({ port: 'COM12', address: 0 })
    expect(scale.requests.map(r => r.address)).toEqual([20, 0])
  })

  it('saltea el COM tomado y el que no contesta', async () => {
    const scale = fakeScale({ port: 'COM7', busyPorts: ['COM3'] })
    const found = await findSystel({ ports: ['COM3', 'COM5', 'COM7'], addresses: [20, 20, 0], open: scale.open, timeoutMs: 200 })
    expect(found).toMatchObject({ port: 'COM7', address: 20 })
    // COM3 no abre: no se prueba otra dirección. COM5 abre y no contesta: se prueban las dos.
    expect(scale.requests.filter(r => r.port === 'COM5').map(r => r.address)).toEqual([20, 0])
  })

  it('si nadie contesta devuelve null', async () => {
    const scale = fakeScale({ silent: true })
    expect(await findSystel({ ports: ['COM1'], addresses: [20], open: scale.open, timeoutMs: 40 })).toBeNull()
  })
})
