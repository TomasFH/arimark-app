import { describe, expect, it } from 'vitest'
import { historyStaysMounted, ingresosBackTarget, ingresosStaysMounted, providersStaysMounted, summaryStaysMounted } from '../ingresosReturn'

describe('ingresosBackTarget', () => {
  it('desde Consultas, Ver visita vuelve al historial y no al POS', () => {
    expect(ingresosBackTarget({ returnTo: 'history', fromCashier: true })).toBe('history')
  })

  it('desde el hub, Ver visita vuelve al historial', () => {
    expect(ingresosBackTarget({ returnTo: 'history', fromCashier: false })).toBe('history')
  })

  it('Mercadería abierta desde Consultas vuelve al POS', () => {
    expect(ingresosBackTarget({ fromCashier: true })).toBe('cashier')
  })

  it('una visita abierta desde proveedores vuelve a proveedores', () => {
    expect(ingresosBackTarget({ returnTo: 'providers', fromCashier: false })).toBe('providers')
  })

  it('sin origen vuelve al hub', () => {
    expect(ingresosBackTarget({ fromCashier: false })).toBe('hub')
  })
})

describe('historyStaysMounted', () => {
  it('sigue montado en el historial y en la visita que vuelve a él', () => {
    expect(historyStaysMounted('history')).toBe(true)
    expect(historyStaysMounted('ingresos', 'history')).toBe(true)
  })

  it('se desmonta si la visita no vuelve al historial', () => {
    expect(historyStaysMounted('ingresos', 'providers')).toBe(false)
    expect(historyStaysMounted('ingresos')).toBe(false)
    expect(historyStaysMounted('cashier')).toBe(false)
  })
})

describe('providersStaysMounted', () => {
  it('sigue montado en proveedores y en la visita que vuelve a él', () => {
    expect(providersStaysMounted('providers')).toBe(true)
    expect(providersStaysMounted('ingresos', 'providers')).toBe(true)
  })

  it('se desmonta si la visita no vuelve a proveedores', () => {
    expect(providersStaysMounted('ingresos', 'history')).toBe(false)
    expect(providersStaysMounted('ingresos')).toBe(false)
    expect(providersStaysMounted('history')).toBe(false)
  })
})

describe('ingresosStaysMounted', () => {
  it('sigue montada en mercadería y en la cuenta que vuelve a ella', () => {
    expect(ingresosStaysMounted('ingresos')).toBe(true)
    expect(ingresosStaysMounted('providers', 'ingresos')).toBe(true)
  })

  it('se desmonta si proveedores no vuelve a mercadería', () => {
    expect(ingresosStaysMounted('providers')).toBe(false)
    expect(ingresosStaysMounted('providers', 'history')).toBe(false)
    expect(ingresosStaysMounted('history')).toBe(false)
  })
})

describe('summaryStaysMounted', () => {
  it('sigue montado en el resumen y en los fiados abiertos desde él', () => {
    expect(summaryStaysMounted('summary')).toBe(true)
    expect(summaryStaysMounted('debts', true)).toBe(true)
  })

  it('se desmonta si fiados no se abrió desde el resumen', () => {
    expect(summaryStaysMounted('debts')).toBe(false)
    expect(summaryStaysMounted('debts', false)).toBe(false)
    expect(summaryStaysMounted('admin')).toBe(false)
  })
})
