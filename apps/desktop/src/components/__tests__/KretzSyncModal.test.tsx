import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import KretzSyncModal from '../KretzSyncModal'
import type { SystelSyncResult } from '../../types/hw-api'

const SYSTEL_RESULT: SystelSyncResult = {
  total: 4,
  succeeded: 2,
  differs: [{ pluNumber: 11, name: 'Matambre de cerdo común', fields: ['name', 'price1', 'price2'] }],
  failed: [{ pluNumber: 12, name: 'Vacío', error: 'La balanza contestó E5' }],
  skipped: [{ pluNumber: 13, name: 'Carísimo', reason: 'price_too_high' }],
  notSent: 0,
  stoppedEarly: null,
}

describe('KretzSyncModal', () => {
  let scaleDetect: ReturnType<typeof vi.fn>
  let kretzSyncCatalog: ReturnType<typeof vi.fn>
  let systelSyncCatalog: ReturnType<typeof vi.fn>

  beforeEach(() => {
    scaleDetect = vi.fn()
    kretzSyncCatalog = vi.fn().mockResolvedValue({ ok: true, data: { total: 5, succeeded: 5, failed: [], skipped: [] } })
    systelSyncCatalog = vi.fn().mockResolvedValue({ ok: true, data: SYSTEL_RESULT })
    window.hw = {
      scaleDetect,
      kretzSyncCatalog,
      systelSyncCatalog,
      onKretzSyncProgress: vi.fn(() => () => {}),
    } as unknown as typeof window.hw
  })

  it('con una Kretz carga como siempre', async () => {
    scaleDetect.mockResolvedValue({ ok: true, data: { brand: 'kretz' } })
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))
    expect(await screen.findByText('Carga finalizada')).toBeInTheDocument()
    expect(kretzSyncCatalog).toHaveBeenCalledWith('s1')
    expect(systelSyncCatalog).not.toHaveBeenCalled()
    expect(screen.getByText('Balanza Kretz')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('con una Systel muestra los nombres repetidos y carga si se confirma', async () => {
    scaleDetect.mockResolvedValue({
      ok: true,
      data: {
        brand: 'systel',
        port: 'COM9',
        toSend: 4,
        collisions: [{
          systelName: 'MATAMBRE DE CERDO',
          products: [{ pluNumber: 10, name: 'Matambre de cerdo especial' }, { pluNumber: 11, name: 'Matambre de cerdo común' }],
        }],
      },
    })
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))

    expect(await screen.findByText('Nombres que se repiten en la Systel')).toBeInTheDocument()
    expect(screen.getByText('MATAMBRE DE CERDO')).toBeInTheDocument()
    expect(screen.getByText('PLU 10 · Matambre de cerdo especial')).toBeInTheDocument()
    expect(screen.getByText(/los jefes pueden cambiar los nombres/)).toBeInTheDocument()
    expect(systelSyncCatalog).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Cargar igual' }))
    expect(await screen.findByText('Carga finalizada')).toBeInTheDocument()
    expect(systelSyncCatalog).toHaveBeenCalledWith('s1')
    expect(screen.getByText('Balanza Systel en COM9')).toBeInTheDocument()
    expect(screen.getByText('La balanza los guardó distinto')).toBeInTheDocument()
    expect(screen.getByText('PLU 11 (Matambre de cerdo común): quedó distinto: nombre, precio')).toBeInTheDocument()
    expect(screen.getByText(/PLU 12 \(Vacío\): La balanza contestó E5/)).toBeInTheDocument()
    expect(screen.getByText(/precio supera \$999\.999/)).toBeInTheDocument()
  })

  it('si se cancela en los nombres repetidos, no carga', async () => {
    scaleDetect.mockResolvedValue({
      ok: true,
      data: { brand: 'systel', port: 'COM9', toSend: 2, collisions: [{ systelName: 'A', products: [{ pluNumber: 1, name: 'A1' }, { pluNumber: 2, name: 'A2' }] }] },
    })
    const onClose = vi.fn()
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()
    expect(systelSyncCatalog).not.toHaveBeenCalled()
  })

  it('una Systel sin nombres repetidos carga directo', async () => {
    scaleDetect.mockResolvedValue({ ok: true, data: { brand: 'systel', port: 'COM9', toSend: 4, collisions: [] } })
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))
    expect(await screen.findByText('Carga finalizada')).toBeInTheDocument()
    expect(systelSyncCatalog).toHaveBeenCalledTimes(1)
  })

  it('si la Systel se cortó, lo dice arriba de todo', async () => {
    scaleDetect.mockResolvedValue({ ok: true, data: { brand: 'systel', port: 'COM9', toSend: 4, collisions: [] } })
    systelSyncCatalog.mockResolvedValue({
      ok: true,
      data: { ...SYSTEL_RESULT, notSent: 7, stoppedEarly: 'La balanza dejó de contestar después del PLU 5.' },
    })
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))
    expect(await screen.findByText('La balanza dejó de contestar después del PLU 5.')).toBeInTheDocument()
    expect(screen.getByText('Quedaron 7 productos sin mandar.')).toBeInTheDocument()
  })

  it('una Systel sin preparar muestra por qué no se carga y deja reintentar', async () => {
    scaleDetect.mockResolvedValue({
      ok: false,
      code: 'SYSTEL_NOT_READY',
      error: 'Esta Systel imprime las etiquetas por peso con 20 adelante y tienen que empezar con 23.',
    })
    render(<KretzSyncModal storeId="s1" store={undefined} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cargar en balanza' }))
    expect(await screen.findByText(/con 20 adelante/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(systelSyncCatalog).not.toHaveBeenCalled()
    expect(kretzSyncCatalog).not.toHaveBeenCalled()
  })
})
