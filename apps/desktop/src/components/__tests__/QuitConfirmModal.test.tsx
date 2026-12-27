// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { useEffect } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QuitConfirmModal from '../QuitConfirmModal'
import { APP_LAYER } from '../ui/Modal'

const behind = vi.fn()
/** Como el cobro: escucha el teclado desde antes que aparezca el aviso. */
function Behind() {
  useEffect(() => {
    document.addEventListener('keydown', behind)
    document.addEventListener('keydown', behind, true)
    return () => {
      document.removeEventListener('keydown', behind)
      document.removeEventListener('keydown', behind, true)
    }
  }, [])
  return <button type="button">Cobrar</button>
}

function setup(open = true) {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  render(<><Behind /><QuitConfirmModal open={open} onCancel={onCancel} onConfirm={onConfirm} /></>)
  return { onCancel, onConfirm }
}

afterEach(() => behind.mockClear())

describe('QuitConfirmModal', () => {
  it('las teclas no llegan a lo de atrás', async () => {
    const { onConfirm } = setup()
    await userEvent.keyboard('{F1}{F5}a')
    await userEvent.keyboard('{Enter}')
    expect(behind).not.toHaveBeenCalled()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('Escape cancela, y Enter sobre «Cancelar» también', async () => {
    const { onCancel, onConfirm } = setup()
    await userEvent.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
    screen.getByRole('button', { name: 'Cancelar' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onCancel).toHaveBeenCalledTimes(2)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('el Enter del lector de códigos no cierra la app', () => {
    const { onConfirm } = setup()
    fireEvent.keyDown(document.body, { key: '7' })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cerrado, no toca el teclado', async () => {
    const { onConfirm } = setup(false)
    await userEvent.keyboard('{Enter}')
    expect(behind).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('ninguna otra ventana usa una capa igual o más alta', () => {
    const src = path.resolve(__dirname, '../..')
    const files = (readdirSync(src, { recursive: true }) as string[])
      .filter(file => /\.(tsx?|css)$/.test(file) && !file.includes('__tests__') && !file.endsWith(path.join('ui', 'Modal.tsx')))
    const layers = files.flatMap(file =>
      [...readFileSync(path.join(src, file), 'utf8').matchAll(/(?:\bz-\[?|z-?index:\s*)(\d+)/gi)].map(match => ({ file, z: Number(match[1]) })))
    expect(layers.length).toBeGreaterThan(10)
    expect(layers.filter(layer => layer.z >= APP_LAYER)).toEqual([])
  })
})
