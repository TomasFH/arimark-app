import os from 'os'

/**
 * Identifica la PC que escribe un registro: `hostname/plataforma/arquitectura`.
 * No es un secreto ni un id estable: si cambia el nombre del equipo, cambia.
 * Sirve para saber desde qué PC se hizo algo, no para autorizar.
 * No se muestra en pantalla: lo que se muestra es quién lo hizo.
 */
export function getDeviceHint(): string {
  return `${os.hostname()}/${os.platform()}/${os.arch()}`
}
