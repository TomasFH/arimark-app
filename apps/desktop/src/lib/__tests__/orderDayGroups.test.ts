import { describe, expect, it } from 'vitest'
import {
  extraProductCount,
  firstProductText,
  groupOrdersByDay,
  neighborOrderId,
  pickupWhen,
  shortDateLabel,
} from '../orderDayGroups'
import type { OrderRow } from '../../types/hw-api'

function order(overrides: Partial<OrderRow> & Pick<OrderRow, 'id' | 'pickupDate'>): OrderRow {
  return {
    storeId: 's1', customerName: overrides.id, phone: null, items: '', timeSlot: null, pickupTime: null,
    priority: false, notes: null, depositAmount: 0, depositPayments: null, depositMethod: null,
    createdAt: '2026-12-01T10:00:00.000Z', createdBy: 'Ana', updatedAt: null, updatedBy: null,
    readyAt: null, readyBy: null, readyByName: null, budgetItems: null, status: 'pending',
    ...overrides,
  }
}

const line = (name: string, qty: number) => ({
  productId: name, name, unit: 'kg' as const, pluNumber: 1, estimatedQty: qty, unitPrice: 1000,
})

describe('groupOrdersByDay', () => {
  it('arma Vencidos, Hoy, Mañana y un grupo por fecha, en orden', () => {
    const groups = groupOrdersByDay([
      order({ id: 'a', pickupDate: '2026-12-09' }),
      order({ id: 'b', pickupDate: '2026-12-10', status: 'ready' }),
      order({ id: 'c', pickupDate: '2026-12-11' }),
      order({ id: 'd', pickupDate: '2026-12-11' }),
      order({ id: 'e', pickupDate: '2026-12-12' }),
      order({ id: 'f', pickupDate: '2026-12-14' }),
    ], '2026-12-11')
    expect(groups.map(g => [g.title, g.items.length, g.late])).toEqual([
      ['Vencidos', 2, true], ['Hoy', 2, false], ['Mañana', 1, false], ['Lun 14 dic', 1, false],
    ])
  })

  it('un entregado de ayer no cuenta como vencido', () => {
    const groups = groupOrdersByDay([order({ id: 'a', pickupDate: '2026-12-10', status: 'delivered' })], '2026-12-11')
    expect(groups[0]?.late).toBe(false)
    expect(groups[0]?.title).toBe('Jue 10 dic')
  })
})

describe('textos del renglón', () => {
  it('shortDateLabel no se corre por la zona horaria', () => {
    expect(shortDateLabel('2026-12-09')).toBe('mié 9 dic')
  })

  it('+N más cuenta los productos que no se ven', () => {
    expect(extraProductCount(order({ id: 'a', pickupDate: '2026-12-11', budgetItems: [line('A', 1), line('B', 1), line('C', 1)] }))).toBe(2)
    expect(extraProductCount(order({ id: 'a', pickupDate: '2026-12-11', budgetItems: [line('A', 1)] }))).toBe(0)
    expect(extraProductCount(order({ id: 'a', pickupDate: '2026-12-11', items: 'Asado · 2 kg, Chorizo · 1 kg' }))).toBe(1)
  })

  it('el primer producto va completo, sin cortar', () => {
    const o = order({ id: 'a', pickupDate: '2026-12-11', budgetItems: [line('Asado de tira con hueso especial', 2)] })
    expect(firstProductText(o)).toBe('Asado de tira con hueso especial 2 kg')
  })

  it('sin hora dice Turno mañana o Turno tarde, nunca solo Mañana', () => {
    expect(pickupWhen(order({ id: 'a', pickupDate: '2026-12-11', timeSlot: 'morning' })).main).toBe('Turno mañana')
    expect(pickupWhen(order({ id: 'a', pickupDate: '2026-12-11', timeSlot: 'afternoon' })).main).toBe('Turno tarde')
    expect(pickupWhen(order({ id: 'a', pickupDate: '2026-12-11', timeSlot: 'specific', pickupTime: '10:30' })).main).toBe('10:30')
  })
})

describe('neighborOrderId', () => {
  const ids = ['a', 'b', 'c']
  it('sin elegido, abajo va al primero y arriba al último', () => {
    expect(neighborOrderId(ids, null, 1)).toBe('a')
    expect(neighborOrderId(ids, null, -1)).toBe('c')
  })
  it('se queda en los extremos', () => {
    expect(neighborOrderId(ids, 'c', 1)).toBe('c')
    expect(neighborOrderId(ids, 'a', -1)).toBe('a')
    expect(neighborOrderId(ids, 'a', 1)).toBe('b')
  })
  it('lista vacía no elige nada', () => {
    expect(neighborOrderId([], null, 1)).toBeNull()
  })
})
