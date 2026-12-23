/**
 * Tamaños de pantalla de la app de escritorio.
 * Cada uno junta un zoom moderado de la ventana con una letra más grande: así
 * crece lo que se lee y casi no crecen los márgenes. Lectura final = zoom × letra.
 */
export const SCREEN_SIZE_IDS = ['small', 'normal', 'large', 'xlarge'] as const

export type ScreenSize = (typeof SCREEN_SIZE_IDS)[number]

export const DEFAULT_SCREEN_SIZE: ScreenSize = 'normal'

export const SCREEN_SIZES: Record<ScreenSize, { label: string; zoom: number; letter: number }> = {
  small: { label: 'Chico', zoom: 1.05, letter: 1.14 },
  normal: { label: 'Normal', zoom: 1.2, letter: 1.17 },
  large: { label: 'Grande', zoom: 1.3, letter: 1.27 },
  xlarge: { label: 'Muy grande', zoom: 1.4, letter: 1.36 },
}

/**
 * El tamaño más parecido al zoom en porcentaje que usaba la usuaria (1.4 = 140 %).
 * 100 % es Normal: quedaba anotado al cambiar el tema, sin haber tocado el zoom.
 */
export function screenSizeFromZoom(zoom: number): ScreenSize {
  if (zoom === 1) return DEFAULT_SCREEN_SIZE
  if (zoom < 1.3) return 'small'
  if (zoom < 1.55) return 'normal'
  if (zoom < 1.75) return 'large'
  return 'xlarge'
}

/** Ancho de monitor desde el que entra «Muy grande». 1366 y 1440 quedan abajo. */
const XLARGE_MIN_WIDTH = 1500

/** En un monitor chico no entra «Muy grande». */
export function isSmallMonitor(width: number): boolean {
  return width < XLARGE_MIN_WIDTH
}

/** El tamaño que se usa en ese monitor: si «Muy grande» no entra, «Grande». */
export function screenSizeForMonitor(size: ScreenSize, width: number): ScreenSize {
  return size === 'xlarge' && isSmallMonitor(width) ? 'large' : size
}

/** El tamaño siguiente (+1) o anterior (−1). En las puntas se queda donde está. */
export function stepScreenSize(size: ScreenSize, step: 1 | -1): ScreenSize {
  return SCREEN_SIZE_IDS[SCREEN_SIZE_IDS.indexOf(size) + step] ?? size
}
