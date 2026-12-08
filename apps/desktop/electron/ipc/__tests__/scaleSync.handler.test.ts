import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp') },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ systel: { address: 20, sector: 2 } })),
}))
vi.mock('../../hardware/kretz/portDetect', () => ({ listSerialPorts: vi.fn(async () => []) }))

vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))

import { ipcMain } from 'electron'
import { getActiveSession } from '../../activeSession'
import { registerScaleSyncHandlers, type ScaleSyncDeps } from '../scaleSync.handler'
import { fakeSystel, type FakeSystelOptions } from '../../hardware/systel/__mocks__/fakeSystelLink'
import type { HardwareManager } from '../../hardware/hardwareManager'
import type { CatalogPluRow } from '../scaleCatalog'
import type { KretzSyncProgress } from '../../../src/types/hw-api'

type HandlerFn = (event: unknown, payload?: unknown) => Promise<unknown>

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const STORE_ID = 'local1'

function makeEvent() {
  const sent: KretzSyncProgress[] = []
  return {
    sent,
    event: { sender: { isDestroyed: () => false, send: (_c: string, p: KretzSyncProgress) => { sent.push(p) } } },
  }
}

function makeManager(kretz = false) {
  return {
    kretzTestLink: vi.fn().mockResolvedValue(kretz),
    detectAndConnectKretz: vi.fn().mockResolvedValue(null),
    withPortsReleased: vi.fn(async (work: () => Promise<unknown>) => work()),
  }
}

function catalog(count: number): CatalogPluRow[] {
  return Array.from({ length: count }, (_, i) => ({
    pluNumber: i + 1,
    name: `Producto ${i + 1}`,
    unit: i % 4 === 0 ? 'unit' : 'kg',
    price: 1_000 + i,
  }))
}

function setup(options: { kretz?: boolean; scale?: FakeSystelOptions; rows?: CatalogPluRow[]; ports?: string[] } = {}) {
  const manager = makeManager(options.kretz)
  const scale = fakeSystel({ port: 'COM9', ...options.scale })
  const rows = options.rows ?? catalog(3)
  const deps: ScaleSyncDeps = {
    manager: manager as unknown as HardwareManager,
    listPorts: async () => options.ports ?? ['COM3', 'COM9'],
    openSystel: scale.open,
    systelConfig: () => ({ address: 20, sector: 2 }),
    readCatalog: vi.fn(() => rows),
    logFile: null,
    systelTimeoutMs: 200,
    systelQuietMs: 6,
  }
  registerScaleSyncHandlers(deps)
  return {
    manager,
    scale,
    deps,
    detect: (storeId: unknown = STORE_ID) => getHandler('ipc:scale-detect')(makeEvent().event, storeId) as Promise<any>,
    sync: async (storeId: unknown = STORE_ID) => {
      const ev = makeEvent()
      const result = await getHandler('ipc:systel-sync-catalog')(ev.event, storeId) as any
      return { result, progress: ev.sent }
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear()
  vi.mocked(getActiveSession).mockReturnValue({
    userId: 'u1', storeId: STORE_ID, role: 'admin', shiftId: null, displayName: 'Jefe',
  })
})

describe('scaleSync.handler — SCALE_DETECT', () => {
  it('rechaza un storeId vacío o que no es texto, sin tocar balanzas', async () => {
    const { detect, manager } = setup()
    expect((await detect('')).code).toBe('VALIDATION_ERROR')
    expect((await detect(12)).code).toBe('VALIDATION_ERROR')
    expect(manager.kretzTestLink).not.toHaveBeenCalled()
  })

  it('la cajera no puede cargar la balanza de otro local', async () => {
    vi.mocked(getActiveSession).mockReturnValue({
      userId: 'u2', storeId: 'otro', role: 'cashier', shiftId: 's1', displayName: 'Cajera',
    })
    const { detect, manager } = setup()
    expect((await detect()).code).toBe('FORBIDDEN')
    expect(manager.kretzTestLink).not.toHaveBeenCalled()
  })

  it('sin sesión no hace nada', async () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    expect((await setup().detect()).code).toBe('UNAUTHORIZED')
  })

  it('si contesta una Kretz, es Kretz y no le pregunta como Systel', async () => {
    const { detect, manager, scale } = setup({ kretz: true })
    expect(await detect()).toEqual({ ok: true, data: { brand: 'kretz' } })
    expect(manager.withPortsReleased).not.toHaveBeenCalled()
    expect(scale.requests).toEqual([])
  })

  it('si no hay Kretz, encuentra la Systel con el COM suelto y avisa los nombres repetidos', async () => {
    const rows: CatalogPluRow[] = [
      { pluNumber: 10, name: 'Matambre de cerdo especial', unit: 'kg', price: 9_000 },
      { pluNumber: 11, name: 'Matambre de cerdo común', unit: 'kg', price: 8_000 },
      { pluNumber: 12, name: 'Sin precio', unit: 'kg', price: null },
    ]
    const { detect, manager, scale } = setup({ rows })
    const result = await detect()
    expect(result).toEqual({
      ok: true,
      data: {
        brand: 'systel',
        port: 'COM9',
        toSend: 2,
        collisions: [{
          systelName: 'MATAMBRE DE CERDO',
          products: [{ pluNumber: 10, name: 'Matambre de cerdo especial' }, { pluNumber: 11, name: 'Matambre de cerdo común' }],
        }],
      },
    })
    expect(manager.withPortsReleased).toHaveBeenCalledTimes(1)
    // Solo lectura: firma y configuración, ningún PLU.
    expect(scale.requests.filter(r => r.port === 'COM9').map(r => r.fn)).toEqual([2, 2, 39])
    expect(scale.writes).toBe(0)
  })

  it('una Systel que todavía imprime 20 no se carga y explica por qué', async () => {
    const { detect, scale } = setup({ scale: { config: 'E_P=20PPPPIIIIII E_U=21PPPPIIIIII' } })
    const result = await detect()
    expect(result.ok).toBe(false)
    expect(result.code).toBe('SYSTEL_NOT_READY')
    expect(result.error).toMatch(/con 20 adelante/)
    expect(result.error).toMatch(/guía/)
    expect(scale.writes).toBe(0)
  })

  it('una Systel con otro protocolo no se carga', async () => {
    const result = await setup({ scale: { signature: 'F2000 C030000 S0062 P08000 A060 D2' } }).detect()
    expect(result.code).toBe('SYSTEL_NOT_READY')
  })

  it('si no contesta ninguna balanza, no se carga nada', async () => {
    const result = await setup({ scale: { silent: true }, ports: ['COM9'] }).detect()
    expect(result).toMatchObject({ ok: false, code: 'NO_SCALE' })
    expect(result.error).toMatch(/No se cargó el catálogo/)
  })

  it('si el catálogo no se puede leer, avisa', async () => {
    const { detect, deps } = setup()
    vi.mocked(deps.readCatalog!).mockImplementation(() => { throw new Error('db') })
    expect((await detect()).code).toBe('DB_ERROR')
  })
})

describe('scaleSync.handler — SYSTEL_SYNC_CATALOG', () => {
  it('rechaza un payload malformado', async () => {
    const { sync, manager } = setup()
    expect((await sync({ storeId: STORE_ID })).result.code).toBe('VALIDATION_ERROR')
    expect(manager.withPortsReleased).not.toHaveBeenCalled()
  })

  it('carga 300 productos y da el resumen', async () => {
    const rows = [
      ...catalog(300),
      { pluNumber: 400, name: 'Sin precio', unit: 'kg' as const, price: null },
      { pluNumber: 401, name: 'Carísimo', unit: 'kg' as const, price: 1_500_000 },
    ]
    const { sync, scale, manager } = setup({ rows })
    // Reloj simulado: 600 idas y vueltas con la balanza, sin depender de la velocidad de la PC.
    vi.useFakeTimers()
    let settled = false
    const pending = sync().finally(() => { settled = true })
    while (!settled) await vi.advanceTimersByTimeAsync(25)
    vi.useRealTimers()
    const { result, progress } = await pending
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ total: 300, succeeded: 300, differs: [], failed: [], notSent: 0, stoppedEarly: null })
    expect(result.data.skipped).toEqual([
      { pluNumber: 400, name: 'Sin precio', reason: 'no_price' },
      { pluNumber: 401, name: 'Carísimo', reason: 'price_too_high' },
    ])
    expect(scale.writes).toBe(300)
    expect(scale.plus.get('0001')?.slice(5, 23)).toBe('PRODUCTO 1        ')
    // El puerto se abre una vez para buscarla (más el COM que no contesta) y una vez para cargar.
    expect(scale.opened.filter(p => p === 'COM9')).toHaveLength(2)
    expect(manager.withPortsReleased).toHaveBeenCalledTimes(1)
    // Progreso con el nombre del catálogo, no el de la balanza.
    expect(progress[0]).toEqual({ current: 1, total: 300, pluNumber: 1, name: 'Producto 1', status: 'sending' })
    expect(progress[progress.length - 1]).toMatchObject({ current: 300, status: 'ok' })
  })

  it('un PLU que no relee igual queda en «distintos» con el campo', async () => {
    const { sync } = setup({ scale: { garble: [2] } })
    const { result, progress } = await sync()
    expect(result.data.succeeded).toBe(2)
    expect(result.data.differs).toEqual([{ pluNumber: 2, name: 'Producto 2', fields: ['name'] }])
    expect(progress.find(p => p.pluNumber === 2 && p.status !== 'sending')?.status).toBe('differs')
  })

  it('si la balanza deja de contestar, corta y cuenta lo que no se mandó', async () => {
    const { sync } = setup({ rows: catalog(10), scale: { silentAfterWrites: 2 } })
    const { result } = await sync()
    expect(result.ok).toBe(true)
    expect(result.data.succeeded).toBe(2)
    expect(result.data.failed).toHaveLength(3)
    expect(result.data.notSent).toBe(5)
    expect(result.data.stoppedEarly).toMatch(/dejó de contestar/)
  })

  it('una Systel en 20 no recibe nada', async () => {
    const { sync, scale } = setup({ scale: { config: 'E_P=20PPPPIIIIII E_U=21PPPPIIIIII' } })
    const { result } = await sync()
    expect(result.code).toBe('SYSTEL_NOT_READY')
    expect(scale.writes).toBe(0)
  })

  it('sin balanza no se manda nada', async () => {
    const { sync } = setup({ scale: { silent: true }, ports: ['COM9'] })
    expect((await sync()).result.code).toBe('NO_SCALE')
  })

  it('la cajera no puede cargar otro local', async () => {
    vi.mocked(getActiveSession).mockReturnValue({
      userId: 'u2', storeId: 'otro', role: 'cashier', shiftId: 's1', displayName: 'Cajera',
    })
    const { sync, manager } = setup()
    expect((await sync()).result.code).toBe('FORBIDDEN')
    expect(manager.withPortsReleased).not.toHaveBeenCalled()
  })

  it('si el puerto no se puede abrir, lo dice', async () => {
    const { sync } = setup({ ports: ['COM9'], scale: { busyPorts: ['COM9'] } })
    expect((await sync()).result.code).toBe('NO_SCALE')
  })
})
