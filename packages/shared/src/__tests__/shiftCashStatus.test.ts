import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CASH_MARGIN,
  closeAmountsForStatus,
  fichaExpectedCash,
  normalizeCashMargin,
  shiftCashStatus,
  shiftCashStatusText,
} from '../shiftCashStatus'

const fmt = (n: number) => `$${n.toLocaleString('es-AR')}`

describe('shiftCashStatus', () => {
  it('exacto es «Dio bien» sin número', () => {
    const status = shiftCashStatus({ cashLeft: 50000, withdrawn: 150000, expectedCash: 200000 }, 1000)
    expect(status).toEqual({ kind: 'ok', difference: 0 })
    expect(shiftCashStatusText(status!, fmt)).toBe('Dio bien')
  })

  it('dentro del margen da bien y dice cuánto, para los dos lados', () => {
    const short = shiftCashStatus({ cashLeft: 50000, withdrawn: 149680, expectedCash: 200000 }, 1000)
    expect(short).toEqual({ kind: 'ok', difference: 320 })
    expect(shiftCashStatusText(short!, fmt)).toBe('Dio bien · faltaron $320')
    const over = shiftCashStatus({ cashLeft: 50000, withdrawn: 151000, expectedCash: 200000 }, 1000)
    expect(over).toEqual({ kind: 'ok', difference: -1000 })
    expect(shiftCashStatusText(over!, fmt)).toBe('Dio bien · sobraron $1.000')
  })

  it('más que el margen es «Faltó» o «Sobró»', () => {
    const short = shiftCashStatus({ cashLeft: 50000, withdrawn: 137519, expectedCash: 200000 }, 1000)
    expect(short).toEqual({ kind: 'short', difference: 12481 })
    expect(shiftCashStatusText(short!, fmt)).toBe('Faltó $12.481')
    const over = shiftCashStatus({ cashLeft: 50000, withdrawn: 151001, expectedCash: 200000 }, 1000)
    expect(over?.kind).toBe('over')
    expect(shiftCashStatusText(over!, fmt)).toBe('Sobró $1.001')
  })

  it('sin los dos montos o sin esperado no hay estado', () => {
    expect(shiftCashStatus({ cashLeft: 50000, withdrawn: null, expectedCash: 200000 }, 1000)).toBeNull()
    expect(shiftCashStatus({ cashLeft: null, withdrawn: null, expectedCash: 200000 }, 1000)).toBeNull()
    expect(shiftCashStatus({ cashLeft: 50000, withdrawn: 150000, expectedCash: null }, 1000)).toBeNull()
  })

  it('un margen que no sirve usa el de fábrica', () => {
    expect(normalizeCashMargin(undefined)).toBe(DEFAULT_CASH_MARGIN)
    expect(normalizeCashMargin(-5)).toBe(DEFAULT_CASH_MARGIN)
    expect(normalizeCashMargin(2500)).toBe(2500)
    expect(normalizeCashMargin(0)).toBe(0)
  })
})

describe('closeAmountsForStatus', () => {
  it('con el total contado, lo retirado es el total menos lo que quedó', () => {
    expect(closeAmountsForStatus({ cashLeft: 50000, closingCash: 200000, deliveredAmount: null }))
      .toEqual({ cashLeft: 50000, withdrawn: 150000 })
  })

  it('cierre viejo sin «quedó»: quedó = total − entregado', () => {
    expect(closeAmountsForStatus({ cashLeft: null, closingCash: 200000, deliveredAmount: 150000 }))
      .toEqual({ cashLeft: 50000, withdrawn: 150000 })
  })

  it('sin total usa los dos montos escritos', () => {
    expect(closeAmountsForStatus({ cashLeft: 50000, closingCash: null, deliveredAmount: 150000 }))
      .toEqual({ cashLeft: 50000, withdrawn: 150000 })
    expect(closeAmountsForStatus({ cashLeft: 50000, closingCash: null, deliveredAmount: null }))
      .toEqual({ cashLeft: 50000, withdrawn: null })
  })
})

describe('fichaExpectedCash', () => {
  it('apertura + efectivo + ingresos + efectivo por digital − gastos', () => {
    expect(fichaExpectedCash({
      openingCash: 20000,
      cashTotal: 300000,
      contributionTotal: 5000,
      walletCashTotal: 10000,
      expenseTotal: 40000,
    })).toBe(295000)
  })

  it('sin un número no inventa', () => {
    expect(fichaExpectedCash({
      openingCash: 20000,
      cashTotal: null,
      contributionTotal: 0,
      walletCashTotal: 0,
      expenseTotal: 0,
    })).toBeNull()
  })
})
