import { describe, expect, it } from 'vitest'
import {
  PLU_BLOCKS,
  blockUsage,
  buildBlockLayout,
  checkPluMoves,
  diffPluAssignments,
  isValidPlu,
  movePlu,
  parsePluQuery,
  pluBlockOf,
  suggestFreePlus,
} from '../pluBlocks'

const vacuno = PLU_BLOCKS[0]!
const occupiedVacuno = new Set([...Array.from({ length: 29 }, (_, i) => i + 1), 31, 32, 33, 34, 35])

describe('bloques', () => {
  it('cubren del 1 al 999 sin huecos ni solapes', () => {
    let next = 1
    for (const block of PLU_BLOCKS) {
      expect(block.from).toBe(next)
      expect(block.to).toBeGreaterThanOrEqual(block.from)
      next = block.to + 1
    }
    expect(next).toBe(1000)
  })

  it('ubica cada número en su bloque', () => {
    expect(pluBlockOf(1)?.label).toBe('Vacuno')
    expect(pluBlockOf(150)?.label).toBe('Cerdo')
    expect(pluBlockOf(700)?.label).toBe('Sin bloque')
    expect(pluBlockOf(0)).toBeNull()
    expect(pluBlockOf(1000)).toBeNull()
    expect(isValidPlu(12.5)).toBe(false)
  })

  it('cuenta los usados y los libres', () => {
    expect(blockUsage(vacuno, occupiedVacuno)).toEqual({ used: 34, free: 65 })
  })
})

describe('buildBlockLayout', () => {
  it('muestra los huecos chicos sueltos y pliega los largos', () => {
    const items = buildBlockLayout(vacuno, occupiedVacuno)
    expect(items.filter(i => i.kind === 'used')).toHaveLength(34)
    expect(items).toContainEqual({ kind: 'free', plu: 30 })
    expect(items.at(-1)).toEqual({ kind: 'run', from: 36, to: 99, count: 64, expandable: true })
  })

  it('despliega un tramo y agrega el botón para plegarlo', () => {
    const items = buildBlockLayout(vacuno, occupiedVacuno, { expandedRuns: new Set([36]) })
    expect(items.filter(i => i.kind === 'free')).toHaveLength(65)
    expect(items.at(-1)).toEqual({ kind: 'collapse', runStart: 36, from: 36, to: 99 })
  })

  it('no despliega tramos muy largos, pero deja a la vista el número buscado', () => {
    const sinBloque = PLU_BLOCKS.find(b => b.id === 'sin-bloque')!
    const plegado = buildBlockLayout(sinBloque, new Set(), { expandedRuns: new Set([600]) })
    expect(plegado).toEqual([{ kind: 'run', from: 600, to: 899, count: 300, expandable: false }])

    const buscado = buildBlockLayout(sinBloque, new Set(), { focus: 700 })
    expect(buscado).toEqual([
      { kind: 'run', from: 600, to: 699, count: 100, expandable: false },
      { kind: 'free', plu: 700 },
      { kind: 'run', from: 701, to: 899, count: 199, expandable: false },
    ])
  })
})

describe('suggestFreePlus', () => {
  it('sugiere los primeros libres del bloque de la categoría', () => {
    expect(suggestFreePlus('beef_cut', occupiedVacuno)).toEqual([30, 36, 37, 38])
    expect(suggestFreePlus('poultry', new Set([100, 101]), 2)).toEqual([102, 103])
  })

  it('no sugiere para categorías sin bloque propio', () => {
    expect(suggestFreePlus('other', occupiedVacuno)).toEqual([])
  })
})

describe('parsePluQuery', () => {
  it('lee números válidos y descarta el resto', () => {
    expect(parsePluQuery(' 30 ')).toBe(30)
    expect(parsePluQuery('999')).toBe(999)
    expect(parsePluQuery('0')).toBeNull()
    expect(parsePluQuery('1000')).toBeNull()
    expect(parsePluQuery('asado')).toBeNull()
  })
})

describe('movePlu', () => {
  const base = new Map<string, number | null>([
    ['asado', 1],
    ['vacio', 4],
    ['matambre', 5],
    ['nuevo', null],
  ])

  it('mueve a un número libre', () => {
    const r = movePlu(base, 'matambre', 30)
    expect(r.ok && r.next.get('matambre')).toBe(30)
    expect(r.ok && r.swappedWith).toBeNull()
  })

  it('intercambia con el que ocupa el número', () => {
    const r = movePlu(base, 'asado', 4)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.next.get('asado')).toBe(4)
    expect(r.next.get('vacio')).toBe(1)
    expect(r.swappedWith).toBe('vacio')
  })

  it('le da número a un producto que no tenía', () => {
    const r = movePlu(base, 'nuevo', 36)
    expect(r.ok && r.next.get('nuevo')).toBe(36)
  })

  it('no intercambia un producto sin número', () => {
    expect(movePlu(base, 'nuevo', 1)).toEqual({ ok: false, reason: 'swap_needs_number' })
  })

  it('rechaza números inválidos, el mismo número y productos desconocidos', () => {
    expect(movePlu(base, 'asado', 0)).toEqual({ ok: false, reason: 'invalid_number' })
    expect(movePlu(base, 'asado', 1)).toEqual({ ok: false, reason: 'same_number' })
    expect(movePlu(base, 'otro', 2)).toEqual({ ok: false, reason: 'unknown_product' })
  })

  it('no toca la asignación original', () => {
    movePlu(base, 'asado', 4)
    expect(base.get('asado')).toBe(1)
  })
})

describe('diffPluAssignments', () => {
  it('lista solo lo que cambió', () => {
    const before = new Map<string, number | null>([['a', 1], ['b', 4], ['c', 5]])
    const after = new Map<string, number | null>([['a', 4], ['b', 1], ['c', 5]])
    expect(diffPluAssignments(before, after)).toEqual([
      { productId: 'a', from: 1, to: 4 },
      { productId: 'b', from: 4, to: 1 },
    ])
  })
})

describe('checkPluMoves', () => {
  const current = new Map<string, number | null>([['a', 1], ['b', 4], ['c', 5], ['d', null]])

  it('acepta un intercambio completo', () => {
    const r = checkPluMoves(current, [
      { productId: 'a', pluNumber: 4 },
      { productId: 'b', pluNumber: 1 },
    ])
    expect(r.ok).toBe(true)
  })

  it('rechaza un intercambio a medias que deja un número repetido', () => {
    expect(checkPluMoves(current, [{ productId: 'a', pluNumber: 5 }])).toEqual({
      ok: false,
      reason: 'duplicate',
      plu: 5,
      productIds: ['a', 'c'],
    })
  })

  it('rechaza productos desconocidos, repetidos y números inválidos', () => {
    expect(checkPluMoves(current, [{ productId: 'x', pluNumber: 9 }])).toEqual({ ok: false, reason: 'unknown_product' })
    expect(checkPluMoves(current, [{ productId: 'a', pluNumber: 1000 }])).toEqual({ ok: false, reason: 'invalid_number' })
    expect(checkPluMoves(current, [
      { productId: 'd', pluNumber: 9 },
      { productId: 'd', pluNumber: 10 },
    ])).toEqual({ ok: false, reason: 'repeated_product' })
  })
})
