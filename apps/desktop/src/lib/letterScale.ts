/**
 * Letra del tamaño de pantalla elegido.
 * El proceso principal pone el zoom; acá se fija cuánto más crece la letra.
 * Crecen los tamaños de letra y los anchos de tailwind.config.ts. Sin tamaño (ingreso) queda en 1.
 */
import { SCREEN_SIZES, type ScreenSize } from '@carniceria/shared'

export function applyLetterScale(size: ScreenSize | undefined): void {
  const letter = size ? SCREEN_SIZES[size].letter : 1
  document.documentElement.style.setProperty('--letter', String(letter))
}
