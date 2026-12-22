import { describe, expect, it } from 'vitest'
import {
  quoteButcherValeDiscount,
  exceptionalDiscountLabel,
  goodsCoveredByCash,
  minCashForDiscount,
  quoteCashDiscount,
  remainderIncludesCash,
  removeDiscountBlock,
  resolveCashDiscountRule,
  roundCashDiscount,
  saleTotalFromQuote,
} from '../cashDiscount'

const RULE = { minAmount: 50000, percent: 10 }

describe('roundCashDiscount', () => {
  it('redondea el 10% de 100000 a 10000', () => {
    expect(roundCashDiscount(100000, 10)).toBe(10000)
  })

  it('percent 0 no descuenta', () => {
    expect(roundCashDiscount(100000, 0)).toBe(0)
  })
})

describe('goodsCoveredByCash', () => {
  it('36.000 al 10% cubren 40.000, y no pasa del ticket', () => {
    expect(goodsCoveredByCash(36000, 10, 80000)).toBe(40000)
    expect(goodsCoveredByCash(1000, 10, 80000)).toBe(1111)
    expect(goodsCoveredByCash(72000, 10, 80000)).toBe(80000)
  })
})

describe('quoteCashDiscount — ejemplo acordado', () => {
  it('100000 − 10% = 90000; seña cash 20000 → cobrar 70000', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      depositAmount: 20000,
      depositDigitalAmount: 0,
      remainderIncludesCash: true,
    })
    expect(quote.eligible).toBe(true)
    expect(quote.discountAmount).toBe(10000)
    expect(quote.discountedTotal).toBe(90000)
    expect(quote.amountDue).toBe(70000)
    expect(saleTotalFromQuote(quote, 100000)).toBe(90000)
  })

  it('seña digital: descuenta los 80000 en efectivo, cobra 72000', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      depositAmount: 20000,
      depositDigitalAmount: 20000,
      remainderIncludesCash: true,
    })
    expect(quote.discountBase).toBe(80000)
    expect(quote.discountAmount).toBe(8000)
    expect(quote.amountDue).toBe(72000)
    expect(saleTotalFromQuote(quote, 100000)).toBe(92000)
  })

  it('saldo 100% digital no aplica', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      remainderIncludesCash: false,
    })
    expect(quote.eligible).toBe(false)
    expect(quote.amountDue).toBe(100000)
  })

  it('fiado no aplica', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      isDebt: true,
      remainderIncludesCash: true,
    })
    expect(quote.eligible).toBe(false)
    expect(quote.amountDue).toBe(100000)
  })

  it('debajo del mínimo no aplica', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 49999,
      remainderIncludesCash: true,
    })
    expect(quote.eligible).toBe(false)
  })

  it('mixto con efectivo descuenta el ticket entero si el efectivo lo cubre', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      remainderIncludesCash: true,
      cashAmount: 90000,
    })
    expect(quote.eligible).toBe(true)
    expect(quote.discountBase).toBe(100000)
    expect(quote.discountAmount).toBe(10000)
    expect(quote.amountDue).toBe(90000)
  })

  it('el descuento es solo de la parte en efectivo, y $1.000 no alcanza el mínimo', () => {
    const tiny = quoteCashDiscount({
      rule: { minAmount: 40000, percent: 10 },
      itemTotal: 80000,
      remainderIncludesCash: true,
      cashAmount: 1000,
    })
    expect(tiny.eligible).toBe(false)
    expect(tiny.amountDue).toBe(80000)

    const enough = quoteCashDiscount({
      rule: { minAmount: 40000, percent: 10 },
      itemTotal: 80000,
      remainderIncludesCash: true,
      cashAmount: 36000,
    })
    expect(enough.eligible).toBe(true)
    expect(enough.discountBase).toBe(40000)
    expect(enough.discountAmount).toBe(4000)
    expect(enough.amountDue).toBe(76000)
  })
})

describe('quoteCashDiscount — descuento forzado', () => {
  it('aplica el % sin mínimo ni efectivo', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 40000,
      remainderIncludesCash: false,
      force: true,
    })
    expect(quote.eligible).toBe(true)
    expect(quote.discountAmount).toBe(4000)
    expect(quote.discountPercent).toBe(10)
    expect(quote.discountedTotal).toBe(36000)
    expect(quote.amountDue).toBe(36000)
    expect(saleTotalFromQuote(quote, 40000)).toBe(36000)
  })

  it('aplica aunque la seña sea digital', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      depositAmount: 20000,
      depositDigitalAmount: 20000,
      remainderIncludesCash: false,
      force: true,
    })
    expect(quote.eligible).toBe(true)
    expect(quote.discountAmount).toBe(10000)
    expect(quote.amountDue).toBe(70000)
    expect(saleTotalFromQuote(quote, 100000)).toBe(90000)
  })

  it('sin force sigue exigiendo mínimo y efectivo', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 40000,
      remainderIncludesCash: false,
    })
    expect(quote.eligible).toBe(false)
    expect(quote.amountDue).toBe(40000)
  })

  it('force con 0% no descuenta', () => {
    const quote = quoteCashDiscount({
      rule: { minAmount: 0, percent: 0 },
      itemTotal: 100000,
      remainderIncludesCash: false,
      force: true,
    })
    expect(quote.eligible).toBe(false)
    expect(quote.discountAmount).toBe(0)
    expect(quote.amountDue).toBe(100000)
  })

  it('force no aplica en fiado', () => {
    const quote = quoteCashDiscount({
      rule: RULE,
      itemTotal: 100000,
      isDebt: true,
      remainderIncludesCash: true,
      force: true,
    })
    expect(quote.eligible).toBe(false)
    expect(quote.amountDue).toBe(100000)
  })
})

describe('exceptionalDiscountLabel', () => {
  it('arma la marca corta con el porcentaje', () => {
    expect(exceptionalDiscountLabel(10)).toBe('descuento aparte 10%')
    expect(exceptionalDiscountLabel(0)).toBe('descuento aparte 0%')
  })
})

describe('resolveCashDiscountRule', () => {
  const fallback = { minAmount: 50000, percent: 10 }
  const weekend: Array<{
    days: Array<0 | 6>
    morning: { minAmount: number; percent: number }
    afternoon: { minAmount: number; percent: number }
  }> = [{
    days: [0, 6],
    morning: { minAmount: 0, percent: 15 },
    afternoon: { minAmount: 0, percent: 20 },
  }]

  it('usa la regla general si el día no está en un bloque', () => {
    expect(resolveCashDiscountRule({
      fallback,
      schedule: weekend,
      weekday: 1,
      shiftType: 'morning',
    })).toEqual(fallback)
  })

  it('usa mañana o tarde del bloque; evening es tarde', () => {
    expect(resolveCashDiscountRule({
      fallback,
      schedule: weekend,
      weekday: 6,
      shiftType: 'morning',
    }).percent).toBe(15)
    expect(resolveCashDiscountRule({
      fallback,
      schedule: weekend,
      weekday: 0,
      shiftType: 'evening',
    }).percent).toBe(20)
  })

  it('quitar el único horario lo saca; no lo deja vacío', () => {
    expect(removeDiscountBlock(weekend, 0)).toEqual([])
  })

  it('quitar uno de varios deja el resto', () => {
    const second = {
      days: [3] as const,
      morning: { minAmount: 0, percent: 5 },
      afternoon: { minAmount: 0, percent: 5 },
    }
    expect(removeDiscountBlock([...weekend, { ...second, days: [...second.days] }], 0)).toEqual([
      { ...second, days: [...second.days] },
    ])
  })

  it('0 % en el bloque apaga el descuento ese turno', () => {
    expect(resolveCashDiscountRule({
      fallback,
      schedule: [{
        days: [3],
        morning: { minAmount: 0, percent: 0 },
        afternoon: { minAmount: 0, percent: 0 },
      }],
      weekday: 3,
      shiftType: 'morning',
    }).percent).toBe(0)
  })
})

describe('quoteButcherValeDiscount', () => {
  const rule = { minAmount: 60000, percentAbove: 10, percentBelow: 5 }

  it('desde el monto va el % de arriba (llegar justo cuenta)', () => {
    expect(quoteButcherValeDiscount(rule, 60000)).toEqual({ percent: 10, discountAmount: 6000, total: 54000 })
  })

  it('debajo del monto va el % de abajo', () => {
    expect(quoteButcherValeDiscount(rule, 59999)).toEqual({ percent: 5, discountAmount: 3000, total: 56999 })
  })

  it('todo en 0 no descuenta', () => {
    expect(quoteButcherValeDiscount({ minAmount: 0, percentAbove: 0, percentBelow: 0 }, 50000))
      .toEqual({ percent: 0, discountAmount: 0, total: 50000 })
  })

  it('monto en 0: todos los vales llevan el % de arriba', () => {
    expect(quoteButcherValeDiscount({ minAmount: 0, percentAbove: 10, percentBelow: 5 }, 1000).percent).toBe(10)
  })

  it('porcentajes fuera de rango se acotan a 0–100', () => {
    expect(quoteButcherValeDiscount({ minAmount: 0, percentAbove: 150, percentBelow: 0 }, 1000).total).toBe(0)
  })
})

describe('minCashForDiscount', () => {
  const rule = { minAmount: 60000, percent: 10 }

  it('venta de $300.000 con mínimo $60.000 al 10%: desde $54.000, total $294.000', () => {
    const min = minCashForDiscount({ rule, itemTotal: 300000 })
    expect(min?.cash).toBe(54000)
    expect(min?.quote.amountDue).toBe(294000)
  })

  it('es justo el borde: con un peso menos el descuento no sale', () => {
    for (const percent of [1, 7, 10, 15, 33, 50, 99]) {
      for (const minAmount of [1, 999, 40000, 60000, 123457]) {
        const input = { rule: { minAmount, percent }, itemTotal: 500000, remainderIncludesCash: true }
        const min = minCashForDiscount(input)
        expect(min).not.toBeNull()
        expect(quoteCashDiscount({ ...input, cashAmount: min!.cash }).eligible).toBe(true)
        expect(quoteCashDiscount({ ...input, cashAmount: min!.cash - 1 }).eligible).toBe(false)
      }
    }
  })

  it('la venta justa en el mínimo se alcanza pagando todo en efectivo', () => {
    expect(minCashForDiscount({ rule, itemTotal: 60000 })?.cash).toBe(54000)
    expect(minCashForDiscount({ rule, itemTotal: 59999 })).toBeNull()
  })

  it('no hay mínimo que mostrar sin descuento o sin mínimo', () => {
    expect(minCashForDiscount({ rule: { minAmount: 60000, percent: 0 }, itemTotal: 300000 })).toBeNull()
    expect(minCashForDiscount({ rule: { minAmount: 0, percent: 10 }, itemTotal: 300000 })).toBeNull()
  })

  it('la seña digital no cuenta para llegar, y puede impedirlo', () => {
    const deposit = { depositAmount: 20000, depositDigitalAmount: 20000 }
    expect(minCashForDiscount({ rule, itemTotal: 300000, ...deposit })?.cash).toBe(54000)
    expect(minCashForDiscount({ rule, itemTotal: 80000, ...deposit })?.cash).toBe(54000)
    expect(minCashForDiscount({ rule, itemTotal: 79999, ...deposit })).toBeNull()
  })

  it('la seña en efectivo cuenta para llegar', () => {
    expect(minCashForDiscount({ rule, itemTotal: 100000, depositAmount: 20000 })?.cash).toBe(34000)
    expect(minCashForDiscount({ rule, itemTotal: 100000, depositAmount: 54000 })?.cash).toBe(0)
  })
})

describe('quoteCashDiscount — seña en efectivo con una parte digital', () => {
  const rule = { minAmount: 60000, percent: 10 }
  const quoteWith = (depositAmount: number, cashAmount: number, more = {}) =>
    quoteCashDiscount({ rule, itemTotal: 100000, depositAmount, cashAmount, remainderIncludesCash: cashAmount > 0, ...more })

  it('seña $20.000 y $60.000 en efectivo: quedan $11.111 digitales', () => {
    const quote = quoteWith(20000, 60000)
    expect(quote).toMatchObject({ discountBase: 88889, discountAmount: 8889, discountedTotal: 91111, amountDue: 71111 })
  })

  it('seña $60.000 y el resto digital: quedan $33.333', () => {
    expect(quoteWith(60000, 0)).toMatchObject({ discountBase: 66667, discountAmount: 6667, amountDue: 33333 })
  })

  it('seña $50.000 y $40.000 en efectivo: el mismo total que «Cobro en efectivo»', () => {
    expect(quoteWith(50000, 40000)).toMatchObject({ discountAmount: 10000, discountedTotal: 90000, amountDue: 40000 })
    expect(quoteWith(50000, 0, { cashAmount: undefined, remainderIncludesCash: true }).amountDue).toBe(40000)
  })

  it('si la seña no alcanza sola, no descuenta', () => {
    expect(quoteWith(53000, 0)).toMatchObject({ eligible: false, amountDue: 47000 })
  })

  it('la seña digital no suma para el mínimo, pero tampoco anula el descuento', () => {
    const allCash = { cashAmount: undefined, remainderIncludesCash: true }
    // $1.000 de seña digital: los otros $99.000 en efectivo llevan su 10%.
    expect(quoteWith(1000, 0, { ...allCash, depositDigitalAmount: 1000 })).toMatchObject({ discountBase: 99000, amountDue: 89100 })
    // Quedan $40.000: no llega a los $60.000.
    expect(quoteWith(60000, 0, { ...allCash, depositDigitalAmount: 60000 })).toMatchObject({ eligible: false, amountDue: 40000 })
    // $54.000 cubren justo $60.000; el resto va digital.
    expect(quoteWith(20000, 54000, { depositDigitalAmount: 20000 })).toMatchObject({ discountBase: 60000, amountDue: 74000 })
    expect(quoteWith(20000, 53999, { depositDigitalAmount: 20000 })).toMatchObject({ eligible: false, amountDue: 80000 })
  })

  it('seña mitad efectivo y mitad digital: cuenta solo la parte en efectivo', () => {
    // $10.000 de la seña + $44.000 de ahora = $54.000 en efectivo.
    expect(quoteWith(20000, 44000, { depositDigitalAmount: 10000 })).toMatchObject({ discountBase: 60000, amountDue: 74000 })
  })

  it('el fiado nunca descuenta, tampoco con seña', () => {
    expect(quoteWith(60000, 0, { isDebt: true })).toMatchObject({ eligible: false, amountDue: 40000 })
    expect(quoteWith(60000, 0, { isDebt: true, force: true })).toMatchObject({ eligible: false, amountDue: 40000 })
  })

  it('una seña mayor al total con descuento deja $0, y la venta vale lo que se cobró', () => {
    expect(quoteWith(95000, 0)).toMatchObject({ discountAmount: 5000, discountedTotal: 95000, amountDue: 0 })
  })

  it('pagar todo el resto en efectivo da lo mismo dividido o no', () => {
    for (const percent of [5, 10, 15, 20]) {
      for (let itemTotal = 60000; itemTotal < 400000; itemTotal += 7919) {
        for (const [depositAmount, depositDigitalAmount] of [[0, 0], [12345, 0], [20000, 20000], [50000, 0], [50000, 17777]]) {
          const input = { rule: { minAmount: 60000, percent }, itemTotal, depositAmount, depositDigitalAmount, remainderIncludesCash: true }
          const full = quoteCashDiscount(input)
          expect(quoteCashDiscount({ ...input, cashAmount: full.amountDue }).amountDue).toBe(full.amountDue)
        }
      }
    }
  })
})
