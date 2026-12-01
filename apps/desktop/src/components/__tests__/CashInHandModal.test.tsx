import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import CashInHandModal from '../CashInHandModal'

describe('CashInHandModal', () => {
  it('muestra la cuenta de la caja y esconde lo que está en cero', () => {
    render(
      <CashInHandModal
        summary={{
          openingCash: 50_000,
          totalCashSales: 300_000,
          totalCashDebtPayments: 20_000,
          totalCashDeposits: 0,
          totalCashInjects: 0,
          totalExpenses: 70_000,
          cashInHand: 300_000,
        }}
        onClose={() => {}}
      />,
    )
    expect(screen.getByText('Cambio inicial')).toBeInTheDocument()
    expect(screen.getByText('Ventas en efectivo')).toBeInTheDocument()
    expect(screen.getByText('Cobros de fiado en efectivo')).toBeInTheDocument()
    expect(screen.queryByText('Señas en efectivo')).not.toBeInTheDocument()
    expect(screen.queryByText('Ingresos de efectivo')).not.toBeInTheDocument()
    expect(screen.getByText(/−\s\$\s?70\.000/)).toBeInTheDocument()
    expect(screen.getByText('Tiene que haber en la caja')).toBeInTheDocument()
  })
})
