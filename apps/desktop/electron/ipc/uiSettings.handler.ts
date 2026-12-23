/**
 * Handler de preferencias de UI (zoom por usuaria, esquema de color por PC).
 * Persiste en {userData}/ui-settings.json (no sensible → no safeStorage).
 * Nada de esto viaja a Firestore.
 * También expone funciones para que main.ts pueda aplicar el zoom inicial
 * y hookear los atajos de teclado Ctrl+=/Ctrl+-.
 */
import { ipcMain, app, BrowserWindow, nativeTheme, screen, type WebContents } from 'electron'
import { z } from 'zod'
import fs from 'fs'
import path from 'path'
import log from 'electron-log'
import {
  DEFAULT_SCREEN_SIZE, SCREEN_SIZES, SCREEN_SIZE_IDS, isSmallMonitor, screenSizeForMonitor, screenSizeFromZoom, stepScreenSize,
  type ScreenSize,
} from '@carniceria/shared'
import { IPC } from './channels'
import type { IpcResult } from '../../src/types/hw-api'
import { notifyRenderer } from '../licensing/notifyRenderer'
import { getActiveSession, onActiveUserChange } from '../activeSession'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export const colorSchemeSchema = z.enum(['light', 'dark'])
const screenSizeSchema = z.enum(SCREEN_SIZE_IDS)

/** Lo que la pantalla puede cambiar. El zoom no: sale del tamaño. */
export const uiSettingsPatchSchema = z.object({
  screenSize: screenSizeSchema.optional(),
  colorScheme: colorSchemeSchema.optional(),
}).strict()

/** Lo que se guarda en el archivo de la PC: un tamaño por usuaria + el esquema de color (por PC). */
const storedSchema = z.object({
  colorScheme: colorSchemeSchema.default('light'),
  /** Quien no está arranca en Normal. */
  screenSizeByUser: z.record(z.string(), screenSizeSchema).default({}),
})

/** El zoom en porcentaje por usuaria que se guardaba antes de los tamaños. */
const oldZoomSchema = z.record(z.string(), z.number()).catch({})

type StoredSettings = z.infer<typeof storedSchema>

/** Lo que ve la pantalla. En el ingreso no hay tamaño: el zoom es fijo. */
export interface UiSettings {
  zoomFactor: number
  screenSize?: ScreenSize
  /** «Muy grande» no entra en este monitor: no se ofrece. */
  smallMonitor?: true
  colorScheme: ColorScheme
}
export type ColorScheme = z.infer<typeof colorSchemeSchema>

/** La pantalla de ingreso tiene siempre el mismo tamaño, sea quien sea la última. */
export const LOGIN_ZOOM = 1.2

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'ui-settings.json')
}

function writeStored(stored: StoredSettings): void {
  try {
    fs.writeFileSync(getSettingsPath(), JSON.stringify(stored, null, 2), 'utf-8')
  } catch (err) {
    log.error('[ui-settings] No se pudo guardar ui-settings.json', err)
  }
}

/**
 * Lee el archivo. La primera vez con los tamaños, el zoom en porcentaje de cada
 * usuaria pasa al tamaño más parecido y se borra, así no se repite.
 */
function readStored(): StoredSettings {
  try {
    const json: unknown = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf-8'))
    const stored = storedSchema.parse(json)
    if (!isPlainObject(json) || json.zoomByUser === undefined) return stored
    const fromZoom = Object.fromEntries(
      Object.entries(oldZoomSchema.parse(json.zoomByUser)).map(([id, zoom]) => [id, screenSizeFromZoom(zoom)]),
    )
    // Un tamaño ya elegido le gana al zoom viejo.
    const migrated = { ...stored, screenSizeByUser: { ...fromZoom, ...stored.screenSizeByUser } }
    writeStored(migrated)
    return migrated
  } catch {
    return storedSchema.parse({})
  }
}

/** La usuaria que está adentro. Sin sesión (pantalla de ingreso) no hay. */
function currentUserKey(): string | null {
  return getActiveSession()?.userId ?? null
}

/** Ancho del monitor donde está la app, con la escala de Windows ya contada. */
function monitorWidth(): number {
  const win = BrowserWindow.getAllWindows()[0]
  return (win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()).size.width
}

/**
 * Sin sesión (pantalla de ingreso) no hay tamaño.
 * Lo guardado no cambia por el monitor: en uno más grande vuelve «Muy grande».
 */
function screenSizeOf(stored: StoredSettings): ScreenSize | undefined {
  const key = currentUserKey()
  if (key === null) return undefined
  return screenSizeForMonitor(stored.screenSizeByUser[key] ?? DEFAULT_SCREEN_SIZE, monitorWidth())
}

function toUiSettings(stored: StoredSettings): UiSettings {
  const screenSize = screenSizeOf(stored)
  return {
    zoomFactor: screenSize ? SCREEN_SIZES[screenSize].zoom : LOGIN_ZOOM,
    colorScheme: stored.colorScheme,
    ...(screenSize ? { screenSize } : {}),
    ...(screenSize && isSmallMonitor(monitorWidth()) ? { smallMonitor: true as const } : {}),
  }
}

/** Tamaño y esquema de color tal como los ve la usuaria de ahora. */
export function readSettings(): UiSettings {
  return toUiSettings(readStored())
}

/** Guarda el tamaño de la usuaria de ahora. En la pantalla de ingreso no se guarda. */
function saveScreenSizeForCurrentUser(stored: StoredSettings, size: ScreenSize): StoredSettings {
  const key = currentUserKey()
  if (key === null) return stored
  const updated: StoredSettings = { ...stored, screenSizeByUser: { ...stored.screenSizeByUser, [key]: size } }
  writeStored(updated)
  return updated
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// ---------------------------------------------------------------------------
// Zoom helpers
// ---------------------------------------------------------------------------

function applyZoomToAll(factor: number): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.setZoomFactor(factor)
  }
}

const WINDOW_BACKGROUND: Record<ColorScheme, string> = {
  light: '#f4f5f7',
  dark: '#171412',
}

/** La barra de título de Windows sigue este tema. El fondo evita un flash blanco. */
export function applyWindowChrome(scheme: ColorScheme): void {
  nativeTheme.themeSource = scheme
  const background = WINDOW_BACKGROUND[scheme]
  for (const win of BrowserWindow.getAllWindows()) {
    if (typeof win.setBackgroundColor === 'function') win.setBackgroundColor(background)
  }
}

export function windowBackgroundForScheme(scheme: ColorScheme): string {
  return WINDOW_BACKGROUND[scheme]
}

/** Aplica el zoom guardado a todas las ventanas abiertas. Llamar tras ready-to-show. */
export function applyInitialZoom(): void {
  applyZoomToAll(readSettings().zoomFactor)
}

function changeScreenSize(next: ScreenSize): void {
  const stored = readStored()
  const current = screenSizeOf(stored)
  if (current === undefined || next === current) return
  const settings = toUiSettings(saveScreenSizeForCurrentUser(stored, next))
  applyZoomToAll(settings.zoomFactor)
  notifyRenderer(IPC.UI_SETTINGS_CHANGED, settings)
}

function stepSize(direction: 1 | -1): void {
  const size = screenSizeOf(readStored())
  if (size) changeScreenSize(screenSizeForMonitor(stepScreenSize(size, direction), monitorWidth()))
}

/**
 * Entró, cambió o salió una usuaria.
 * Al entrar no se toca nada: su zoom lo pide la pantalla con APPLY_USER_ZOOM
 * al pasar a la caja o al panel, para que no cambie la pantalla de ingreso.
 * Al salir vuelve el tamaño fijo del ingreso.
 */
export function handleActiveUserChanged(userId: string | null): void {
  if (userId === null) applyUserZoom()
}

/** Aplica el zoom de la usuaria de ahora a todas las ventanas. */
export function applyUserZoom(): UiSettings {
  const settings = toUiSettings(readStored())
  applyZoomToAll(settings.zoomFactor)
  notifyRenderer(IPC.UI_SETTINGS_CHANGED, settings)
  return settings
}

/**
 * Hookea los atajos Ctrl + y Ctrl − (tamaño siguiente y anterior) y Ctrl 0 (Normal)
 * en el webContents indicado. Se llama desde main.ts tras crear la ventana.
 */
export function hookZoomShortcuts(webContents: WebContents): void {
  webContents.on('before-input-event', (event, input) => {
    if (!input.control || input.type !== 'keyDown') return

    if (input.code === 'Equal' || input.code === 'NumpadAdd') {
      event.preventDefault()
      stepSize(1)
    } else if (input.code === 'Minus' || input.code === 'NumpadSubtract') {
      event.preventDefault()
      stepSize(-1)
    } else if (input.code === 'Digit0' || input.code === 'Numpad0') {
      event.preventDefault()
      changeScreenSize(DEFAULT_SCREEN_SIZE)
    }
  })
}

// ---------------------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------------------

let stopListeningUser: (() => void) | null = null

export function registerUiSettingsHandlers(): void {
  stopListeningUser?.()
  stopListeningUser = onActiveUserChange(handleActiveUserChanged)

  ipcMain.handle(IPC.GET_UI_SETTINGS, (): IpcResult<UiSettings> => {
    return { ok: true, data: readSettings() }
  })

  ipcMain.handle(IPC.APPLY_USER_ZOOM, (): IpcResult<UiSettings> => {
    return { ok: true, data: applyUserZoom() }
  })

  ipcMain.handle(IPC.SET_UI_SETTINGS, (_event, payload: unknown): IpcResult<UiSettings> => {
    if (!isPlainObject(payload)) {
      log.error('[ipc:set-ui-settings] Payload inválido', payload)
      return { ok: false, error: 'Payload inválido', code: 'INVALID_PAYLOAD' }
    }
    const parsed = uiSettingsPatchSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:set-ui-settings] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido', code: 'INVALID_PAYLOAD' }
    }
    // Solo cambia lo que vino: el tamaño no toca el tema, ni al revés.
    const { screenSize, colorScheme } = parsed.data
    let updated = readStored()
    if (colorScheme && colorScheme !== updated.colorScheme) {
      updated = { ...updated, colorScheme }
      writeStored(updated)
    }
    if (screenSize) updated = saveScreenSizeForCurrentUser(updated, screenSize)
    const settings = toUiSettings(updated)
    applyZoomToAll(settings.zoomFactor)
    applyWindowChrome(settings.colorScheme)
    notifyRenderer(IPC.UI_SETTINGS_CHANGED, settings)
    return { ok: true, data: settings }
  })
}
