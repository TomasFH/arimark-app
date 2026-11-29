import { describe, expect, it } from 'vitest'
import { deviceNameFromHint } from '../deviceName'

describe('deviceNameFromHint', () => {
  it('devuelve el nombre del equipo', () => {
    expect(deviceNameFromHint('CAJA-CAMARONES/win32/x64')).toBe('CAJA-CAMARONES')
  })

  it('sin dato devuelve vacío', () => {
    expect(deviceNameFromHint(null)).toBe('')
    expect(deviceNameFromHint(undefined)).toBe('')
    expect(deviceNameFromHint('')).toBe('')
  })

  it('un texto sin barras se muestra entero', () => {
    expect(deviceNameFromHint(' PC-1 ')).toBe('PC-1')
  })
})
