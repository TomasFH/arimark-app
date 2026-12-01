import { describe, expect, it } from 'vitest'
import { cancelSaleNotice } from '../cancelSaleNotice'
import { formatARS } from '../datetime'
import type { ShiftSaleRow } from '../../types/hw-api'

function sale(overrides: Partial<ShiftSaleRow>): ShiftSaleRow {
  return {
    id: 'sale-1',
    createdAt: '2026-11-29T13:20:00.000Z',
    total: 100000,
    status: 'confirmed',
    cashAmount: 0,
    digitalAmount: 0,
    paymentMethods: [],
    payments: [],
    isDebt: false,
    customerName: null,
    manualEntry: false,
    discountAmount: 0,
    items: [],
    ...overrides,
  }
}

describe('cancelSaleNotice', () => {
  it('un fiado con seña dice que el efectivo sale y vuelve solo lo pendiente', () => {
    const text = cancelSaleNotice(sale({
      total: 150000,
      isDebt: true,
      customerName: 'Tomas Deudor',
      cashAmount: 50000,
      paymentMethods: ['cash'],
      payments: [{ method: 'cash', amount: 50000 }],
    }))
    expect(text).toContain(`Los ${formatARS(50000)} de efectivo dejan de contar en la caja`)
    expect(text).toContain(`Tomas Deudor deja de deber los ${formatARS(100000)} de este fiado`)
  })

  it('un fiado dice a quién vuelve la deuda', () => {
    const text = cancelSaleNotice(sale({
      isDebt: true,
      customerName: 'María López',
    }))
    expect(text).toContain(`María López deja de deber los ${formatARS(100000)} de este fiado`)
  })

  it('si la deuda ya se canceló en Fiados, avisa que la cuenta no cambia', () => {
    const text = cancelSaleNotice(sale({
      isDebt: true,
      customerName: 'María López',
      debtCancelledInFiados: true,
    }))
    expect(text).toContain('ya se canceló en Fiados')
    expect(text).toContain('la cuenta de María López no cambia')
    expect(text).not.toContain('deja de deber')
  })

  it('un fiado sin nombre igual dice que vuelve la deuda', () => {
    expect(cancelSaleNotice(sale({ isDebt: true }))).toContain('El cliente deja de deber')
  })

  it('el efectivo deja de contar en la caja', () => {
    const text = cancelSaleNotice(sale({
      total: 5000,
      cashAmount: 5000,
      paymentMethods: ['cash'],
      payments: [{ method: 'cash', amount: 5000 }],
    }))
    expect(text).toContain(`Los ${formatARS(5000)} de efectivo dejan de contar en la caja.`)
    expect(text).not.toContain('deuda')
  })

  it('el débito no estaba en la caja', () => {
    const text = cancelSaleNotice(sale({
      total: 8000,
      digitalAmount: 8000,
      paymentMethods: ['debit'],
      payments: [{ method: 'debit', amount: 8000 }],
    }))
    expect(text).toContain(`Los ${formatARS(8000)} de débito no estaban en la caja.`)
  })

  it('una venta mixta separa el efectivo de lo digital', () => {
    const text = cancelSaleNotice(sale({
      total: 9000,
      cashAmount: 3000,
      digitalAmount: 6000,
      paymentMethods: ['cash', 'debit', 'wallet'],
      payments: [
        { method: 'cash', amount: 3000 },
        { method: 'debit', amount: 4000 },
        { method: 'wallet', amount: 2000 },
      ],
    }))
    expect(text).toContain(`Los ${formatARS(3000)} de efectivo dejan de contar en la caja.`)
    expect(text).toContain(`Los ${formatARS(6000)} de débito y billetera no estaban en la caja.`)
  })
})
