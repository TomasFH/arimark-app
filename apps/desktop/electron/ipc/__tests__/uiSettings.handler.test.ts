import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'fs'
import path from 'path'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp/test-ui-settings') },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  nativeTheme: { themeSource: 'system' },
}))

vi.mock('electron-log', () => ({
  default: {
    error: vi.fn(),
    info: vi.fn(),
    initialize: vi.fn(),
    transports: { file: { level: 'info' } },
  },
}))

vi.mock('fs')

import { ipcMain, BrowserWindow } from 'electron'
import { registerUiSettingsHandlers, readSettings, applyInitialZoom, hookZoomShortcuts, uiSettingsSchema } from '../uiSettings.handler'
import { setActiveSession, type ActiveSession } from '../../activeSession'

const SETTINGS_PATH = path.join('/tmp/test-ui-settings', 'ui-settings.json')

function getHandler(channel: string): (_event: unknown, payload: unknown) => unknown {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler not registered: ${channel}`)
  return call[1] as (_event: unknown, payload: unknown) => unknown
}

function stored(extra: Record<string, unknown>): string {
  return JSON.stringify({ zoomPerUserMigrated: true, ...extra })
}

function session(userId: string): ActiveSession {
  return { userId, storeId: 's1', role: 'cashier', shiftId: null }
}

describe('uiSettings.handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActiveSession(null)
    vi.mocked(fs.readFileSync).mockImplementation(() => { throw new Error('not found') })
    vi.mocked(fs.writeFileSync).mockImplementation(() => undefined)
  })

  // -------------------------------------------------------------------------
  // Registration
  // -------------------------------------------------------------------------

  it('registra ambos canales', () => {
    registerUiSettingsHandlers()
    expect(ipcMain.handle).toHaveBeenCalledWith('ipc:get-ui-settings', expect.any(Function))
    expect(ipcMain.handle).toHaveBeenCalledWith('ipc:set-ui-settings', expect.any(Function))
  })

  // -------------------------------------------------------------------------
  // GET_UI_SETTINGS
  // -------------------------------------------------------------------------

  describe('GET_UI_SETTINGS', () => {
    it('devuelve defaults si el archivo no existe', () => {
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:get-ui-settings')({}, undefined)
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.0, colorScheme: 'light' } })
    })

    it('devuelve el valor guardado si el archivo existe', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(stored({ zoomByUser: { ana: 1.2 }, colorScheme: 'dark' }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:get-ui-settings')({}, undefined)
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.2, colorScheme: 'dark' } })
    })

    it('completa colorScheme=light si el archivo viejo no lo tiene', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(stored({ zoomByUser: { ana: 1.2 } }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:get-ui-settings')({}, undefined)
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.2, colorScheme: 'light' } })
    })
  })

  // -------------------------------------------------------------------------
  // SET_UI_SETTINGS
  // -------------------------------------------------------------------------

  describe('SET_UI_SETTINGS', () => {
    it('guarda y aplica zoom válido', () => {
      const mockSetZoomFactor = vi.fn()
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
        { webContents: { setZoomFactor: mockSetZoomFactor } } as never,
      ])
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:set-ui-settings')({}, { zoomFactor: 1.3 })
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.3, colorScheme: 'light' } })
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        SETTINGS_PATH,
        expect.stringContaining('"ana": 1.3'),
        'utf-8',
      )
      expect(mockSetZoomFactor).toHaveBeenCalledWith(1.3)
    })

    it('rechaza payload malformado (zod)', () => {
      registerUiSettingsHandlers()
      const result = getHandler('ipc:set-ui-settings')({}, { zoomFactor: 'grande' })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })

    it('rechaza zoom fuera de rango (> 2.0)', () => {
      registerUiSettingsHandlers()
      const result = getHandler('ipc:set-ui-settings')({}, { zoomFactor: 5.0 })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })

    it('rechaza zoom fuera de rango (< 0.6)', () => {
      registerUiSettingsHandlers()
      const result = getHandler('ipc:set-ui-settings')({}, { zoomFactor: 0.1 })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })

    it('guarda colorScheme dark y conserva el zoom actual', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(stored({ zoomByUser: { ana: 1.2 }, colorScheme: 'light' }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:set-ui-settings')({}, { colorScheme: 'dark' })
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.2, colorScheme: 'dark' } })
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        SETTINGS_PATH,
        expect.stringContaining('"colorScheme": "dark"'),
        'utf-8',
      )
    })

    it('un cambio de zoom no resetea colorScheme dark', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(stored({ colorScheme: 'dark' }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      const result = getHandler('ipc:set-ui-settings')({}, { zoomFactor: 1.3 })
      expect(result).toEqual({ ok: true, data: { zoomFactor: 1.3, colorScheme: 'dark' } })
    })

    it('rechaza colorScheme inválido', () => {
      registerUiSettingsHandlers()
      const result = getHandler('ipc:set-ui-settings')({}, { colorScheme: 'system' })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })

    it('rechaza payload que no es un objeto', () => {
      registerUiSettingsHandlers()
      const result = getHandler('ipc:set-ui-settings')({}, 'dark')
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })
  })

  // -------------------------------------------------------------------------
  // readSettings — fallback a defaults
  // -------------------------------------------------------------------------

  it('readSettings devuelve defaults si el JSON es inválido', () => {
    vi.mocked(fs.readFileSync).mockReturnValue('{ broken json {{')
    const s = readSettings()
    expect(s).toEqual({ zoomFactor: 1.2, colorScheme: 'light' })
  })

  // -------------------------------------------------------------------------
  // applyInitialZoom
  // -------------------------------------------------------------------------

  it('applyInitialZoom pone el tamaño del ingreso en todas las ventanas', () => {
    vi.mocked(fs.readFileSync).mockReturnValue(stored({ zoomByUser: { ana: 1.6 } }))
    const mockSetZoom = vi.fn()
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
      { webContents: { setZoomFactor: mockSetZoom } } as never,
      { webContents: { setZoomFactor: mockSetZoom } } as never,
    ])
    applyInitialZoom()
    expect(mockSetZoom).toHaveBeenCalledTimes(2)
    expect(mockSetZoom).toHaveBeenCalledWith(1.2)
  })

  // -------------------------------------------------------------------------
  // Schema
  // -------------------------------------------------------------------------

  it('schema acepta valores de borde válidos', () => {
    expect(uiSettingsSchema.parse({ zoomFactor: 0.6 })).toEqual({ zoomFactor: 0.6, colorScheme: 'light' })
    expect(uiSettingsSchema.parse({ zoomFactor: 2.0 })).toEqual({ zoomFactor: 2.0, colorScheme: 'light' })
    expect(uiSettingsSchema.parse({ colorScheme: 'dark' })).toEqual({ zoomFactor: 1.0, colorScheme: 'dark' })
  })

  it('schema usa defaults si el objeto está vacío', () => {
    expect(uiSettingsSchema.parse({})).toEqual({ zoomFactor: 1.0, colorScheme: 'light' })
  })

  // -------------------------------------------------------------------------
  // Zoom por usuaria
  // -------------------------------------------------------------------------

  describe('zoom por usuaria', () => {
    /** Simula el archivo en disco: lo último que se escribió es lo que se lee. */
    function fakeDisk(initial: string | null): { last: () => Record<string, unknown> } {
      let content = initial
      vi.mocked(fs.readFileSync).mockImplementation(() => {
        if (content === null) throw new Error('not found')
        return content
      })
      vi.mocked(fs.writeFileSync).mockImplementation((_p, data) => { content = String(data) })
      return { last: () => JSON.parse(content ?? '{}') as Record<string, unknown> }
    }

    function setZoom(zoomFactor: number): unknown {
      return getHandler('ipc:set-ui-settings')({}, { zoomFactor })
    }

    it('dos usuarias tienen zoom distinto', () => {
      fakeDisk(stored({}))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      setZoom(1.4)
      setActiveSession(session('bea'))
      setZoom(0.8)
      expect(readSettings().zoomFactor).toBe(0.8)
      setActiveSession(session('ana'))
      expect(readSettings().zoomFactor).toBe(1.4)
    })

    it('al entrar no cambia el zoom hasta que la pantalla lo pide', () => {
      fakeDisk(stored({ zoomByUser: { ana: 1.4, bea: 0.8 } }))
      const setZoomFactor = vi.fn()
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{ webContents: { setZoomFactor } } as never])
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      expect(setZoomFactor).not.toHaveBeenCalled()
      expect(getHandler('ipc:apply-user-zoom')({}, undefined)).toMatchObject({ ok: true, data: { zoomFactor: 1.4 } })
      expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
      setActiveSession(session('bea'))
      expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
      getHandler('ipc:apply-user-zoom')({}, undefined)
      expect(setZoomFactor).toHaveBeenLastCalledWith(0.8)
    })

    it('una usuaria nueva arranca en 100 %', () => {
      fakeDisk(stored({ zoomByUser: { ana: 1.4 } }))
      registerUiSettingsHandlers()
      setActiveSession(session('carla'))
      expect(readSettings().zoomFactor).toBe(1.0)
    })

    it('al salir, el ingreso vuelve a 120 % sea quien sea la última', () => {
      fakeDisk(stored({ zoomByUser: { ana: 1.4, bea: 0.8 } }))
      const setZoomFactor = vi.fn()
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{ webContents: { setZoomFactor } } as never])
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      setActiveSession(session('bea'))
      setActiveSession(null)
      expect(readSettings().zoomFactor).toBe(1.2)
      expect(setZoomFactor).toHaveBeenLastCalledWith(1.2)
    })

    it('en el ingreso, Ctrl + no cambia nada ni pisa el zoom de nadie', () => {
      const disk = fakeDisk(stored({ zoomByUser: { ana: 1.4 } }))
      registerUiSettingsHandlers()
      expect(setZoom(1.8)).toMatchObject({ ok: true, data: { zoomFactor: 1.2 } })
      expect(disk.last()).toMatchObject({ zoomByUser: { ana: 1.4 } })
    })

    it('cambiar el zoom de una usuaria no toca el de la otra en el archivo', () => {
      const disk = fakeDisk(stored({ zoomByUser: { ana: 1.4 } }))
      registerUiSettingsHandlers()
      setActiveSession(session('bea'))
      setZoom(1.1)
      expect(disk.last().zoomByUser).toEqual({ ana: 1.4, bea: 1.1 })
    })

    it('el reinicio descarta el zoom viejo y pasa una sola vez', () => {
      const disk = fakeDisk(JSON.stringify({ zoomFactor: 1.5, colorScheme: 'dark' }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      expect(readSettings().zoomFactor).toBe(1.0)
      expect(disk.last()).toMatchObject({ zoomPerUserMigrated: true, colorScheme: 'dark', zoomByUser: {} })
      expect(disk.last()).not.toHaveProperty('zoomFactor')
      setZoom(1.3)
      // Se vuelve a leer (como en un nuevo arranque): no se reinicia otra vez.
      expect(readSettings().zoomFactor).toBe(1.3)
      expect(readSettings().zoomFactor).toBe(1.3)
    })

    it('el esquema de color no se toca al cambiar de usuaria ni de zoom', () => {
      fakeDisk(stored({ colorScheme: 'dark', zoomByUser: { ana: 1.4 } }))
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      setActiveSession(session('bea'))
      setZoom(1.2)
      expect(readSettings().colorScheme).toBe('dark')
      setActiveSession(null)
      expect(readSettings().colorScheme).toBe('dark')
    })
  })

  // -------------------------------------------------------------------------
  // Tamaño por usuaria (Chico / Normal / Grande / Muy grande)
  // -------------------------------------------------------------------------

  describe('tamaño por usuaria', () => {
    function setup(extra: Record<string, unknown>) {
      let content = stored(extra)
      vi.mocked(fs.readFileSync).mockImplementation(() => content)
      vi.mocked(fs.writeFileSync).mockImplementation((_p, data) => { content = String(data) })
      const setZoomFactor = vi.fn()
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{ webContents: { setZoomFactor } } as never])
      registerUiSettingsHandlers()
      setActiveSession(session('ana'))
      return { setZoomFactor, set: (payload: unknown) => getHandler('ipc:set-ui-settings')({}, payload) }
    }

    function press(code: string): void {
      let onInput: ((event: unknown, input: unknown) => void) | undefined
      hookZoomShortcuts({ on: (_name: string, cb: typeof onInput) => { onInput = cb } } as never)
      onInput?.({ preventDefault: vi.fn() }, { control: true, type: 'keyDown', code })
    }

    it('elegir un tamaño aplica su zoom y queda guardado solo para ella', () => {
      const { setZoomFactor, set } = setup({ zoomByUser: { ana: 1.9, bea: 1.8 } })
      expect(set({ screenSize: 'xlarge' })).toEqual({
        ok: true, data: { zoomFactor: 1.4, screenSize: 'xlarge', colorScheme: 'light' },
      })
      expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
      setActiveSession(session('bea'))
      expect(readSettings()).toEqual({ zoomFactor: 1.8, colorScheme: 'light' })
      setActiveSession(null)
      expect(readSettings()).toEqual({ zoomFactor: 1.2, colorScheme: 'light' })
    })

    it('rechaza un tamaño que no existe', () => {
      const { set } = setup({})
      expect(set({ screenSize: 'gigante' })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    })

    it('cambiar el tema no toca el tamaño; elegir otro porcentaje lo reemplaza', () => {
      const { set } = setup({ screenSizeByUser: { ana: 'large' } })
      // La tuerca de los jefes manda el objeto entero.
      set({ ...readSettings(), colorScheme: 'dark' })
      expect(readSettings()).toEqual({ zoomFactor: 1.3, screenSize: 'large', colorScheme: 'dark' })
      set({ ...readSettings(), zoomFactor: 1.5 })
      expect(readSettings()).toEqual({ zoomFactor: 1.5, colorScheme: 'dark' })
    })

    it('con un tamaño elegido, Ctrl + y Ctrl − cambian de tamaño y Ctrl 0 vuelve a Normal', () => {
      setup({ screenSizeByUser: { ana: 'large' } })
      press('Equal')
      expect(readSettings().screenSize).toBe('xlarge')
      press('Equal')
      expect(readSettings().screenSize).toBe('xlarge')
      press('Digit0')
      expect(readSettings().screenSize).toBe('normal')
      press('Minus')
      expect(readSettings().screenSize).toBe('small')
    })

    it('sin tamaño elegido, Ctrl + sigue moviendo el porcentaje', () => {
      setup({ zoomByUser: { ana: 1.4 } })
      press('Equal')
      expect(readSettings()).toEqual({ zoomFactor: 1.5, colorScheme: 'light' })
    })
  })
})
