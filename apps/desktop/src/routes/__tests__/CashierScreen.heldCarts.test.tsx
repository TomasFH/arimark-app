import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashierScreen from '../CashierScreen'
import type { ProductRow, SessionInfo, ShiftInfo } from '../../types/hw-api'

const session: SessionInfo = {
  role: 'cashier',
  userId: 'u1',
  storeId: 's1',
  expiresAt: '2099-01-01T00:00:00.000Z',
  displayName: 'Ana',
}

const shift: ShiftInfo = {
  id: 'sh1',
  storeId: 's1',
  userId: 'u1',
  shiftType: 'morning',
  startedAt: '2026-10-16T12:00:00.000Z',
  openingCash: 0,
}

const vacio: ProductRow = {
  id: 'p-5',
  pluNumber: 5,
  name: 'Vacío',
  category: 'beef_cut',
  unit: 'kg',
  price: 21000,
}

const asado: ProductRow = { ...vacio, id: 'p-6', pluNumber: 6, name: 'Asado', price: 15000 }

function kretzBarcode(plu: number, pesos: number): string {
  const body = `20${String(plu).padStart(3, '0')}${String(pesos).padStart(7, '0')}`
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const digit = Number(body[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return body + String((10 - (sum % 10)) % 10)
}

function scanBarcode(digits: string) {
  for (const key of digits) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }
}

function installHw(products: ProductRow[]) {
  const getProducts = vi.fn().mockResolvedValue({ ok: true, data: products })
  const known: Record<string, unknown> = {
    getProducts,
    getMerchVisitDraft: vi.fn().mockResolvedValue({ ok: true, data: null }),
    getUiSettings: vi.fn().mockResolvedValue({
      ok: true,
      data: { colorScheme: 'light', zoomFactor: 1 },
    }),
    getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getShiftSummary: vi.fn().mockResolvedValue({ ok: true, data: { cashInHand: 0 } }),
    onUiSettingsChanged: vi.fn(() => () => {}),
    onCatalogSyncUpdated: vi.fn(() => () => {}),
  }
  window.hw = new Proxy({} as Record<PropertyKey, unknown>, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined
      if (prop in known) return known[prop]
      if (prop.startsWith('on')) return () => () => {}
      return vi.fn().mockResolvedValue({ ok: false, error: 'mock' })
    },
  }) as unknown as typeof window.hw
  return { getProducts }
}

async function openCashier() {
  installHw([vacio, asado])
  render(
    <CashierScreen session={session} shift={shift} onLogout={() => {}} onCloseShift={() => {}} />,
  )
  expect(await screen.findByText('Sin productos')).toBeInTheDocument()
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('CashierScreen — carritos en espera', () => {
  beforeEach(() => localStorage.clear())

  const hold = () => screen.getByRole('button', { name: 'Poner en espera' })

  async function add(plu: number, pesos: number) {
    scanBarcode(kretzBarcode(plu, pesos))
    await screen.findByText(/en la venta/)
  }

  it('aparta la venta, deja la caja vacía y la devuelve entera', async () => {
    const user = userEvent.setup()
    await openCashier()
    await add(5, 21000)

    await user.click(hold())
    expect(screen.getByText('Sin productos')).toBeInTheDocument()
    expect(screen.getByText(/En espera: .*21\.000 · 1 producto · recién/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retomar' }))
    expect(screen.getByText('1 producto en la venta')).toBeInTheDocument()
    expect(screen.queryByText(/En espera:/)).not.toBeInTheDocument()
  })

  it('dos lugares como máximo; al retomar con la caja cargada se intercambian', async () => {
    const user = userEvent.setup()
    await openCashier()
    await add(5, 21000)
    await user.click(hold())
    await add(6, 15000)
    await user.click(hold())
    await add(5, 42000)

    await user.click(hold())
    expect(screen.getByText(/Ya hay dos carritos en espera/)).toBeInTheDocument()
    expect(screen.getByText('1 producto en la venta')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Retomar' })[0])
    expect(screen.getAllByText(/En espera:/).map(e => e.textContent)).toEqual([
      expect.stringContaining('42.000'),
      expect.stringContaining('15.000'),
    ])
    expect(screen.getByText(/1 kg @/)).toBeInTheDocument()
  })

  it('sigue ahí al reabrir la caja', async () => {
    const user = userEvent.setup()
    await openCashier()
    await add(5, 21000)
    await user.click(hold())
    cleanup()

    await openCashier()
    expect(screen.getByText(/En espera:/)).toBeInTheDocument()
  })

  it('descartar pide confirmación', async () => {
    const user = userEvent.setup()
    await openCashier()
    await add(5, 21000)
    await user.click(hold())

    await user.click(screen.getByRole('button', { name: 'Descartar carrito en espera' }))
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.getByText(/En espera:/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Descartar carrito en espera' }))
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.queryByText(/En espera:/)).not.toBeInTheDocument()
  })
})
