import { describe, expect, it } from 'vitest'
import { formatARS } from '../datetime'
import { saleConfirmedMessage } from '../saleToast'

describe('saleConfirmedMessage', () => {
  it('muestra el total cuando se pagó de una sola forma', () => {
    expect(saleConfirmedMessage([{ paymentMethod: 'debit', amount: 12500 }]))
      .toBe(`Venta confirmada (${formatARS(12500)})`)
  })

  it('separa efectivo y digital', () => {
    expect(saleConfirmedMessage([
      { paymentMethod: 'cash', amount: 5000 },
      { paymentMethod: 'debit', amount: 4000 },
      { paymentMethod: 'wallet', amount: 3500 },
    ])).toBe(`Venta (${formatARS(5000)} ef. + ${formatARS(7500)} dig.)`)
  })

  it('sin pagos (la seña cubrió todo) no muestra importe', () => {
    expect(saleConfirmedMessage([])).toBe('Venta confirmada')
  })
})
