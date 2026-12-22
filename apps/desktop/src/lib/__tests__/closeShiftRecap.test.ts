import { describe, it, expect } from 'vitest'
import { buildCloseShiftRecap, formatRecapMoney, type CloseRecapInput, type CloseRecapLine } from '../closeShiftRecap'

function base(over: Partial<CloseRecapInput> = {}): CloseRecapInput {
  return {
    shiftType: 'morning',
    salesCount: 3,
    totalRevenue: 10000,
    totalCashSales: 8000,
    totalDebitSales: 0,
    totalWalletSales: 0,
    totalCreditSales: 0,
    totalExpenses: 0,
    totalCashInjects: 0,
    totalCashDebtPayments: 0,
    debtsCount: 0,
    totalDebts: 0,
    depositsCount: 0,
    totalCashDeposits: 0,
    totalDebitDeposits: 0,
    totalWalletDeposits: 0,
    totalCreditDeposits: 0,
    totalDigitalDeposits: 0,
    cashInHand: 15000,
    deliveredAmount: 0,
    deliveredTo: '',
    countedRegister: 0,
    diff: 0,
    notes: '',
    ...over,
  }
}

/** Todas las líneas, sin importar en qué tarjeta caen. */
function allLines(over: Partial<CloseRecapInput> = {}): CloseRecapLine[] {
  const recap = buildCloseShiftRecap(base(over))
  return [...recap.groups.flatMap(g => g.lines), ...recap.account, recap.left]
}

function valueOf(lines: CloseRecapLine[], label: string): string | undefined {
  return lines.find(l => l.label === label)?.value
}

describe('buildCloseShiftRecap', () => {
  it('un turno simple muestra solo Ventas, el esperado y lo que queda', () => {
    const recap = buildCloseShiftRecap(base())
    expect(recap.shiftLabel).toBe('Turno mañana')
    expect(recap.groups.map(g => g.title)).toEqual(['Ventas (3)'])
    expect(recap.groups[0]?.lines.map(l => l.label)).toEqual(['Efectivo', 'Total vendido'])
    expect(recap.account).toEqual([{ label: 'Efectivo esperado', value: formatRecapMoney(15_000) }])
    expect(recap.left.value).toBe(formatRecapMoney(0))
    expect(recap.notes).toBe('')
  })

  it('suma las entregas parciales y el efectivo por digital al total entregado', () => {
    const recap = buildCloseShiftRecap(base({ partialDeliveredTotal: 3_000, deliveredAmount: 2_000, sobreAparteTotal: 500 }))
    const delivery = recap.groups.find(g => g.title === 'Entrega')?.lines ?? []
    expect(valueOf(delivery, 'Entregado al cerrar')).toBe(formatRecapMoney(2_000))
    expect(valueOf(delivery, 'Entregas parciales')).toBe(formatRecapMoney(3_000))
    expect(valueOf(delivery, 'Efectivo por digital')).toBe(formatRecapMoney(500))
    expect(valueOf(delivery, 'Total entregado')).toBe(formatRecapMoney(5_500))
  })

  it('la entrega al cerrar arma la cuenta y, sola, no repite la tarjeta de la entrega', () => {
    const recap = buildCloseShiftRecap(base({
      deliveredAmount: 5_000, deliveredTo: 'Marcos', countedRegister: 9_000, diff: -1_000,
    }))
    expect(recap.account).toEqual([
      { label: 'Efectivo esperado', value: formatRecapMoney(15_000) },
      { label: 'Entregado al cerrar a Marcos', value: `− ${formatRecapMoney(5_000)}`, freeText: true },
      { label: 'Debería quedar', value: formatRecapMoney(10_000), total: true },
    ])
    expect(recap.groups.some(g => g.title === 'Entrega')).toBe(false)
  })

  it('muestra lo vendido a cuenta de proveedor, solo si hubo', () => {
    expect(valueOf(allLines(), 'A cuenta de proveedor')).toBeUndefined()
    const lines = allLines({ totalProviderAccountSales: 200_000 })
    expect(valueOf(lines, 'A cuenta de proveedor')).toBe(formatRecapMoney(200_000))
    expect(valueOf(lines, 'Efectivo esperado')).toBe(formatRecapMoney(15_000))
  })

  it.each([
    { diff: 0, cashMargin: undefined, expected: { kind: 'ok', title: 'Dio bien' } },
    { diff: -300, cashMargin: 500, expected: { kind: 'ok', title: 'Dio bien', detail: 'Faltaron $300' } },
    { diff: 500, cashMargin: 500, expected: { kind: 'ok', title: 'Dio bien', detail: 'Sobraron $500' } },
    { diff: 501, cashMargin: 500, expected: { kind: 'over', title: 'Sobró', detail: '$501' } },
    { diff: -501, cashMargin: 500, expected: { kind: 'short', title: 'Faltó', detail: '$501' } },
    { diff: -1, cashMargin: undefined, expected: { kind: 'short', title: 'Faltó', detail: '$1' } },
  ])('diferencia $diff con margen $cashMargin → $expected.title', ({ diff, cashMargin, expected }) => {
    expect(buildCloseShiftRecap(base({ diff, cashMargin })).result).toEqual(expected)
  })

  it('no pierde ningún dato de un turno completo', () => {
    const over: Partial<CloseRecapInput> = {
      shiftType: 'evening',
      cashSaleCount: 1,
      digitalSaleCount: 2,
      totalDebitSales: 2_000,
      totalWalletSales: 1_000,
      totalCreditSales: 500,
      totalExpenses: 2_100,
      totalCashInjects: 1_500,
      totalCashDebtPayments: 300,
      debtsCount: 2,
      totalDebts: 4_000,
      depositsCount: 3,
      totalCashDeposits: 1_100,
      totalDebitDeposits: 200,
      totalWalletDeposits: 100,
      totalCreditDeposits: 50,
      totalDigitalDeposits: 350,
      countedRegister: 16_000,
      diff: 1_000,
      notes: 'Todo ok',
    }
    const recap = buildCloseShiftRecap(base(over))
    expect(recap.shiftLabel).toBe('Turno tarde')
    expect(recap.notes).toBe('Todo ok')
    expect(recap.groups.map(g => g.title)).toEqual(['Ventas (3)', 'Otros movimientos', 'Fiados y señas'])
    const lines = allLines(over)
    expect(Object.fromEntries(lines.map(l => [l.label, l.value]))).toEqual({
      'Efectivo (1 venta)': '$8.000',
      'Digital (2 ventas)': '$3.500',
      'Débito': '$2.000',
      'Billetera virtual': '$1.000',
      'Crédito': '$500',
      'Total vendido': '$10.000',
      'Gastos': '$2.100',
      'Ingresos': '$1.500',
      'Cobranzas de fiado (efectivo)': '$300',
      'Fiados (2)': '$4.000',
      'Señas (3)': '$1.450',
      'Señas en efectivo': '$1.100',
      'Señas débito': '$200',
      'Señas billetera virtual': '$100',
      'Señas crédito': '$50',
      'Efectivo esperado': '$15.000',
      'Queda en la caja': '$16.000',
    })
    expect(lines.find(l => l.label === 'Débito')?.indent).toBe(true)
  })
})
