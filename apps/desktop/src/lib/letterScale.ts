/**
 * Letra del tamaño de pantalla elegido.
 * El proceso principal pone el zoom; acá se fija cuánto más crece la letra.
 * Solo la usan las zonas con la clase `letter-scale` (ver index.css y tailwind.config.ts):
 * las pantallas que todavía no se acomodaron quedan con la letra de siempre.
 */
import { SCREEN_SIZES, type ScreenSize } from '@carniceria/shared'

export function applyLetterScale(size: ScreenSize | undefined): void {
  const letter = size ? SCREEN_SIZES[size].letter : 1
  document.documentElement.style.setProperty('--letter-chosen', String(letter))
}
