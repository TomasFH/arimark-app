import { describe, expect, it } from 'vitest'
import { countTotal, editCountText, type CountUnit } from '../countAmount'

/** Tecla por tecla, como en el campo. ⌫ borra la última. */
const type = (keys: string, unit: CountUnit = 'kg') => [...keys].reduce(
  (text, key) => editCountText(key === '⌫' ? text.slice(0, -1) : text + key, text, unit), '')

describe('cuenta en el campo del conteo', () => {
  it('suma y resta kilos', () => {
    expect(type('12,5+2,3')).toBe('12,5+2,3')
    expect(countTotal('12,5+2,3', 'kg')).toBe('14,8')
    expect(countTotal('12,5-2', 'kg')).toBe('10,5')
    expect(type('12.5+0.49')).toBe('12,5+0,49')
  })

  it('un segundo + sigue desde el total', () => {
    expect(type('12,5+2,3+4')).toBe('14,8+4')
    expect(type('10+5-3')).toBe('15-3')
    expect(type('12,5+-')).toBe('12,5-')
  })

  it('los miles no se confunden con decimales', () => {
    expect(type('1250+1250')).toBe('1.250+1.250')
    expect(countTotal(type('1250+1250'), 'kg')).toBe('2.500')
    expect(type('1250+2500⌫')).toBe('1.250+250')
    expect(type('999+2+')).toBe('1.001+')
    expect(type('999,5+2+1')).toBe('1.001,5+1')
  })

  it('restar todo o de más deja 0; a medio escribir no cambia nada', () => {
    expect(countTotal('5-5', 'kg')).toBe('0')
    expect(countTotal('5-8', 'kg')).toBe('0')
    expect(countTotal('12,5+', 'kg')).toBe('12,5')
    expect(countTotal('12,5+0', 'kg')).toBe('12,5')
    expect(countTotal('0+3', 'kg')).toBe('3')
  })

  it('borrar el signo vuelve a la cantidad, y no se puede empezar con uno', () => {
    expect(type('1250+⌫')).toBe('1.250')
    expect(type('12,+3')).toBe('12+3')
    expect(type('+3')).toBe('3')
    expect(type('-')).toBe('')
  })

  it('unidades enteras', () => {
    expect(type('30+12', 'unit')).toBe('30+12')
    expect(countTotal('30+12', 'unit')).toBe('42')
    expect(countTotal('30-30', 'unit')).toBe('0')
    expect(type('3,5+2', 'unit')).toBe('35+2')
  })
})
