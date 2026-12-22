/**
 * COPY_SCREEN_IMAGE — copia al portapapeles una imagen de lo que muestra la ventana,
 * para pegarla en WhatsApp. No guarda ningún archivo ni sale de la PC.
 */
import { clipboard, ipcMain } from 'electron'
import log from 'electron-log'
import { IPC } from './channels'
import type { IpcResult } from '../../src/types/hw-api'

export function registerCopyScreenImageHandler(): void {
  ipcMain.handle(IPC.COPY_SCREEN_IMAGE, async (event): Promise<IpcResult> => {
    try {
      const image = await event.sender.capturePage()
      // Ventana minimizada o tapada por Windows: la captura viene vacía.
      if (image.isEmpty()) return { ok: false, error: 'No se pudo copiar la imagen.', code: 'EMPTY_IMAGE' }
      clipboard.writeImage(image)
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:copy-screen-image] Error', err)
      return { ok: false, error: 'No se pudo copiar la imagen.', code: 'CAPTURE_ERROR' }
    }
  })
}
