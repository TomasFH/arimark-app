import { describe, expect, it } from 'vitest'
import { joinSplitPayments, normalizeProviderAccount } from '../providerAccount'
import type { ProviderDebtEventRow } from '../../types/hw-api'

const CAMARONES = 'a497ca07-3777-4855-be66-b6e47950886b'

const adjust: ProviderDebtEventRow = {
  id: 'f2da4f63-78dc-4ac2-96d7-9b5630fda6c3',
  type: 'payment',
  amount: 255978,
  storeId: CAMARONES,
  storeName: 'Camarones',
  createdAt: '2026-11-25T19:19:45.844Z',
  createdByName: 'Admin Prueba',
  expenseId: null,
  notes: 'Ajuste de admin (Admin Prueba): dejó el saldo en $ 0',
}

describe('normalizeProviderAccount', () => {
  it('una lista pelada de movimientos no deja openings sin recorrer', () => {
    const account = normalizeProviderAccount([adjust])
    expect([...account.openings]).toEqual([])
    expect(account.events.map(event => event.id)).toEqual([adjust.id])
  })

  it('el corte de Camarones se puede recorrer', () => {
    const account = normalizeProviderAccount({
      openings: [{
        storeId: CAMARONES,
        storeName: 'Camarones',
        balance: 255978,
        hasCheckpoint: true,
      }],
      events: [adjust],
      confirmed: true,
    })
    const balances = []
    for (const opening of account.openings) balances.push(opening.balance)
    expect(balances).toEqual([255978])
    expect(account.openings[0]?.hasCheckpoint).toBe(true)
  })

  it('una cuenta sin confirmar trae el último saldo de cada local', () => {
    const account = normalizeProviderAccount({
      openings: [],
      events: [adjust],
      confirmed: false,
      unconfirmedBalances: [{ storeId: CAMARONES, balance: 0 }],
    })
    expect(account.confirmed).toBe(false)
    expect(account.unconfirmedBalances).toEqual([{ storeId: CAMARONES, balance: 0 }])
    expect(normalizeProviderAccount([adjust]).confirmed).toBe(true)
  })
})

describe('joinSplitPayments', () => {
  const at = '2026-12-17T14:00:00.000Z'
  const base = { storeId: CAMARONES, storeName: 'Camarones', createdAt: at, createdByName: 'Cajera', expenseId: 'gasto-guido' }
  const cargo = { ...base, id: 'visit:v', type: 'debt' as const, amount: 1_187_300, role: 'cargo' as const, intakeId: 'v', intakeCreatedAt: at, runningBalance: 3_627_992 }
  const visitPaid = { ...base, id: 'visit-paid:v', type: 'payment' as const, amount: 1_187_300, role: 'abono' as const, runningBalance: 2_440_692 }
  const oldDebt = { ...base, id: 'pago', type: 'payment' as const, amount: 112_700, role: 'abono' as const, runningBalance: 2_327_992 }

  it('el pago de Guido partido en dos abonos se ve como uno solo de $1.300.000', () => {
    const lines = joinSplitPayments([cargo, visitPaid, oldDebt])
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ type: 'payment', amount: 1_300_000, runningBalance: 2_327_992 })
  })

  it('no junta pagos de otro gasto, otro local, otro momento ni un ajuste', () => {
    expect(joinSplitPayments([visitPaid, { ...oldDebt, expenseId: 'otro' }])).toHaveLength(2)
    expect(joinSplitPayments([visitPaid, { ...oldDebt, storeId: 'otro-local' }])).toHaveLength(2)
    expect(joinSplitPayments([visitPaid, { ...oldDebt, createdAt: '2026-12-18T14:00:00.000Z' }])).toHaveLength(2)
    expect(joinSplitPayments([visitPaid, { ...oldDebt, notes: 'Corrección del pago de deuda anterior: x' }])).toHaveLength(2)
    expect(joinSplitPayments([{ ...visitPaid, expenseId: null }, { ...oldDebt, expenseId: null }])).toHaveLength(2)
  })
})
