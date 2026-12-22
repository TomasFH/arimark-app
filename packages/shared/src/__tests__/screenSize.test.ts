import { describe, expect, it } from 'vitest'
import { SCREEN_SIZE_IDS, SCREEN_SIZES, stepScreenSize } from '../screenSize'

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
})
