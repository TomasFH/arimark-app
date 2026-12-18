import { describe, expect, it } from 'vitest'
import { talonScrollTop } from '../talonScroll'

describe('talonScrollTop', () => {
  it('centra la fila en la parte que no tapa el encabezado', () => {
    // Visible: 600 − 200 = 400. Fila de 40 en 1000: queda a 180 del encabezado.
    expect(talonScrollTop({ rowTop: 1000, rowHeight: 40, viewportHeight: 600, headerHeight: 200 })).toBe(620)
  })

  it('una fila más alta que lo visible arranca justo debajo del encabezado', () => {
    // La pregunta del dudoso abierta: el comienzo (hora y total) tiene que verse.
    expect(talonScrollTop({ rowTop: 1000, rowHeight: 500, viewportHeight: 600, headerHeight: 200 })).toBe(792)
  })

  it('nunca pide un desplazamiento negativo', () => {
    expect(talonScrollTop({ rowTop: 10, rowHeight: 40, viewportHeight: 600, headerHeight: 200 })).toBe(0)
  })

  it('sin encabezado centra en toda la ventana', () => {
    expect(talonScrollTop({ rowTop: 1000, rowHeight: 100, viewportHeight: 600, headerHeight: 0 })).toBe(750)
  })
})
