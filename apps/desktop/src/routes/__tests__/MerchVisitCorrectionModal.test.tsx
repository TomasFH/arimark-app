import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resolveMerchVisitLine } from '@carniceria/shared'
import MerchVisitCorrectionModal from '../MerchVisitCorrectionModal'
import type { MerchandiseIntakeRow } from '../../types/hw-api'

function vacioLine() {
  const resolved = resolveMerchVisitLine({
    productId: null, name: 'Vacío', catalogUnit: 'kg', purchasePackLabel: null, purchasePackContents: null,
    kg: 100, packCount: null, count: null, weightsKg: [], unitCost: 10_000,
  }, { id: 'l1', sortOrder: 0 })
  if (!resolved.ok) throw new Error(resolved.error)
  return resolved.line
}

function visit(overrides: Partial<MerchandiseIntakeRow> = {}): MerchandiseIntakeRow {
  return {
    id: 'visita-1',
    lines: [vacioLine()],
    notes: null,
    paymentKind: 'paid_now',
    paidAmount: 800_000,
    debtAmount: 200_000,
    overpaidAmount: 0,
    oldDebtPaid: 50_000,
    oldDebtSplit: false,
    providerName: 'Oso',
    expenseId: 'gasto-1',
    createdById: 'user-001',
    createdByName: 'Ana',
    createdAt: '2026-11-29T15:00:00.000Z',
    updatedByName: null,
    updatedAt: null,
    canEdit: true,
    providerId: 'oso',
    paymentChannel: 'cash',
    canCorrect: true,
    revision: null,
    ...overrides,
  }
}

describe('MerchVisitCorrectionModal', () => {
  let correctMerchVisit: ReturnType<typeof vi.fn>

  function install(row: MerchandiseIntakeRow) {
    correctMerchVisit = vi.fn().mockResolvedValue({
      ok: true,
      data: { intakeId: row.id, paidAmount: 0, debtAmount: 0, overpaidAmount: 0, oldDebtDelta: 0, cashDelta: -800_000, debtDelta: -200_000 },
    })
    window.hw = {
      listShiftMerch: vi.fn().mockResolvedValue({ ok: true, data: [row] }),
      getUserOpenShift: vi.fn().mockResolvedValue({ ok: true, data: { storeId: 'store-001' } }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-001', name: 'San Martín' }] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Carnicería' } }),
      getAllProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getProviderPurchasePrices: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      // Antes se le debían $250.000 en este local; después de anular, $50.000.
      getProviderDebt: vi.fn()
        .mockResolvedValueOnce({ ok: true, data: { provider: 'Oso', providerId: 'oso', balance: 250_000, lastEventAt: '' } })
        .mockResolvedValue({ ok: true, data: { provider: 'Oso', providerId: 'oso', balance: 50_000, lastEventAt: '' } }),
      correctMerchVisit,
    } as unknown as typeof window.hw
  }

  beforeEach(() => install(visit()))

  it('anular: sin motivo lleva al campo en rojo, y muestra que vuelve lo pagado', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="void" onClose={() => {}} onDone={onDone} />)
    expect(await screen.findByText(/Vuelven \$\s?800\.000 a la caja/)).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: 'Anular visita' })
    await user.click(confirm)
    const reason = screen.getByLabelText(/Motivo/)
    expect(reason).toHaveFocus()
    expect(reason).toHaveAttribute('aria-invalid', 'true')
    expect(correctMerchVisit).not.toHaveBeenCalled()

    await user.type(reason, 'Se cargó dos veces')
    await user.click(confirm)
    await waitFor(() => expect(correctMerchVisit).toHaveBeenCalledWith({
      intakeId: 'visita-1', reason: 'Se cargó dos veces', void: true, lines: [], paidAmount: 0,
    }))
    // Al guardar sale el comprobante con cómo quedó todo; recién al cerrarlo vuelve.
    expect(await screen.findByText('Comprobante de la anulación')).toBeInTheDocument()
    expect(screen.getByText(/Vuelven \$\s?800\.000 a la caja/)).toBeInTheDocument()
    expect(screen.getByText('Saldo en San Martín')).toBeInTheDocument()
    expect(screen.getByText(/Antes: Le debemos \$\s?250\.000/)).toBeInTheDocument()
    expect(screen.getByText(/Le debemos \$\s?50\.000/)).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cerrar comprobante' }))
    expect(onDone).toHaveBeenCalled()
  })

  it('corregir una visita vieja en bolsas: abre igual, y agregar los kilos no cambia el total', async () => {
    const old = resolveMerchVisitLine({
      productId: 'patitas', name: 'Patitas', catalogUnit: 'unit', purchasePackLabel: 'Bolsa', purchasePackContents: null,
      kg: null, packCount: 4, count: null, weightsKg: [], unitCost: 250_000, costUnit: 'pack',
    }, { id: 'l1', sortOrder: 0 })
    if (!old.ok) throw new Error(old.error)
    install(visit({ lines: [old.line] }))
    vi.mocked(window.hw.getAllProducts).mockResolvedValue({
      ok: true, data: [{ id: 'patitas', name: 'Patitas', unit: 'kg', pluNumber: 40, category: 'chicken', active: true, available: true }],
    } as never)
    const user = userEvent.setup()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    await user.type(await screen.findByLabelText('Kilos de cada bolsa'), '2,5')
    expect(screen.getByText('4 bolsas × 2,5 kg = 10 kg')).toBeInTheDocument()
    expect(screen.getByText(/\$\s?1\.000\.000 → \$\s?1\.000\.000/)).toBeInTheDocument()
    expect(screen.getByText('La caja no cambia')).toBeInTheDocument()
  })

  it('corregir: cambiar lo pagado muestra la diferencia de caja y manda los renglones', async () => {
    const user = userEvent.setup()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    const paid = await screen.findByLabelText('Entregado por esta mercadería')
    expect(screen.getByText('La caja no cambia')).toBeInTheDocument()

    await user.clear(paid)
    await user.type(paid, '900000')
    expect(screen.getByText(/Salen \$\s?100\.000 más de la caja/)).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Motivo/), 'Pagó de más')
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }))
    await waitFor(() => expect(correctMerchVisit).toHaveBeenCalled())
    const payload = correctMerchVisit.mock.calls[0]![0] as { paidAmount: number; void: boolean; lines: Array<{ name: string; kg: number }> }
    expect(payload).toMatchObject({ paidAmount: 900_000, void: false })
    expect(payload.lines).toHaveLength(1)
    expect(payload.lines[0]).toMatchObject({ name: 'Vacío', kg: 100 })
  })

  it('si lo entregado supera el total, muestra lo que queda a favor', async () => {
    const user = userEvent.setup()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    const paid = await screen.findByLabelText('Entregado por esta mercadería')
    await user.clear(paid)
    await user.type(paid, '1100000')
    expect(screen.getByText('Queda a favor')).toBeInTheDocument()
    expect(screen.queryByText(/no puede ser más/)).not.toBeInTheDocument()
  })

  it('corrige el pago de deuda anterior y las observaciones', async () => {
    const user = userEvent.setup()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    const oldDebt = await screen.findByLabelText('Pago de deuda anterior')
    expect(oldDebt).toHaveValue('50.000')
    await user.clear(oldDebt)
    await user.type(oldDebt, '20000')
    expect(screen.getByText(/Vuelven \$\s?30\.000 a la caja/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Observaciones'), 'Pagó en dos veces')
    await user.type(screen.getByLabelText(/Motivo/), 'Se anotó de más')
    await user.click(screen.getByRole('button', { name: 'Guardar corrección' }))
    await waitFor(() => expect(correctMerchVisit).toHaveBeenCalled())
    expect(correctMerchVisit.mock.calls[0]![0]).toMatchObject({ paysOldDebt: 20_000, notes: 'Pagó en dos veces' })
  })

  it('un pago de deuda anterior repartido entre locales no se puede cambiar desde acá', async () => {
    install(visit({ oldDebtSplit: true }))
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByLabelText('Pago de deuda anterior')).toBeDisabled()
    expect(screen.getByText(/repartió entre los dos locales/)).toBeInTheDocument()
  })

  it('una visita de un turno que ya no está abierto no se puede corregir', async () => {
    install(visit({ canCorrect: false }))
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="correct" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/ya no se puede corregir/)).toBeInTheDocument()
  })

  it('muestra el error del proceso principal', async () => {
    correctMerchVisit.mockResolvedValue({ ok: false, error: 'Esta visita ya está anulada.' })
    const user = userEvent.setup()
    render(<MerchVisitCorrectionModal intakeId="visita-1" mode="void" onClose={() => {}} onDone={() => {}} />)
    await user.type(await screen.findByLabelText(/Motivo/), 'Duplicada')
    await user.click(screen.getByRole('button', { name: 'Anular visita' }))
    expect(await screen.findByText('Esta visita ya está anulada.')).toBeInTheDocument()
  })
})
