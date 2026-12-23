import { describe, expect, it } from 'vitest'
import { SCREEN_SIZE_IDS, SCREEN_SIZES, isSmallMonitor, screenSizeForMonitor, screenSizeFromZoom, stepScreenSize } from '../screenSize'

describe('tamaños de pantalla', () => {
  it('se leen como el zoom que reemplazan (120 / 140 / 165 / 190 %)', () => {
    const reading = SCREEN_SIZE_IDS.map(id => SCREEN_SIZES[id].zoom * SCREEN_SIZES[id].letter)
    ;[1.2, 1.4, 1.65, 1.9].forEach((target, i) => expect(reading[i]).toBeCloseTo(target, 1))
  })

  it('sube y baja de a uno, sin pasarse de las puntas', () => {
    expect(stepScreenSize('normal', 1)).toBe('large')
    expect(stepScreenSize('normal', -1)).toBe('small')
    expect(stepScreenSize('xlarge', 1)).toBe('xlarge')
    expect(stepScreenSize('small', -1)).toBe('small')
  })

  it.each([
    [0.8, 'small'], [1.2, 'small'], [1.3, 'normal'], [1.4, 'normal'], [1.5, 'normal'],
    [1.6, 'large'], [1.7, 'large'], [1.8, 'xlarge'], [2, 'xlarge'],
    // Quedaba anotado al cambiar el tema, sin tocar el zoom.
    [1, 'normal'],
  ])('un zoom de %s pasa a %s', (zoom, size) => {
    expect(screenSizeFromZoom(zoom)).toBe(size)
  })
})

describe('monitor chico', () => {
  it('Muy grande baja a Grande y los demás no cambian', () => {
    expect(isSmallMonitor(1366)).toBe(true)
    expect(isSmallMonitor(1920)).toBe(false)
    expect(screenSizeForMonitor('xlarge', 1366)).toBe('large')
    expect(screenSizeForMonitor('xlarge', 1920)).toBe('xlarge')
    expect(screenSizeForMonitor('normal', 1366)).toBe('normal')
  })
})
