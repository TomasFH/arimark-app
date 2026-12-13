import { describe, it, expect } from 'vitest'
import type { CustomerHistoryMove } from '@carniceria/shared'
import type { CustomerDebtSummary } from '../../types/hw-api'
import {
  accountKey,
  DEFAULT_DEBTS_SORT,
  filterCounts,
  nextSort,
  olderMoves,
  sortAccounts,
  visibleAccounts,
} from '../debtsBoard'

function account(name: string, balance: number, extra: Partial<CustomerDebtSummary> = {}): CustomerDebtSummary {
  return {
    customerId: `id-${name}`,
    customerName: name,
    customerDni: null,
    customerPhone: null,
    storeId: 'store-a',
    storeName: 'San Martín',
    balance,
    openingBalance: 0,
    lastEventAt: '2026-11-20T12:00:00.000Z',
    events: [],
    confirmed: true,
    ...extra,
  }
}

const rows = [
  account('Jorge', 70_000, { lastEventAt: '2026-11-30T12:00:00.000Z' }),
  account('Ángela', 8_000, { customerPhone: '11 2345-6789' }),
  account('Roque', -2_000),
  account('Prueba', 0, { customerDni: '30.123.456' }),
  account('Osvaldo', 0.004),
]

describe('debtsBoard', () => {
  it('cuenta los que deben, los que tienen a favor y todos; centavos sueltos son cero', () => {
    expect(filterCounts(rows)).toEqual({ owe: 2, credit: 1, all: 5 })
  })

  it('de entrada solo los que deben; «A favor» y «Todos» filtran', () => {
    expect(visibleAccounts(rows, 'owe', '').map(r => r.customerName)).toEqual(['Jorge', 'Ángela'])
    expect(visibleAccounts(rows, 'credit', '').map(r => r.customerName)).toEqual(['Roque'])
    expect(visibleAccounts(rows, 'all', '')).toHaveLength(5)
  })

  it('al buscar encuentra también a los que están al día, sin tildes y por teléfono o DNI', () => {
    expect(visibleAccounts(rows, 'owe', 'prueba').map(r => r.customerName)).toEqual(['Prueba'])
    expect(visibleAccounts(rows, 'owe', 'angela').map(r => r.customerName)).toEqual(['Ángela'])
    expect(visibleAccounts(rows, 'owe', '6789').map(r => r.customerName)).toEqual(['Ángela'])
    expect(visibleAccounts(rows, 'owe', '30123').map(r => r.customerName)).toEqual(['Prueba'])
  })

  it('ordena por saldo de mayor a menor de entrada, y por nombre o fecha al tocar la columna', () => {
    expect(sortAccounts(rows, DEFAULT_DEBTS_SORT).map(r => r.customerName)[0]).toBe('Jorge')
    const byName = nextSort(DEFAULT_DEBTS_SORT, 'name')
    expect(byName).toEqual({ key: 'name', dir: 'asc' })
    expect(sortAccounts(rows, byName).map(r => r.customerName)).toEqual(['Ángela', 'Jorge', 'Osvaldo', 'Prueba', 'Roque'])
    expect(nextSort(byName, 'name')).toEqual({ key: 'name', dir: 'desc' })
    expect(sortAccounts(rows, nextSort(DEFAULT_DEBTS_SORT, 'last'))[0]?.customerName).toBe('Jorge')
  })

  it('la misma persona en dos locales son dos cuentas', () => {
    const a = account('Jorge', 1, { storeId: 'a' })
    const b = account('Jorge', 1, { storeId: 'b' })
    expect(accountKey(a)).not.toBe(accountKey(b))
  })

  it('de la nube agrega solo lo que la ficha no muestra ya, del más nuevo al más viejo', () => {
    const move = (id: string, createdAt: string): CustomerHistoryMove => ({
      id, createdAt, eventType: 'created', amount: 100, shiftId: null, createdBy: 'u', createdByName: null, notes: null,
    })
    const loaded = [move('local', '2026-11-30'), move('viejo', '2026-10-01'), move('mas-viejo', '2026-09-01'), move('viejo', '2026-10-01')]
    expect(olderMoves(new Set(['local']), loaded).map(m => m.id)).toEqual(['viejo', 'mas-viejo'])
  })
})
