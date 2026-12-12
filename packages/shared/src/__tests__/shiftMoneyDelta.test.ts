import { describe, it, expect } from 'vitest'
import {
  addShiftMoneyDelta,
  applyShiftMoneyDelta,
  emptyShiftMoneyDelta,
  isEmptyShiftMoneyDelta,
  parseShiftMoneyDelta,
  shiftMoneyDeltaBetween,
  type ShiftMoneyFigures,
} from '../shiftMoneyDelta'
import { summaryMoneyView, summaryShownAmounts, type SummaryShiftCard } from '../summaryMoney'

function figures(over: Partial<ShiftMoneyFigures> = {}): ShiftMoneyFigures {
  return {
    soldTotal: 0, cashTotal: 0, cardWalletTotal: 0, debtTotal: 0, expenseTotal: 0, contributionTotal: 0,
    walletCashTotal: 0, sobreAparteTotal: 0, providerAccountTotal: 0, providerExpenseTotal: 0, unknownTotal: 0,
    paymentSplit: { debit: 0, wallet: 0, credit: 0 },
    ...over,
  }
}

function card(over: Partial<SummaryShiftCard> = {}): SummaryShiftCard {
  return {
    id: 's1', cashierName: 'Ana', shiftType: 'morning', startedAt: '2026-12-01T12:00:00.000Z',
    closedAt: '2026-12-01T20:00:00.000Z', openingCash: 1000, cashLeft: 4000, withdrawn: 0,
    soldTotal: 5000, cashTotal: 3000, cardWalletTotal: 2000, debtTotal: 0, expenseTotal: 0,
    contributionTotal: 0, walletCashTotal: 0, moneySnapshottedAt: '2026-12-01T20:00:00.000Z', live: false,
    paymentSplit: { debit: 2000, wallet: 0, credit: 0 },
    ...over,
  }
}

describe('shiftMoneyDelta', () => {
  it('la diferencia es después menos antes, y lo que no se pudo calcular no mueve', () => {
    const delta = shiftMoneyDeltaBetween(
      figures({ soldTotal: 5000, providerExpenseTotal: null }),
      figures({ soldTotal: 15_000, unknownTotal: 10_000, providerExpenseTotal: 300, paymentSplit: { debit: 0, wallet: 0, credit: 0 } }),
    )
    expect(delta).toMatchObject({ soldTotal: 10_000, unknownTotal: 10_000, providerExpenseTotal: 0 })
  })

  it('lee texto o mapa; una clave que falta vale 0 y algo raro se descarta', () => {
    expect(parseShiftMoneyDelta('{"soldTotal":500}')).toMatchObject({ soldTotal: 500, cashTotal: 0 })
    expect(parseShiftMoneyDelta({ cashTotal: -200 })).toMatchObject({ cashTotal: -200 })
    expect(parseShiftMoneyDelta('no es json')).toBeNull()
    expect(parseShiftMoneyDelta({ soldTotal: 'mucho' })).toBeNull()
    expect(parseShiftMoneyDelta(null)).toBeNull()
    expect(parseShiftMoneyDelta([1, 2])).toBeNull()
  })

  it('suma diferencias y reconoce una vacía', () => {
    const total = addShiftMoneyDelta(emptyShiftMoneyDelta(), { ...emptyShiftMoneyDelta(), soldTotal: 100 })
    addShiftMoneyDelta(total, { ...emptyShiftMoneyDelta(), soldTotal: -100 })
    expect(isEmptyShiftMoneyDelta(total)).toBe(true)
  })

  it('aplicada a la ficha suma donde hay dato y deja sin dato lo que no tenía', () => {
    const delta = { ...emptyShiftMoneyDelta(), soldTotal: 1500, cardWalletTotal: 1500, debit: 1500, sobreAparteTotal: 100 }
    const out = applyShiftMoneyDelta(card({ sobreAparteTotal: null }), delta)
    expect(out).toMatchObject({ soldTotal: 6500, cardWalletTotal: 3500, paymentSplit: { debit: 3500 }, sobreAparteTotal: null })
  })

  it('el Resumen muestra «Sin saber el medio» aparte; ya está dentro de lo vendido', () => {
    const delta = { ...emptyShiftMoneyDelta(), soldTotal: 10_000, unknownTotal: 10_000 }
    const view = summaryMoneyView([applyShiftMoneyDelta(card(), delta)])
    const shown = summaryShownAmounts(view)
    expect(shown).toMatchObject({ vendio: 15_000, efectivo: 3000, tarjeta: 2000, sinMedio: 10_000 })
  })
})
