import { describe, it, expect } from 'vitest'
import {
  formatAdminAdjustNote,
  isAdminAdjustNote,
  providerAccountSaleLabel,
  PROVIDER_ACCOUNT_SALE_NOTE,
  PROVIDER_ACCOUNT_VOID_NOTE,
  stampAdminAdjustAuthor,
} from '../providerLedgerNotes'

describe('providerLedgerNotes', () => {
  it('deja claro que el admin fijó el saldo', () => {
    expect(formatAdminAdjustNote(10000)).toContain('Ajuste de admin')
    expect(formatAdminAdjustNote(10000)).toContain('deuda')
    expect(formatAdminAdjustNote(-20000)).toContain('a favor')
    expect(formatAdminAdjustNote(0)).toContain('$ 0')
    expect(isAdminAdjustNote(formatAdminAdjustNote(10000))).toBe(true)
    expect(isAdminAdjustNote('Pago')).toBe(false)
  })

  it('incluye el nombre del admin cuando se provee', () => {
    expect(formatAdminAdjustNote(10000, 'Admin Prueba')).toBe(
      'Ajuste de admin (Admin Prueba): dejó la deuda en $ 10.000',
    )
  })

  it('estampa el autor si la nota todavía no lo tiene', () => {
    expect(
      stampAdminAdjustAuthor('Ajuste de admin: dejó la deuda en $ 10.000', 'Admin Prueba'),
    ).toBe('Ajuste de admin (Admin Prueba): dejó la deuda en $ 10.000')
    expect(
      stampAdminAdjustAuthor('Ajuste de admin (Admin Prueba): dejó la deuda en $ 10.000', 'Otro'),
    ).toBe('Ajuste de admin (Admin Prueba): dejó la deuda en $ 10.000')
    expect(stampAdminAdjustAuthor('Pago de deuda', 'Admin')).toBe('Pago de deuda')
  })
  it('reconoce la venta a cuenta de proveedor y su anulación', () => {
    expect(providerAccountSaleLabel(PROVIDER_ACCOUNT_SALE_NOTE)).toBe('Venta a cuenta')
    expect(providerAccountSaleLabel(PROVIDER_ACCOUNT_VOID_NOTE)).toBe('Venta a cuenta anulada')
    expect(providerAccountSaleLabel('Pago de deuda')).toBeNull()
    expect(providerAccountSaleLabel(null)).toBeNull()
  })
})
