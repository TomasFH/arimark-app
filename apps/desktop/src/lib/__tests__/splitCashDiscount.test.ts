import { describe, expect, it } from 'vitest'
import { quoteCashDiscount } from '@carniceria/shared'
import { splitCashBreakdown } from '../splitCashDiscount'

describe('splitCashBreakdown', () => {
  it('con cualquier % e importe, las filas suman los dos totales y el efectivo es el cargado', () => {
    const itemTotal = 287654
    for (const percent of [1, 7, 10, 15, 33, 50, 99]) {
      for (const [deposit, depositDigital] of [[0, 0], [12345, 0], [12345, 12345], [12345, 2345]] as const) {
        for (let cash = 1; cash < 280000; cash += 2473) {
          const quote = quoteCashDiscount({
            rule: { minAmount: 1, percent }, itemTotal, depositAmount: deposit, depositDigitalAmount: depositDigital, remainderIncludesCash: true, cashAmount: cash,
          })
          const digitalRows = [{ name: 'débito', amount: 0 }]
          const parts = splitCashBreakdown({ quote, itemTotal, deposit, depositDigital, digitalRows })
          const digital = parts.digital.reduce((sum, row) => sum + row.amount, 0)
          expect(parts.cashCovers + digital + depositDigital).toBe(itemTotal)
          expect(parts.cashPays + digital + depositDigital).toBe(parts.total)
          expect(parts.total - deposit).toBe(parts.due)
          if (digital > 0) expect(parts.cashPays).toBe(cash + deposit - depositDigital)
        }
      }
    }
  })
})
