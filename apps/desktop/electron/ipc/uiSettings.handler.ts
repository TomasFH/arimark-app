/**
 * Handler de preferencias de UI (zoom por usuaria, esquema de color por PC).
 * Persiste en {userData}/ui-settings.json (no sensible → no safeStorage).
 * Nada de esto viaja a Firestore.
 * También expone funciones para que main.ts pueda aplicar el zoom inicial
 * y hookear los atajos de teclado Ctrl+=/Ctrl+-.
 */
import { ipcMain, app, BrowserWindow, nativeTheme, type WebContents } from 'electron'
import { z } from 'zod'
import fs from 'fs'
import path from 'path'
import log from 'electron-log'
import { DEFAULT_SCREEN_SIZE, SCREEN_SIZES, SCREEN_SIZE_IDS, stepScreenSize, type ScreenSize } from '@carniceria/shared'
import { IPC } from './channels'
import type { IpcResult } from '../../src/types/hw-api'
import { notifyRenderer } from '../licensing/notifyRenderer'
import { getActiveSession, onActiveUserChange } from '../activeSession'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export const colorSchemeSchema = z.enum(['light', 'dark'])
const screenSizeSchema = z.enum(SCREEN_SIZE_IDS)

/** Lo que ve la pantalla: el zoom ya es el de la usuaria que está adentro. */
export const uiSettingsSchema = z.object({
  zoomFactor: z.number().min(0.6).max(2.0).default(1.0),
  /** Tamaño elegido. Sin él, la usuaria sigue con el zoom en porcentaje. */
  screenSize: screenSizeSchema.optional(),
  colorScheme: colorSchemeSchema.default('light'),
})

/** Lo que se guarda en el archivo de la PC: un zoom o un tamaño por usuaria + el esquema de color (por PC). */
const storedSchema = z.object({
  colorScheme: colorSchemeSchema.default('light'),
  zoomByUser: z.record(z.string(), z.number().min(0.6).max(2.0)).default({}),
  /** Quien eligió un tamaño no usa su zoom de `zoomByUser`. */
  screenSizeByUser: z.record(z.string(), screenSizeSchema).default({}),
  /** Marca del reinicio de zooms: el zoom viejo (uno por PC) se descarta una sola vez. */
  zoomPerUserMigrated: z.boolean().default(false),
})

type StoredSettings = z.infer<typeof storedSchema>

export type UiSettings = z.infer<typeof uiSettingsSchema>
export type ColorScheme = z.infer<typeof colorSchemeSchema>

const DEFAULT_ZOOM = 1.0
/** La pantalla de ingreso tiene siempre el mismo tamaño, sea quien sea la última. */
export const LOGIN_ZOOM = 1.2
const STEP = 0.1
const MIN_ZOOM = 0.6
const MAX_ZOOM = 2.0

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
 * Lee el archivo. La primera vez con la versión nueva, descarta el zoom viejo
 * (uno por PC) y deja la marca para que no se repita.
 */
function readStored(): StoredSettings {
  let parsed: StoredSettings
  try {
    const raw = fs.readFileSync(getSettingsPath(), 'utf-8')
    const json: unknown = JSON.parse(raw)
    const colorScheme = isPlainObject(json) ? json.colorScheme : undefined
    const migrated = isPlainObject(json) && json.zoomPerUserMigrated === true
    parsed = migrated
      ? storedSchema.parse(json)
      : storedSchema.parse({ colorScheme, zoomPerUserMigrated: true })
    if (!migrated) writeStored(parsed)
  } catch {
    return storedSchema.parse({ zoomPerUserMigrated: true })
  }
  return parsed
}

/** La usuaria que está adentro. Sin sesión (pantalla de ingreso) no hay. */
function currentZoomKey(): string | null {
  return getActiveSession()?.userId ?? null
}

function zoomOf(stored: StoredSettings): number {
  const key = currentZoomKey()
  if (key === null) return LOGIN_ZOOM
  const size = stored.screenSizeByUser[key]
  if (size) return SCREEN_SIZES[size].zoom
  return stored.zoomByUser[key] ?? DEFAULT_ZOOM
}

function screenSizeOf(stored: StoredSettings): ScreenSize | undefined {
  const key = currentZoomKey()
  return key === null ? undefined : stored.screenSizeByUser[key]
}

function toUiSettings(stored: StoredSettings): UiSettings {
  const screenSize = screenSizeOf(stored)
  return {
    zoomFactor: zoomOf(stored),
    colorScheme: stored.colorScheme,
    ...(screenSize ? { screenSize } : {}),
  }
}

/** Zoom y esquema de color tal como los ve la usuaria de ahora. */
export function readSettings(): UiSettings {
  return toUiSettings(readStored())
}

/**
 * Guarda el zoom de la usuaria de ahora. En la pantalla de ingreso no se
 * guarda: Ctrl + / Ctrl − cambian el tamaño solo hasta que alguien entra.
 * Elegir un porcentaje deja sin efecto el tamaño que tuviera.
 */
function saveZoomForCurrentUser(stored: StoredSettings, zoom: number): StoredSettings {
  const key = currentZoomKey()
  if (key === null) {
    writeStored(stored)
    return stored
  }
  const screenSizeByUser = { ...stored.screenSizeByUser }
  delete screenSizeByUser[key]
  const updated: StoredSettings = {
    ...stored,
    zoomByUser: { ...stored.zoomByUser, [key]: zoom },
    screenSizeByUser,
  }
  writeStored(updated)
  return updated
}

/** Guarda el tamaño de la usuaria de ahora. En la pantalla de ingreso no se guarda. */
function saveScreenSizeForCurrentUser(stored: StoredSettings, size: ScreenSize): StoredSettings {
  const key = currentZoomKey()
  const updated: StoredSettings = key === null
    ? stored
    : { ...stored, screenSizeByUser: { ...stored.screenSizeByUser, [key]: size } }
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
  if (next === screenSizeOf(stored)) return
  const settings = toUiSettings(saveScreenSizeForCurrentUser(stored, next))
  applyZoomToAll(settings.zoomFactor)
  notifyRenderer(IPC.UI_SETTINGS_CHANGED, settings)
}

function changeZoom(next: number): void {
  if (currentZoomKey() === null) return
  const stored = readStored()
  if (next === zoomOf(stored)) return
  const updated = saveZoomForCurrentUser(stored, next)
  applyZoomToAll(next)
  notifyRenderer(IPC.UI_SETTINGS_CHANGED, toUiSettings(updated))
}

/** Con un tamaño elegido, pasa al siguiente. Con el zoom en porcentaje, 10 puntos. */
function adjustZoom(direction: 1 | -1): void {
  const stored = readStored()
  const size = screenSizeOf(stored)
  if (size) {
    changeScreenSize(stepScreenSize(size, direction))
    return
  }
  const next = zoomOf(stored) + direction * STEP
  changeZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(next * 100) / 100)))
}

function resetZoom(): void {
  if (screenSizeOf(readStored())) changeScreenSize(DEFAULT_SCREEN_SIZE)
  else changeZoom(DEFAULT_ZOOM)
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
 * Hookea los atajos Ctrl+= (zoom in), Ctrl+- (zoom out) y Ctrl+0 (reset)
 * en el webContents indicado. Se llama desde main.ts tras crear la ventana.
 */
export function hookZoomShortcuts(webContents: WebContents): void {
  webContents.on('before-input-event', (event, input) => {
    if (!input.control || input.type !== 'keyDown') return

    if (input.code === 'Equal' || input.code === 'NumpadAdd') {
      event.preventDefault()
      adjustZoom(1)
    } else if (input.code === 'Minus' || input.code === 'NumpadSubtract') {
      event.preventDefault()
      adjustZoom(-1)
    } else if (input.code === 'Digit0' || input.code === 'Numpad0') {
      event.preventDefault()
      resetZoom()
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
    // Merge parcial: un cambio de zoom no debe resetear colorScheme (y viceversa).
    const current = readSettings()
    const parsed = uiSettingsSchema.safeParse({ ...current, ...payload })
    if (!parsed.success) {
      log.error('[ipc:set-ui-settings] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido', code: 'INVALID_PAYLOAD' }
    }
    const stored = { ...readStored(), colorScheme: parsed.data.colorScheme }
    // Un porcentaje distinto del actual reemplaza al tamaño; si no, el tamaño manda.
    const pickedZoom = payload.zoomFactor !== undefined && parsed.data.zoomFactor !== current.zoomFactor
    const updated = parsed.data.screenSize && !pickedZoom
      ? saveScreenSizeForCurrentUser(stored, parsed.data.screenSize)
      : saveZoomForCurrentUser(stored, parsed.data.zoomFactor)
    const settings = toUiSettings(updated)
    applyZoomToAll(settings.zoomFactor)
    applyWindowChrome(settings.colorScheme)
    notifyRenderer(IPC.UI_SETTINGS_CHANGED, settings)
    return { ok: true, data: settings }
  })
}
