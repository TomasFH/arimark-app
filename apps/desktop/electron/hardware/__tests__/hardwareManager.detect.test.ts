import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}))

vi.mock('../../ipc/hardwareStatus.handler', () => ({
  setHardwareStatus: vi.fn(),
}))

const setSecretMock = vi.hoisted(() => vi.fn())

vi.mock('../../secureStorage', () => ({
  getSecret: vi.fn(() => null),
  setSecret: (...args: unknown[]) => setSecretMock(...args),
  SECRET_KEYS: { KRETZ_PORT: 'kretz-port' },
}))

// Driver real simulado: al conectar emite 'connected' como el real.
class FakeRealDriver extends EventEmitter {
  connect = vi.fn(async () => {
    this.emit('connected')
  })
  disconnect = vi.fn(async () => {})
  isConnected = vi.fn(() => true)
  testLink = vi.fn(async () => true)
}
const realDriverInstances: FakeRealDriver[] = []

vi.mock('../kretz/kretzDriver', () => ({
  KretzRealDriver: vi.fn().mockImplementation(() => {
    const d = new FakeRealDriver()
    realDriverInstances.push(d)
    return d
  }),
}))

const detectKretzPortMock = vi.fn()
const listSerialPortsMock = vi.fn()
const probeKretzPortMock = vi.fn()
vi.mock('../kretz/portDetect', () => ({
  detectKretzPort: (...args: unknown[]) => detectKretzPortMock(...args),
  listSerialPorts: (...args: unknown[]) => listSerialPortsMock(...args),
  probeKretzPort: (...args: unknown[]) => probeKretzPortMock(...args),
}))

import { HardwareManager, KRETZ_PORT_WATCH_MS } from '../hardwareManager'
import type { KretzDriver } from '../kretz/kretzDriver.interface'
import { setHardwareStatus } from '../../ipc/hardwareStatus.handler'

function makeStubDriver(): EventEmitter & {
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  isConnected: ReturnType<typeof vi.fn>
  testLink: ReturnType<typeof vi.fn>
} {
  const e = new EventEmitter() as EventEmitter & {
    connect: ReturnType<typeof vi.fn>
    disconnect: ReturnType<typeof vi.fn>
    isConnected: ReturnType<typeof vi.fn>
    testLink: ReturnType<typeof vi.fn>
  }
  e.connect = vi.fn(async () => {})
  e.disconnect = vi.fn(async () => {})
  e.isConnected = vi.fn(() => false)
  e.testLink = vi.fn(async () => true)
  return e
}

function asDriver(driver: EventEmitter): KretzDriver {
  return driver as unknown as KretzDriver
}

beforeEach(() => {
  vi.clearAllMocks()
  detectKretzPortMock.mockReset()
  listSerialPortsMock.mockReset()
  probeKretzPortMock.mockReset()
  listSerialPortsMock.mockResolvedValue([])
  probeKretzPortMock.mockResolvedValue(false)
  realDriverInstances.length = 0
  delete process.env['KRETZ_PORT']
  delete process.env['KRETZ_AUTOPROBE']
  process.env['APP_ENV'] = 'dev'
})

describe('HardwareManager — setKretzPort', () => {
  it('crea un driver real nuevo en el puerto dado y reconecta', async () => {
    const initial = makeStubDriver()
    const manager = new HardwareManager(asDriver(initial))

    await manager.setKretzPort('COM11')

    expect(initial.disconnect).toHaveBeenCalled()
    expect(realDriverInstances).toHaveLength(1)
    expect(realDriverInstances[0].connect).toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM11')
    expect(setHardwareStatus).toHaveBeenCalledWith(expect.objectContaining({ scale: 'connected' }))
  })
})

describe('HardwareManager — detectAndConnectKretz', () => {
  it('devuelve el puerto detectado y lo conecta', async () => {
    detectKretzPortMock.mockResolvedValue('COM11')
    const initial = makeStubDriver()
    const manager = new HardwareManager(asDriver(initial))

    const result = await manager.detectAndConnectKretz()

    expect(result).toBe('COM11')
    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM11')
    expect(realDriverInstances).toHaveLength(1)
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
  })

  it('devuelve null si no detecta ninguna balanza y no cambia el puerto', async () => {
    detectKretzPortMock.mockResolvedValue(null)
    const initial = makeStubDriver()
    const manager = new HardwareManager(asDriver(initial))

    const result = await manager.detectAndConnectKretz()

    expect(result).toBeNull()
    expect(realDriverInstances).toHaveLength(0)
    expect(manager.getKretzPort()).toBeNull()

    // Limpia el timer de reconexión que se programa al no detectar nada.
    await manager.stop()
  })
})

describe('HardwareManager — puerto configurado que no responde', () => {
  it('si COM8 responde al enlace, no sondea otros COM', async () => {
    const initial = makeStubDriver()
    const manager = new HardwareManager(asDriver(initial), 'COM8')

    await manager.start()

    expect(initial.testLink).toHaveBeenCalled()
    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM8')
    expect(setSecretMock).not.toHaveBeenCalled()
    expect(setHardwareStatus).toHaveBeenCalledWith(expect.objectContaining({ scale: 'connected' }))
    await manager.stop()
  })

  it('si el puerto configurado no responde al enlace, conecta el COM que sí responde', async () => {
    detectKretzPortMock.mockResolvedValue('COM11')
    const initial = makeStubDriver()
    initial.connect.mockImplementation(async () => {
      initial.emit('connected')
    })
    initial.testLink.mockResolvedValue(false)
    const manager = new HardwareManager(asDriver(initial), 'COM8')

    await manager.start()

    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM11')
    expect(realDriverInstances).toHaveLength(1)
    expect(realDriverInstances[0]?.testLink).toHaveBeenCalled()
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    expect(setHardwareStatus).toHaveBeenCalledWith(expect.objectContaining({ scale: 'connected' }))
    await manager.stop()
  })

  it('si el COM configurado no abre, conecta el otro que responde', async () => {
    detectKretzPortMock.mockResolvedValue('COM5')
    const initial = makeStubDriver()
    initial.connect.mockRejectedValue(new Error('No se pudo abrir el puerto COM8: File not found'))
    const manager = new HardwareManager(asDriver(initial), 'COM8')

    await manager.start()

    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM5')
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM5')
    await manager.stop()
  })

  it('si ningún COM responde, conserva el puerto configurado y no guarda otro', async () => {
    detectKretzPortMock.mockResolvedValue(null)
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(false)
    const manager = new HardwareManager(asDriver(initial), 'COM8')

    await manager.start()

    expect(manager.getKretzPort()).toBe('COM8')
    expect(realDriverInstances).toHaveLength(0)
    expect(setSecretMock).not.toHaveBeenCalled()
    expect(setHardwareStatus).toHaveBeenCalledWith({ scale: 'error' })
    await manager.stop()
  })

  it('sin puerto configurado no sondea (el mock de pnpm dev no busca COM)', async () => {
    const initial = makeStubDriver()
    initial.connect.mockRejectedValue(new Error('puerto ocupado'))
    const manager = new HardwareManager(asDriver(initial))

    await manager.start()

    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(manager.getKretzPort()).toBeNull()
    expect(setHardwareStatus).toHaveBeenCalledWith({ scale: 'error' })
    await manager.stop()
  })
})

describe('createHardwareManager — KRETZ_AUTOPROBE', () => {
  it('en dev sin puerto ni KRETZ_AUTOPROBE no instancia el driver real', async () => {
    const { createHardwareManager } = await import('../hardwareManager')
    const manager = await createHardwareManager()

    expect(realDriverInstances).toHaveLength(0)
    expect(manager.getKretzPort()).toBeNull()
    await manager.stop()
  })

  it('con KRETZ_AUTOPROBE y sin puerto guardado conecta el COM que responde', async () => {
    process.env['KRETZ_AUTOPROBE'] = '1'
    detectKretzPortMock.mockResolvedValue('COM11')
    const { createHardwareManager } = await import('../hardwareManager')
    const manager = await createHardwareManager()

    await manager.start()

    expect(manager.getKretzPort()).toBe('COM11')
    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    await manager.stop()
  })

  it('con KRETZ_PORT usa ese puerto y no sondea si el enlace responde', async () => {
    process.env['KRETZ_PORT'] = 'COM8'
    process.env['KRETZ_AUTOPROBE'] = '1'
    const { createHardwareManager } = await import('../hardwareManager')
    const manager = await createHardwareManager()

    expect(manager.getKretzPort()).toBe('COM8')
    await manager.start()

    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM8')
    await manager.stop()
  })
})

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise(resolve => setImmediate(resolve))
  }
}

describe('HardwareManager — enchufe en caliente', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function portsQueAparecen(inicial: string[], despues: string[]): void {
    let llamadas = 0
    listSerialPortsMock.mockImplementation(async () => {
      llamadas += 1
      return (llamadas === 1 ? inicial : despues).map(path => ({ path }))
    })
  }

  it('si aparece un COM y no hay enlace, sondea, adopta y guarda ese puerto', async () => {
    vi.useFakeTimers()
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(false)
    portsQueAparecen(['COM4'], ['COM4', 'COM11'])
    let sondeos = 0
    detectKretzPortMock.mockImplementation(async () => {
      sondeos += 1
      return sondeos === 1 ? null : 'COM11'
    })
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })

    await manager.start()
    expect(manager.getKretzPort()).toBe('COM4')
    expect(setSecretMock).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS)

    expect(manager.getKretzPort()).toBe('COM11')
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    expect(setHardwareStatus).toHaveBeenCalledWith(expect.objectContaining({ scale: 'connected' }))
    await manager.stop()
  })

  it('si ya hay enlace y el COM nuevo responde, se queda con ese puerto', async () => {
    vi.useFakeTimers()
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(true)
    portsQueAparecen(['COM4'], ['COM4', 'COM11'])
    probeKretzPortMock.mockImplementation(async (path: unknown) => path === 'COM11')
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })

    await manager.start()
    expect(detectKretzPortMock).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS)

    expect(probeKretzPortMock).toHaveBeenCalledWith('COM11')
    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(manager.getKretzPort()).toBe('COM11')
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    await manager.stop()
  })

  it('si el COM nuevo no responde, no cambia ni guarda el puerto', async () => {
    vi.useFakeTimers()
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(true)
    portsQueAparecen(['COM4'], ['COM4', 'COM11'])
    probeKretzPortMock.mockResolvedValue(false)
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })

    await manager.start()
    await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS)

    expect(probeKretzPortMock).toHaveBeenCalledWith('COM11')
    expect(manager.getKretzPort()).toBe('COM4')
    expect(setSecretMock).not.toHaveBeenCalled()
    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(setHardwareStatus).toHaveBeenCalledWith(expect.objectContaining({ scale: 'connected' }))
    await manager.stop()
  })

  it('si se pierde el enlace, sondea y adopta el COM que responde', async () => {
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(true)
    listSerialPortsMock.mockResolvedValue([{ path: 'COM4' }])
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })
    await manager.start()

    detectKretzPortMock.mockResolvedValue('COM11')
    initial.emit('disconnected')
    await flushAsync()

    expect(manager.getKretzPort()).toBe('COM11')
    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    await manager.stop()
  })

  it('si se pierde el enlace y nadie responde, no guarda otro puerto', async () => {
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(true)
    listSerialPortsMock.mockResolvedValue([{ path: 'COM4' }])
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })
    await manager.start()

    detectKretzPortMock.mockResolvedValue(null)
    initial.emit('disconnected')
    await flushAsync()

    expect(setHardwareStatus).toHaveBeenCalledWith({ scale: 'error' })
    expect(manager.getKretzPort()).toBe('COM4')
    expect(setSecretMock).not.toHaveBeenCalled()
    expect(realDriverInstances).toHaveLength(0)
    await manager.stop()
  })

  it('el mock de dev sin puerto no lista ni sondea COM', async () => {
    vi.useFakeTimers()
    const { createHardwareManager } = await import('../hardwareManager')
    const manager = await createHardwareManager()

    await manager.start()
    await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS * 4)

    expect(listSerialPortsMock).not.toHaveBeenCalled()
    expect(detectKretzPortMock).not.toHaveBeenCalled()
    expect(probeKretzPortMock).not.toHaveBeenCalled()
    expect(realDriverInstances).toHaveLength(0)
    await manager.stop()
  })

  it('en producción sin puerto guardado sondea al arrancar y guarda el que responde', async () => {
    process.env['APP_ENV'] = 'production'
    detectKretzPortMock.mockResolvedValue('COM11')
    const { createHardwareManager } = await import('../hardwareManager')
    const manager = await createHardwareManager()

    await manager.start()

    expect(realDriverInstances.length).toBeGreaterThan(0)
    expect(manager.getKretzPort()).toBe('COM11')
    expect(detectKretzPortMock).toHaveBeenCalled()
    expect(setSecretMock).toHaveBeenCalledWith('kretz-port', 'COM11')
    await manager.stop()
  })
})

describe('HardwareManager — otra balanza en el cable (Systel)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('suelta la Kretz, no sondea mientras corre la carga y después vuelve a buscar', async () => {
    vi.useFakeTimers()
    const initial = makeStubDriver()
    initial.testLink.mockResolvedValue(true)
    // Durante la carga aparece el COM de la Systel.
    let ports = ['COM4']
    listSerialPortsMock.mockImplementation(async () => ports.map(path => ({ path })))
    const manager = new HardwareManager(asDriver(initial), 'COM4', { watchHotplug: true })
    await manager.start()
    expect(initial.connect).toHaveBeenCalledTimes(1)

    const result = await manager.withPortsReleased(async () => {
      expect(initial.disconnect).toHaveBeenCalled()
      ports = ['COM4', 'COM9']
      await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS * 3 + 30_000)
      // Ni enchufe en caliente ni reconexión mientras la Systel usa el cable.
      expect(probeKretzPortMock).not.toHaveBeenCalled()
      expect(detectKretzPortMock).not.toHaveBeenCalled()
      expect(initial.connect).toHaveBeenCalledTimes(1)
      return 'cargada'
    })
    expect(result).toBe('cargada')

    // El COM de la Systel ya se conoce: no se toma como un enchufe nuevo.
    await vi.advanceTimersByTimeAsync(KRETZ_PORT_WATCH_MS)
    expect(probeKretzPortMock).not.toHaveBeenCalledWith('COM9')
    // Y vuelve a buscar la Kretz como siempre.
    await vi.advanceTimersByTimeAsync(5_000)
    expect(initial.connect).toHaveBeenCalledTimes(2)
    await manager.stop()
  })

  it('si la carga falla, igual vuelve a buscar la Kretz', async () => {
    vi.useFakeTimers()
    const initial = makeStubDriver()
    const manager = new HardwareManager(asDriver(initial), 'COM4')
    await manager.start()

    await expect(manager.withPortsReleased(async () => { throw new Error('se cortó') })).rejects.toThrow('se cortó')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(initial.connect).toHaveBeenCalledTimes(2)
    await manager.stop()
  })

  it('no deja dos cargas a la vez', async () => {
    const manager = new HardwareManager(asDriver(makeStubDriver()), 'COM4')
    let release: () => void = () => {}
    const first = manager.withPortsReleased(() => new Promise<void>(resolve => { release = resolve }))
    await flushAsync()
    await expect(manager.withPortsReleased(async () => 'otra')).rejects.toThrow(/otra carga/)
    release()
    await first
    await manager.stop()
  })

  it('mientras está suelta, detectar la Kretz no sondea', async () => {
    const manager = new HardwareManager(asDriver(makeStubDriver()), 'COM4')
    await manager.withPortsReleased(async () => {
      expect(await manager.detectAndConnectKretz()).toBeNull()
    })
    expect(detectKretzPortMock).not.toHaveBeenCalled()
    await manager.stop()
  })
})
