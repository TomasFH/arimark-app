import { describe, expect, it } from 'vitest'
import type { ExpenseRow } from '@carniceria/shared'
import { expenseSpending } from '../SummaryExpensesPanel'

function row(id: string, origin: ExpenseRow['origin'], concept: string, providerName: string, amount: number): ExpenseRow {
  return { id, origin, concept, providerName, amount, shiftId: 's', createdAt: '', ymd: '2026-12-21', storeName: 'Norte', notes: null }
}

const ROWS = [
  row('1', 'Mercadería', 'Mercadería: Bondiola', 'Oso', 100),
  row('2', 'Mercadería', 'Mercadería: Matambre, Asado', 'oso', 200),
  row('3', 'Gasto', 'Luz', 'Edesur', 80),
  row('4', 'Gasto', 'Flete', 'Sin proveedor', 25),
  row('5', 'Salario', 'Salario: Mauri', 'Sin proveedor', 180),
  row('6', 'Salario', 'Salario: Lucho', 'Sin proveedor', 170),
  row('7', 'Vale', 'Vale: Mauri', 'Sin proveedor', 30),
  row('8', 'Mercadería', 'Mercadería: Pollo', 'Sin proveedor', 10),
]

describe('en qué se fue la plata', () => {
  it('mezcla proveedores y conceptos en una sola lista, de mayor a menor', () => {
    expect(expenseSpending(ROWS, null).map(item => [item.label, item.detail, item.amount])).toEqual([
      ['Sueldos', 'Mauri, Lucho', 350],
      ['Oso', 'Mercadería', 300],
      ['Edesur', 'Luz', 80],
      ['Vales', 'Mauri', 30],
      ['Flete', null, 25],
      ['Mercadería sin proveedor', null, 10],
    ])
  })

  it('cada gasto se cuenta una sola vez', () => {
    const sum = (items: Array<{ amount: number }>) => items.reduce((total, item) => total + item.amount, 0)
    expect(sum(expenseSpending(ROWS, null))).toBe(sum(ROWS))
  })

  it('mirando solo sueldos, se ve cada persona', () => {
    const salaries = ROWS.filter(item => item.origin === 'Salario')
    expect(expenseSpending(salaries, 'Salario').map(item => item.label)).toEqual(['Mauri', 'Lucho'])
  })
})
