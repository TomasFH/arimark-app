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

/** El tamaño siguiente (+1) o anterior (−1). En las puntas se queda donde está. */
export function stepScreenSize(size: ScreenSize, step: 1 | -1): ScreenSize {
  return SCREEN_SIZE_IDS[SCREEN_SIZE_IDS.indexOf(size) + step] ?? size
}
