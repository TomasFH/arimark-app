import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp/test-ui-settings') },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  nativeTheme: { themeSource: 'system' },
  screen: { getPrimaryDisplay: vi.fn(() => ({ size: { width: 1920 } })), getDisplayMatching: vi.fn(() => ({ size: { width: 1920 } })) },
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

import { ipcMain, BrowserWindow, screen } from 'electron'
import { registerUiSettingsHandlers, readSettings, applyInitialZoom, hookZoomShortcuts } from '../uiSettings.handler'
import { setActiveSession, type ActiveSession } from '../../activeSession'

const SETTINGS_PATH = path.join('/tmp/test-ui-settings', 'ui-settings.json')

function getHandler(channel: string): (_event: unknown, payload: unknown) => unknown {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler not registered: ${channel}`)
  return call[1] as (_event: unknown, payload: unknown) => unknown
}

function stored(extra: Record<string, unknown>): string {
  return JSON.stringify({ colorScheme: 'light', ...extra })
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

  /** Simula el archivo en disco (lo último escrito es lo que se lee) con ana adentro. */
  function setup(initial: string | null) {
    let content = initial
    vi.mocked(fs.readFileSync).mockImplementation(() => {
      if (content === null) throw new Error('not found')
      return content
    })
    vi.mocked(fs.writeFileSync).mockImplementation((_p, data) => { content = String(data) })
    const setZoomFactor = vi.fn()
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{ webContents: { setZoomFactor }, getBounds: () => ({}) } as never])
    registerUiSettingsHandlers()
    setActiveSession(session('ana'))
    return {
      setZoomFactor,
      set: (payload: unknown) => getHandler('ipc:set-ui-settings')({}, payload),
      disk: () => JSON.parse(content ?? '{}') as Record<string, unknown>,
    }
  }

  function press(code: string): void {
    let onInput: ((event: unknown, input: unknown) => void) | undefined
    hookZoomShortcuts({ on: (_name: string, cb: typeof onInput) => { onInput = cb } } as never)
    onInput?.({ preventDefault: vi.fn() }, { control: true, type: 'keyDown', code })
  }

  const NORMAL = { zoomFactor: 1.2, screenSize: 'normal', colorScheme: 'light' }

  describe('monitor chico', () => {
    beforeEach(() => { vi.mocked(screen.getDisplayMatching).mockReturnValue({ size: { width: 1366 } } as never) })
    afterEach(() => { vi.mocked(screen.getDisplayMatching).mockReturnValue({ size: { width: 1920 } } as never) })

    it('Muy grande baja a Grande sin tocar lo guardado', () => {
      const { disk } = setup(stored({ screenSizeByUser: { ana: 'xlarge' } }))
      expect(readSettings()).toEqual({ zoomFactor: 1.3, screenSize: 'large', colorScheme: 'light', smallMonitor: true })
      expect(disk()).toMatchObject({ screenSizeByUser: { ana: 'xlarge' } })
      vi.mocked(screen.getDisplayMatching).mockReturnValue({ size: { width: 1920 } } as never)
      expect(readSettings()).toEqual({ zoomFactor: 1.4, screenSize: 'xlarge', colorScheme: 'light' })
    })

    it('Ctrl + se queda en Grande', () => {
      const { disk } = setup(stored({ screenSizeByUser: { ana: 'large' } }))
      press('Equal')
      expect(disk()).toMatchObject({ screenSizeByUser: { ana: 'large' } })
    })
  })

  // -------------------------------------------------------------------------
  // Lectura
  // -------------------------------------------------------------------------

  it('sin archivo, o con el archivo roto, arranca en Normal', () => {
    setup(null)
    expect(getHandler('ipc:get-ui-settings')({}, undefined)).toEqual({ ok: true, data: NORMAL })
    setup('{ broken json {{')
    expect(readSettings()).toEqual(NORMAL)
  })

  it('una usuaria nueva arranca en Normal', () => {
    setup(stored({ screenSizeByUser: { ana: 'xlarge' } }))
    setActiveSession(session('carla'))
    expect(readSettings()).toEqual(NORMAL)
  })

  it('en el ingreso no hay tamaño: el zoom es fijo', () => {
    const { setZoomFactor } = setup(stored({ screenSizeByUser: { ana: 'xlarge' } }))
    setActiveSession(null)
    expect(readSettings()).toEqual({ zoomFactor: 1.2, colorScheme: 'light' })
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.2)
  })

  it('applyInitialZoom pone el tamaño del ingreso en todas las ventanas', () => {
    setup(stored({ screenSizeByUser: { ana: 'xlarge' } }))
    setActiveSession(null)
    const mockSetZoom = vi.fn()
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
      { webContents: { setZoomFactor: mockSetZoom } } as never,
      { webContents: { setZoomFactor: mockSetZoom } } as never,
    ])
    applyInitialZoom()
    expect(mockSetZoom).toHaveBeenCalledTimes(2)
    expect(mockSetZoom).toHaveBeenCalledWith(1.2)
  })

  it('al entrar no cambia el zoom hasta que la pantalla lo pide', () => {
    const { setZoomFactor } = setup(stored({ screenSizeByUser: { ana: 'xlarge', bea: 'small' } }))
    expect(setZoomFactor).not.toHaveBeenCalled()
    expect(getHandler('ipc:apply-user-zoom')({}, undefined)).toMatchObject({ ok: true, data: { screenSize: 'xlarge' } })
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
    setActiveSession(session('bea'))
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
    getHandler('ipc:apply-user-zoom')({}, undefined)
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.05)
  })

  // -------------------------------------------------------------------------
  // Elegir tamaño y tema
  // -------------------------------------------------------------------------

  it('elegir un tamaño aplica su zoom y queda guardado solo para ella', () => {
    const { setZoomFactor, set, disk } = setup(stored({ screenSizeByUser: { bea: 'small' } }))
    expect(set({ screenSize: 'xlarge' })).toEqual({
      ok: true, data: { zoomFactor: 1.4, screenSize: 'xlarge', colorScheme: 'light' },
    })
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.4)
    expect(fs.writeFileSync).toHaveBeenLastCalledWith(SETTINGS_PATH, expect.any(String), 'utf-8')
    expect(disk().screenSizeByUser).toEqual({ ana: 'xlarge', bea: 'small' })
    setActiveSession(session('bea'))
    expect(readSettings().screenSize).toBe('small')
  })

  it('el tema no toca el tamaño, ni el tamaño el tema', () => {
    const { set, disk } = setup(stored({ screenSizeByUser: { ana: 'large' } }))
    set({ colorScheme: 'dark' })
    expect(readSettings()).toEqual({ zoomFactor: 1.3, screenSize: 'large', colorScheme: 'dark' })
    set({ screenSize: 'small' })
    expect(readSettings().colorScheme).toBe('dark')
    setActiveSession(session('bea'))
    set({ colorScheme: 'light' })
    // Cambiar solo el tema no le fija un tamaño.
    expect(disk().screenSizeByUser).toEqual({ ana: 'small' })
  })

  it.each([
    { screenSize: 'gigante' }, { colorScheme: 'system' }, { zoomFactor: 1.5 }, 'dark', null,
  ])('rechaza %j', payload => {
    const { set, disk } = setup(stored({}))
    expect(set(payload)).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(disk()).toEqual({ colorScheme: 'light' })
  })

  it('Ctrl + y Ctrl − cambian de tamaño y Ctrl 0 vuelve a Normal', () => {
    setup(stored({ screenSizeByUser: { ana: 'large' } }))
    press('Equal')
    expect(readSettings().screenSize).toBe('xlarge')
    press('Equal')
    expect(readSettings().screenSize).toBe('xlarge')
    press('Digit0')
    expect(readSettings().screenSize).toBe('normal')
    press('Minus')
    expect(readSettings().screenSize).toBe('small')
  })

  it('en el ingreso, elegir tamaño o usar Ctrl + no cambia nada ni pisa el de nadie', () => {
    const { set, setZoomFactor, disk } = setup(stored({ screenSizeByUser: { ana: 'large' } }))
    setActiveSession(null)
    press('Equal')
    expect(set({ screenSize: 'xlarge' })).toEqual({ ok: true, data: { zoomFactor: 1.2, colorScheme: 'light' } })
    expect(setZoomFactor).not.toHaveBeenCalledWith(1.4)
    expect(disk().screenSizeByUser).toEqual({ ana: 'large' })
  })

  // -------------------------------------------------------------------------
  // Pase desde el zoom en porcentaje
  // -------------------------------------------------------------------------

  it('el zoom de cada usuaria pasa al tamaño más parecido, una sola vez', () => {
    const { set, disk } = setup(JSON.stringify({
      colorScheme: 'dark',
      zoomPerUserMigrated: true,
      zoomByUser: { ana: 1.9, bea: 1.4, carla: 1.6, dani: 1.2, eva: 1 },
    }))
    expect(readSettings()).toEqual({ zoomFactor: 1.4, screenSize: 'xlarge', colorScheme: 'dark' })
    expect(disk()).toEqual({
      colorScheme: 'dark',
      screenSizeByUser: { ana: 'xlarge', bea: 'normal', carla: 'large', dani: 'small', eva: 'normal' },
    })
    set({ screenSize: 'small' })
    expect(readSettings().screenSize).toBe('small')
  })

  it('un tamaño ya elegido le gana al zoom viejo', () => {
    setup(stored({ zoomByUser: { ana: 1.9 }, screenSizeByUser: { ana: 'normal' } }))
    expect(readSettings().screenSize).toBe('normal')
  })

  it('el zoom de antes, uno por PC, se descarta', () => {
    setup(JSON.stringify({ zoomFactor: 1.5, colorScheme: 'dark' }))
    expect(readSettings()).toEqual({ ...NORMAL, colorScheme: 'dark' })
  })
})
