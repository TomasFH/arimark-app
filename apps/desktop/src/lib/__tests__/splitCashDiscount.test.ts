import { describe, expect, it } from 'vitest'
import { quoteCashDiscount } from '@carniceria/shared'
import { splitCashBreakdown } from '../splitCashDiscount'

describe('splitCashBreakdown', () => {
  it('con cualquier % e importe, las filas suman los dos totales y el efectivo es el cargado', () => {
    const itemTotal = 287654
    for (const percent of [1, 7, 10, 15, 33, 50, 99]) {
      for (const deposit of [0, 12345]) {
        for (let cash = 1; cash < 280000; cash += 1237) {
          const quote = quoteCashDiscount({
            rule: { minAmount: 1, percent }, itemTotal, depositAmount: deposit, remainderIncludesCash: true, cashAmount: cash,
          })
          const digitalRows = [{ name: 'débito', amount: 0 }]
          const parts = splitCashBreakdown({ quote, itemTotal, deposit, digitalRows })
          const digital = parts.digital.reduce((sum, row) => sum + row.amount, 0)
          expect(parts.cashCovers + digital).toBe(itemTotal)
          expect(parts.cashPays + digital).toBe(parts.total)
          expect(parts.total - deposit).toBe(parts.due)
          if (digital > 0) expect(parts.cashPays).toBe(cash + deposit)
        }
      }
    }
  })
})
