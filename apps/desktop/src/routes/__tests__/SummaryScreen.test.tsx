import { describe, expect, it, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  addDaysYmd,
  civilYmd,
  inclusiveCivilSpan,
  mondayWeekRange,
  mondayWeeksInRange,
  summaryPeriodDates,
  summaryPickLabel,
  summaryPickMonth,
  summaryPickQuery,
  soldHoursFromAmounts,
  type SummaryShiftCard,
} from '@carniceria/shared'
import SummaryScreen from '../SummaryScreen'

function card(partial: Partial<SummaryShiftCard> & Pick<SummaryShiftCard, 'id' | 'startedAt' | 'shiftType'>): SummaryShiftCard {
  return {
    cashierName: 'Admin Prueba',
    closedAt: partial.startedAt,
    openingCash: 0,
    cashLeft: null,
    withdrawn: null,
    soldTotal: null,
    cashTotal: null,
    cardWalletTotal: null,
    debtTotal: null,
    expenseTotal: null,
    contributionTotal: null,
    walletCashTotal: null,
    moneySnapshottedAt: null,
    live: false,
    ...partial,
  }
}

function withMoney(id: string, sold: number, startedAt: string, shiftType: 'morning' | 'evening'): SummaryShiftCard {
  return card({
    id,
    startedAt,
    shiftType,
    closedAt: startedAt,
    soldTotal: sold,
    cashTotal: sold,
    cardWalletTotal: 0,
    debtTotal: 0,
    expenseTotal: 0,
    contributionTotal: 0,
    walletCashTotal: 0,
    moneySnapshottedAt: startedAt,
  })
}

function hourAmounts(hour: number, amount: number): number[] {
  return Array.from({ length: 24 }, (_, index) => (index === hour ? amount : 0))
}

function withHours(
  id: string,
  startedAt: string,
  shiftType: 'morning' | 'evening',
  amounts: number[] | null,
  extra: Partial<SummaryShiftCard> = {},
): SummaryShiftCard {
  const sold = amounts?.reduce((acc, value) => acc + value, 0) ?? null
  return card({
    id,
    startedAt,
    shiftType,
    closedAt: startedAt,
    soldTotal: sold,
    cashTotal: sold,
    cardWalletTotal: sold == null ? null : 0,
    debtTotal: sold == null ? null : 0,
    expenseTotal: sold == null ? null : 0,
    contributionTotal: sold == null ? null : 0,
    walletCashTotal: sold == null ? null : 0,
    moneySnapshottedAt: sold == null ? null : startedAt,
    soldHours: amounts ? soldHoursFromAmounts(amounts) : null,
    ...extra,
  })
}

async function openSummaryTab(name: 'Resumen' | 'Ventas' | 'Gastos' | 'Mercadería' | 'Fiados'): Promise<void> {
  const tab = screen.getByRole('tab', { name })
  if (tab.getAttribute('aria-selected') === 'true') return
  await userEvent.setup().click(tab)
}

/** En Mercadería, toca la tarjeta de la izquierda para ver su tabla. */
async function openMerchandiseKind(name: RegExp): Promise<void> {
  await userEvent.setup().click(await screen.findByRole('button', { name }))
}

type OldPeriod = 'today' | 'week' | 'month' | 'previous'

/** Abre el calendario del período. */
async function openCalendar(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: /elegir en el calendario/i }))
  return screen.getByRole('dialog', { name: 'Elegir período' })
}

/**
 * Elige el período en el calendario: «Día / Semana / Mes» y tocar hoy.
 * «previous» es el mes anterior (Mes, hoy y después la flecha Anterior).
 * Espera la pausa antes de consultar.
 */
async function choosePeriod(user: ReturnType<typeof userEvent.setup>, period: OldPeriod): Promise<void> {
  const kind = period === 'today' ? 'Día' : period === 'week' ? 'Semana' : 'Mes'
  const dialog = await openCalendar(user)
  await user.click(within(dialog).getByRole('radio', { name: kind }))
  const findToday = (): HTMLElement | undefined => within(dialog).queryAllByRole('button')
    .find(button => button.getAttribute('aria-current') === 'date')
  for (let guard = 0; !findToday() && guard < 30; guard += 1) {
    await user.click(within(dialog).getByRole('button', { name: 'Mes siguiente' }))
  }
  const today = findToday()
  if (!today) throw new Error('No encontré hoy en el calendario')
  await user.click(today)
  if (period === 'previous') await user.click(screen.getByRole('button', { name: 'Anterior' }))
  await act(() => new Promise(resolve => setTimeout(resolve, 300)))
}

function labeledValue(label: string): Element {
  const node = screen.getAllByText(label).find(el => !el.closest('[role="tab"]'))
  if (!node?.nextElementSibling) throw new Error(`Falta el valor de ${label}`)
  return node.nextElementSibling
}

async function hourSection(): Promise<HTMLElement> {
  await openSummaryTab('Ventas')
  const heading = await screen.findByRole('heading', { name: 'Ventas por hora' })
  const section = heading.closest('section')
  if (!section) throw new Error('Falta la sección de horas')
  return section
}

describe('SummaryScreen', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    window.hw = {
      getStores: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'archivado', name: 'Archivado', archivedAt: '2026-01-01T00:00:00.000Z' },
          { id: 'norte', name: 'Local Norte' },
          { id: 'sur', name: 'Local Sur' },
        ],
      }),
      getAdminSummary: vi.fn().mockResolvedValue({
        ok: true,
        data: { shifts: [], visits: [], warning: null },
      }),
      getPeriodFiado: vi.fn().mockResolvedValue({
        ok: true,
        data: { newDebt: 0, collections: 0, unshifted: 0, incomplete: false },
      }),
    } as unknown as typeof window.hw
  })

  it('el panel de la pestaña usa el alto que sobra y puede scrollear', async () => {
    render(<SummaryScreen onBack={vi.fn()} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalled())
    const panel = screen.getByRole('tabpanel')
    const row = panel.parentElement
    expect(panel.className).toContain('overflow-y-auto')
    expect(panel.className).toContain('min-h-0')
    expect(row?.className ?? '').toContain('flex-1')
    expect(row?.className ?? '').toContain('min-h-0')
    expect(row?.className ?? '').not.toContain('items-start')
  })

  it('arranca en todos los locales y en esta semana, y Hoy no vuelve a consultar', async () => {
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)

    const week = mondayWeekRange(0)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(2))
    expect(window.hw.getAdminSummary).toHaveBeenCalledWith({
      storeId: 'norte',
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(window.hw.getAdminSummary).toHaveBeenCalledWith({
      storeId: 'sur',
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(screen.getByRole('button', { name: 'Local' })).toHaveTextContent('Todos los locales')
    expect(screen.queryByRole('option', { name: 'Archivado' })).not.toBeInTheDocument()

    const previousName = summaryPickLabel({ kind: 'month', offset: -1 })
    expect(screen.getByText('Esta semana')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
    const calendar = await openCalendar(user)
    expect(within(calendar).getByRole('radio', { name: 'Semana' })).toHaveAttribute('aria-checked', 'true')
    expect(within(calendar).getByRole('radio', { name: 'Día' })).toBeInTheDocument()
    expect(within(calendar).getByRole('radio', { name: 'Mes' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Elegir período' })).not.toBeInTheDocument()

    await choosePeriod(user, 'today')
    expect(screen.getByText('Hoy')).toBeInTheDocument()
    // Hoy cae en la semana que ya se bajó: no se vuelve a pedir.
    expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(2)

    await choosePeriod(user, 'previous')
    const previous = summaryPickQuery({ kind: 'month', offset: -1 })
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(4))
    expect(window.hw.getAdminSummary).toHaveBeenCalledWith({
      storeId: 'norte',
      startIso: previous.startIso,
      endIso: previous.endIso,
    })
    expect(screen.getByText(previousName)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ir a este mes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hoy' })).not.toBeInTheDocument()
    expect(screen.queryByText(/puede faltar plata/i)).not.toBeInTheDocument()
  })

  it('las flechas van para atrás y solo consulta la semana donde se frena', async () => {
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalled())
    await screen.findByRole('button', { name: /elegir en el calendario/i })
    const before = vi.mocked(window.hw.getAdminSummary).mock.calls.length

    await user.click(screen.getByRole('button', { name: 'Anterior' }))
    await user.click(screen.getByRole('button', { name: 'Anterior' }))
    expect(screen.getByText(summaryPickLabel({ kind: 'week', offset: -2 }))).toBeInTheDocument()
    await act(() => new Promise(resolve => setTimeout(resolve, 300)))

    const target = mondayWeekRange(-2)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalledWith(
      expect.objectContaining({ startIso: target.startIso, endIso: target.endIso }),
    ))
    const asked = vi.mocked(window.hw.getAdminSummary).mock.calls.slice(before).map(call => call[0].startIso)
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every(iso => iso === target.startIso)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Ir a esta semana' }))
    expect(screen.getByText('Esta semana')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
  })

  it('suma los turnos del período y separa la caja sin ficha de la que cerró bien', async () => {
    const shifts = [
      withMoney('tarde-22', 2_141_692, '2026-10-22T21:00:00.000Z', 'evening'),
      withMoney('manana-22', 2_803_899, '2026-10-22T11:00:00.000Z', 'morning'),
      withMoney('tarde-21', 2_853_219, '2026-10-21T21:00:00.000Z', 'evening'),
      card({
        id: 'hoy',
        startedAt: '2026-10-28T21:00:00.000Z',
        shiftType: 'evening',
        closedAt: '2026-10-28T23:00:00.000Z',
      }),
    ]
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte' ? shifts : [],
        visits: [],
        warning: null,
      },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)

    expect(await screen.findByText('Vendió')).toBeInTheDocument()
    expect(screen.getByText('Vendió').parentElement?.textContent?.replace(/\D/g, '')).toBe('7798810')
    expect(screen.queryByText('Aportes')).not.toBeInTheDocument()
    expect(screen.queryByText('Se fió')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Cajas' })).not.toBeInTheDocument()
    expect(screen.queryByText('sin anotar')).not.toBeInTheDocument()
    expect(screen.queryByText('todavía no llegó')).not.toBeInTheDocument()
    expect(screen.queryByText('cerró bien')).not.toBeInTheDocument()
    expect(screen.queryByText('No hay turnos cerrados.')).not.toBeInTheDocument()
    await openSummaryTab('Mercadería')
    expect(screen.getByRole('heading', { name: 'Medias reses' })).toBeInTheDocument()
    expect(screen.queryByText(/puede faltar plata/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/promedio/i)).not.toBeInTheDocument()
  })

  it('Mercadería muestra cada entrega de sebo y huesos y al tocarla su detalle', async () => {
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: [],
        visits: [],
        warning: null,
        cebo: payload.storeId === 'norte'
          ? {
              seboKg: 12,
              bonesKg: 4,
              entries: [
                {
                  id: 'e1', createdAt: '2026-12-14T15:00:00.000Z', seboKg: 12, bonesKg: 0,
                  notes: null, createdByName: 'Ana', amount: null, paymentMethod: null,
                },
                {
                  id: 'e2', createdAt: '2026-12-16T15:00:00.000Z', seboKg: 0, bonesKg: 4,
                  notes: 'Se lo llevó Juan', createdByName: 'Bea', amount: 5000, paymentMethod: 'cash',
                },
              ],
            }
          : { seboKg: 0, bonesKg: 0, entries: [] },
      },
    }))
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalled())
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Sebo y huesos/)

    const section = (await screen.findByRole('heading', { name: 'Sebo y huesos' })).closest('section')!
    expect(within(section).getByText('16/12')).toBeInTheDocument()
    expect(within(section).queryByText('Se lo llevó Juan')).not.toBeInTheDocument()

    await user.click(within(section).getByText('16/12'))

    expect(within(section).getByText('Se lo llevó Juan')).toBeInTheDocument()
    expect(within(section).getByText(/Cargó Bea/)).toBeInTheDocument()
    expect(within(section).getByText(/Cobrado/)).toBeInTheDocument()
  })

  it('un día sin ficha no es una barra en cero y la caja incompleta no cerró bien', async () => {
    const week = mondayWeekRange(0)
    const iso = (offset: number) => new Date(`${addDaysYmd(week.startYmd, offset)}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [
            withMoney('lun', 1_000, iso(0), 'morning'),
            withMoney('mar', 0, iso(1), 'morning'),
            card({
              id: 'mie',
              startedAt: iso(2),
              shiftType: 'evening',
              closedAt: iso(2),
              cashLeft: 100,
              withdrawn: 100,
            }),
          ],
          visits: [{
            id: 'v',
            createdAt: iso(0),
            ymd: week.startYmd,
            providerName: 'Frigorífico',
            receivedByName: 'Ana',
            pieces: [],
            count: 3,
            kg: 90,
          }],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText(/90 kg/)).toBeInTheDocument()
    expect(screen.queryByText('cerró bien')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Cajas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/promedio/i)).not.toBeInTheDocument()
    await openSummaryTab('Ventas')
    expect(await screen.findByTitle(/Mié: todavía no llegó/)).toBeInTheDocument()
    expect(screen.getByTitle(/^Mar:/).getAttribute('title')).not.toMatch(/todavía/)
    expect(screen.getByTitle(/^Lun:/).getAttribute('title')).toMatch(/1/)
    expect(screen.queryByText('cerró bien')).not.toBeInTheDocument()
  })

  it('el cobro sin turno entra en cobranzas y no se suma otra vez a vendió', async () => {
    const user = userEvent.setup()
    const week = mondayWeekRange(0)
    const monday = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [
            card({
              id: 'lun',
              startedAt: monday,
              shiftType: 'morning',
              closedAt: monday,
              soldTotal: 5_000,
              cashTotal: 1_000,
              cardWalletTotal: 0,
              debtTotal: 4_000,
              expenseTotal: 0,
              contributionTotal: 0,
              walletCashTotal: 0,
              moneySnapshottedAt: monday,
            }),
          ],
          visits: [],
          warning: null,
          fiado: {
            debtNow: 77_000,
            payments: [
              { amount: 12_000, createdAt: monday, shiftId: 'lun' },
              { amount: 8_000, createdAt: monday, shiftId: null },
            ],
          },
        }
        : { shifts: [], visits: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    window.hw.getPeriodFiado = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? { newDebt: 4_000, collections: 20_000, unshifted: 8_000, incomplete: false }
        : { newDebt: 0, collections: 0, unshifted: 0, incomplete: false },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('Vendió')).toBeInTheDocument()
    expect(screen.getByText('Vendió').parentElement?.textContent?.replace(/\D/g, '')).toBe('5000')
    await openSummaryTab('Fiados')
    await waitFor(() => {
      expect(screen.getByText('Cobros del período').parentElement?.textContent?.replace(/\D/g, '')).toBe('20000')
    })
    expect(screen.getByText('Total de fiados hoy').parentElement?.textContent?.replace(/\D/g, '')).toBe('77000')
    expect(screen.getByText('Hay cobros sin turno. No entran en efectivo ni en tarjeta.')).toBeInTheDocument()
    expect(screen.queryByText(/ya están en efectivo/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/efectivo o tarjeta/i)).not.toBeInTheDocument()

    await choosePeriod(user, 'today')
    expect(screen.getByText('Total de fiados hoy').parentElement?.textContent?.replace(/\D/g, '')).toBe('77000')
  })

  it('la fila de deuda de ahora pasa de pendiente al aviso de la caché', async () => {
    const listeners: Array<() => void> = []
    window.hw.onDebtSyncUpdated = vi.fn((cb: () => void) => {
      listeners.push(cb)
      return () => {}
    })
    window.hw.getAdminFiadoNow = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: { debtNow: payload.storeId === 'norte' ? 7_000 : null },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    const row = await screen.findByText('Total de fiados')
    expect(row.parentElement?.textContent).toMatch(/pendiente/)
    expect(window.hw.getAdminFiadoNow).not.toHaveBeenCalled()
    const callsBefore = vi.mocked(window.hw.getAdminSummary).mock.calls.length
    listeners[0]?.()
    await waitFor(() => {
      expect(screen.getByText('Total de fiados').parentElement?.textContent?.replace(/\D/g, '')).toBe('7000')
    })
    expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(callsBefore)
  })

  it('el fiado del período se lee de la nube al entrar a Fiados, y el número es uno solo', async () => {
    const user = userEvent.setup()
    const week = mondayWeekRange(0)
    const monday = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [card({
            id: 'lun',
            startedAt: monday,
            shiftType: 'morning',
            closedAt: monday,
            soldTotal: 5_000,
            cashTotal: 5_000,
            cardWalletTotal: 0,
            debtTotal: 9_000,
            expenseTotal: 0,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: monday,
          })],
          visits: [],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    window.hw.getPeriodFiado = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? { newDebt: 4_000, collections: 1_200, unshifted: 200, incomplete: false }
        : { newDebt: 500, collections: 300, unshifted: 0, incomplete: false },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalled())
    // No se lee la nube hasta entrar a la pestaña.
    expect(window.hw.getPeriodFiado).not.toHaveBeenCalled()
    await openSummaryTab('Fiados')
    expect(screen.queryByRole('button', { name: 'Ver fiado del período' })).not.toBeInTheDocument()
    // Nunca aparece el número de la PC (9.000): primero «Leyendo…», después el de la nube.
    expect(screen.getByText('Fiado nuevo').parentElement?.textContent?.replace(/\D/g, '')).not.toBe('9000')
    await waitFor(() => {
      expect(screen.getByText('Fiado nuevo').parentElement?.textContent?.replace(/\D/g, '')).toBe('4500')
    })
    expect(screen.getByText('Cobros del período').parentElement?.textContent?.replace(/\D/g, '')).toBe('1500')
    expect(screen.getByText('La deuda subió').parentElement?.textContent?.replace(/\D/g, '')).toBe('3000')
    expect(screen.getByText('Hay cobros sin turno. No entran en efectivo ni en tarjeta.')).toBeInTheDocument()
    const asked = vi.mocked(window.hw.getPeriodFiado).mock.calls.map(call => call[0])
    expect(asked.map(payload => payload.storeId).sort()).toEqual(['norte', 'sur'])
    expect(asked[0]?.startIso).toBe(asked[1]?.startIso)
    expect(asked[0]?.endIso).toBe(asked[1]?.endIso)

    // Salir y volver a la pestaña no vuelve a pedir.
    await openSummaryTab('Ventas')
    await openSummaryTab('Fiados')
    expect(window.hw.getPeriodFiado).toHaveBeenCalledTimes(2)

    // Otro período se pide una vez.
    await choosePeriod(user, 'previous')
    await waitFor(() => expect(window.hw.getPeriodFiado).toHaveBeenCalledTimes(4))
    await waitFor(() => {
      expect(screen.getByText('Fiado nuevo').parentElement?.textContent?.replace(/\D/g, '')).toBe('4500')
    })
  })

  it('si la nube no responde, avisa y Reintentar vuelve a pedir', async () => {
    const user = userEvent.setup()
    window.hw.getPeriodFiado = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: 'x', code: 'OFFLINE' })
      .mockResolvedValue({ ok: true, data: { newDebt: 1_000, collections: 0, unshifted: 0, incomplete: false } })
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Fiados')
    expect(await screen.findByText('Sin conexión: no se pudo leer el fiado del período.')).toBeInTheDocument()
    expect(screen.getByText('Fiado nuevo').parentElement?.textContent).toMatch(/—/)
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => {
      expect(screen.getByText('Fiado nuevo').parentElement?.textContent?.replace(/\D/g, '')).toBe('2000')
    })
    expect(screen.queryByText(/Sin conexión/)).not.toBeInTheDocument()
  })

  it('si el período no entra en el tope, la fila dice incompleta', async () => {
    window.hw.getPeriodFiado = vi.fn().mockResolvedValue({
      ok: true,
      data: { newDebt: null, collections: null, unshifted: null, incomplete: true },
    })
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Fiados')
    await waitFor(() => {
      expect(screen.getByText('Fiado nuevo').parentElement?.textContent).toMatch(/incompleta/)
    })
    expect(screen.getByText(/Hay más de 500 movimientos/)).toBeInTheDocument()
    expect(screen.getByText('Cobros del período').parentElement?.textContent).toMatch(/incompleta/)
    expect(screen.getByText('Fiado nuevo').parentElement?.textContent?.replace(/\D/g, '')).toBe('')
  })

  it('Fiados muestra los 5 que más deben y lleva a Fiados con el mismo local', async () => {
    const user = userEvent.setup()
    const row = (name: string, balance: number, storeName = 'Local Norte') => ({
      customerId: `id-${name}`, customerName: name, customerDni: null, customerPhone: null,
      storeId: storeName === 'Local Norte' ? 'norte' : 'sur', storeName, balance, openingBalance: 0,
      lastEventAt: '2026-11-20T12:00:00.000Z', events: [],
    })
    window.hw.getDebts = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        row('Ana', 1_000), row('Beto', 9_000), row('Caro', 5_000, 'Local Sur'), row('Dani', 7_000),
        row('Eli', 3_000), row('Fede', 2_000), row('Al día', 0), row('A favor', -500),
      ],
    })
    const onOpenDebts = vi.fn()
    render(<SummaryScreen onBack={vi.fn()} onOpenDebts={onOpenDebts} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalled())
    // Solo se lee al abrir la pestaña.
    expect(window.hw.getDebts).not.toHaveBeenCalled()
    await openSummaryTab('Fiados')
    const list = await screen.findByRole('list', { name: 'Los que más deben' })
    const names = within(list).getAllByRole('listitem').map(item => item.firstElementChild?.firstElementChild?.textContent)
    expect(names).toEqual(['Beto', 'Dani', 'Caro', 'Eli', 'Fede'])
    expect(list).toHaveTextContent('Local Sur')
    expect(window.hw.getDebts).toHaveBeenCalledWith({ storeIdFilter: 'all' })
    await user.click(screen.getByRole('button', { name: 'Ver todos en Fiados' }))
    expect(onOpenDebts).toHaveBeenCalledWith('all')
  })

  it('el modo de prueba no se consulta apagado y no llama al resumen encendido', async () => {
    vi.stubEnv('VITE_APP_ENV', 'dev')
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(/Hay cobros sin turno/)).not.toBeInTheDocument()
    const toggle = screen.getByRole('checkbox', { name: 'Datos de prueba' })
    await user.click(toggle)
    expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(2)
    await openSummaryTab('Fiados')
    expect(await screen.findByText(/Hay cobros sin turno/)).toBeInTheDocument()
    await user.click(toggle)
    await waitFor(() => expect(window.hw.getAdminSummary).toHaveBeenCalledTimes(4))
    expect(screen.queryByText(/Hay cobros sin turno/)).not.toBeInTheDocument()
    vi.unstubAllEnvs()
  })

  it('los datos de prueba llenan Gastos y Mercadería, y los gastos cierran con la ficha', async () => {
    vi.stubEnv('VITE_APP_ENV', 'dev')
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)
    await user.click(screen.getByRole('checkbox', { name: 'Datos de prueba' }))
    await openSummaryTab('Gastos')
    expect(screen.queryByText('No hay gastos en este período.')).not.toBeInTheDocument()
    expect(screen.queryByText('Las filas no alcanzan el total de la ficha.')).not.toBeInTheDocument()
    await openSummaryTab('Mercadería')
    for (const name of [/Delantero/, /Pollo/, /Sebo y huesos/]) {
      expect(screen.getByRole('button', { name })).not.toHaveTextContent(/Sin /)
    }
    vi.unstubAllEnvs()
  })

  it('con los datos de prueba también se carga un precio, sin guardarlo en la app', async () => {
    vi.stubEnv('VITE_APP_ENV', 'dev')
    window.hw.setMediaResDeliveryPaid = vi.fn()
    const user = userEvent.setup()
    render(<SummaryScreen onBack={vi.fn()} />)
    await user.click(screen.getByRole('checkbox', { name: 'Datos de prueba' }))
    await openSummaryTab('Mercadería')
    const buttons = screen.getAllByRole('button', { name: /^(Cargar|Cambiar el) precio de/ })
    await user.click(buttons[0]!)
    const dialog = await screen.findByRole('dialog', { name: /precio$/ })
    const field = within(dialog).getByLabelText('Cuánto se pagó en total')
    await user.clear(field)
    await user.type(field, '7654321{Enter}')
    expect(await screen.findByRole('button', { name: /^Cambiar el precio de .*7\.654\.321/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.hw.setMediaResDeliveryPaid).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it('sin pollo dice que no hay, y no muestra cero', async () => {
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Pollo/)
    const empty = await screen.findByText('No hay pollo en este período.')
    const section = empty.closest('section')
    expect(section?.textContent).not.toMatch(/0 caj/)
    expect(section?.textContent).not.toMatch(/0\.000/)
    expect(screen.queryByText('Kilos brutos')).not.toBeInTheDocument()
  })

  it('muestra el pollo de cada local, con cajones y kilos brutos', async () => {
    const visit = {
      id: 'cajon',
      createdAt: '2026-11-10T15:00:00.000Z',
      ymd: '2026-11-10',
      providerName: 'Avícola del Norte',
      receivedByName: 'Luis',
      storeName: null,
      crates: 15,
      grossKg: 304.3,
      crateKg: [],
    }
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: [],
        visits: [],
        warning: null,
        chicken: payload.storeId === 'norte'
          ? [visit]
          : [{ ...visit, id: 'cajon-sur', providerName: 'Avícola del Sur', crates: 2, grossKg: 40 }],
      },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Pollo/)
    expect(await screen.findByText('Kilos brutos')).toBeInTheDocument()
    expect(screen.getByText('Avícola del Norte')).toBeInTheDocument()
    expect(screen.getByText('Avícola del Sur')).toBeInTheDocument()
    expect(screen.getByText('Local Norte')).toBeInTheDocument()
    expect(screen.getByText('Local Sur')).toBeInTheDocument()
    expect(screen.getByText('15')).toBeInTheDocument()
    expect(screen.getByText('304,3 kg')).toBeInTheDocument()
    expect(screen.getByText('17 cajones · 344,3 kg brutos')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pollo/ })).toHaveTextContent('17 cajones344,3 kg brutos')
    expect(screen.queryByText('No hay pollo en este período.')).not.toBeInTheDocument()
  })

  it('muestra débito sin corregirlo y avisa el turno que solo tiene el total', async () => {
    const base = {
      cashierName: 'Ana',
      shiftType: 'morning' as const,
      startedAt: '2026-11-10T12:00:00.000Z',
      closedAt: '2026-11-10T20:00:00.000Z',
      openingCash: 0,
      cashLeft: null,
      withdrawn: null,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: '2026-11-10T20:00:00.000Z',
      live: false,
    }
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [
            {
              ...base,
              id: 'con-filas',
              soldTotal: 7000,
              cashTotal: 2000,
              cardWalletTotal: 5000,
              paymentSplit: { debit: 1000, wallet: 0, credit: 0 },
            },
            {
              ...base,
              id: 'solo-total',
              soldTotal: 3000,
              cashTotal: 0,
              cardWalletTotal: 3000,
              paymentSplit: null,
            },
            {
              ...base,
              id: 'sin-ficha',
              soldTotal: null,
              cashTotal: null,
              cardWalletTotal: null,
              debtTotal: null,
              expenseTotal: null,
              contributionTotal: null,
              walletCashTotal: null,
              moneySnapshottedAt: null,
              paymentSplit: null,
            },
          ]
          : [],
        visits: [],
        chicken: [],
        warning: null,
      },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Ventas')
    expect(await screen.findByText('1 turno solo tiene el total')).toBeInTheDocument()
    expect(screen.getByText('Débito').parentElement?.textContent?.replace(/\D/g, '')).toBe('1000')
    expect(screen.getByText(/no suman el total de la ficha/)).toBeInTheDocument()
    expect(screen.getAllByText('Tarjeta y billetera').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText('2 turnos solo tienen el total')).not.toBeInTheDocument()
  })

  it('si ningún turno tiene filas, el medio dice sin dato y no cero', async () => {
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [{
            id: 'solo',
            cashierName: 'Ana',
            shiftType: 'morning',
            startedAt: '2026-11-10T12:00:00.000Z',
            closedAt: '2026-11-10T20:00:00.000Z',
            openingCash: 0,
            cashLeft: null,
            withdrawn: null,
            soldTotal: 4000,
            cashTotal: 1000,
            cardWalletTotal: 3000,
            debtTotal: 0,
            expenseTotal: 0,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: '2026-11-10T20:00:00.000Z',
            live: false,
            paymentSplit: null,
          }]
          : [],
        visits: [],
        chicken: [],
        warning: null,
      },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Ventas')
    expect(await screen.findByText('1 turno solo tiene el total')).toBeInTheDocument()
    expect(screen.getByText('Débito').nextElementSibling).toHaveTextContent('sin dato')
    expect(screen.getByText('Billetera virtual').nextElementSibling).toHaveTextContent('sin dato')
    expect(screen.getByText('Crédito').nextElementSibling).toHaveTextContent('sin dato')
    expect(screen.getByText('Efectivo').parentElement?.textContent?.replace(/\D/g, '')).toBe('1000')
  })

  it('muestra el detalle de gastos y la diferencia si la ficha no tiene filas', async () => {
    const user = userEvent.setup()
    const at = '2026-11-10T15:00:00.000Z'
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [
            {
              id: 'con-gasto',
              cashierName: 'Ana',
              shiftType: 'morning',
              startedAt: at,
              closedAt: at,
              openingCash: 0,
              cashLeft: null,
              withdrawn: null,
              soldTotal: 0,
              cashTotal: 0,
              cardWalletTotal: 0,
              debtTotal: 0,
              expenseTotal: 100,
              contributionTotal: 0,
              walletCashTotal: 0,
              moneySnapshottedAt: at,
              live: false,
            },
            {
              id: 'sin-gasto',
              cashierName: 'Ana',
              shiftType: 'evening',
              startedAt: at,
              closedAt: at,
              openingCash: 0,
              cashLeft: null,
              withdrawn: null,
              soldTotal: 0,
              cashTotal: 0,
              cardWalletTotal: 0,
              debtTotal: 0,
              expenseTotal: 800,
              contributionTotal: 0,
              walletCashTotal: 0,
              moneySnapshottedAt: at,
              live: false,
            },
          ]
          : [],
        visits: [],
        chicken: [],
        expenses: payload.storeId === 'norte'
          ? [{
            id: 'hielo',
            shiftId: 'con-gasto',
            createdAt: at,
            concept: 'Hielo',
            providerName: null,
            amount: 100,
            notes: 'barra',
            kind: 'expense',
          }]
          : [],
        warning: null,
      },
    }))
    window.hw.getSummaryExpenses = vi.fn().mockResolvedValue({ ok: true, data: [] })
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Gastos')
    expect(await screen.findByText(/La ficha llegó sin las filas de gastos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ver detalle de gastos' })).not.toBeInTheDocument()
    const list = screen.getByRole('heading', { name: 'Detalle de gastos' }).closest('section')!
    expect(within(list).getByText('Hielo').closest('[role="row"]')).toHaveTextContent('Sin proveedor')
    expect(screen.getByRole('button', { name: /Total de gastos/ })).toHaveTextContent('900')
    expect(screen.getByRole('button', { name: /Otros gastos/ })).toHaveTextContent('1 gasto')
    const bars = screen.getByRole('heading', { name: 'En qué se fue' }).closest('section')!
    expect(within(bars).getByText('Hielo')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Mercadería/ }))
    expect(screen.getByRole('heading', { name: 'Mercadería' })).toBeInTheDocument()
    expect(screen.getByText('No hay gastos de este tipo.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Total de gastos/ }))
    expect(within(screen.getByRole('heading', { name: 'Detalle de gastos' }).closest('section')!).getByText('Hielo')).toBeInTheDocument()
  })

  it('al entrar a Gastos pide solo los gastos de los turnos que están en pantalla, una vez', async () => {
    const user = userEvent.setup()
    const todayId = '11111111-1111-4111-8111-111111111111'
    const otherDayId = '22222222-2222-4222-8222-222222222222'
    const today = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [
            withMoney(todayId, 1000, today, 'morning'),
            withMoney(otherDayId, 2000, '2026-10-01T15:00:00.000Z', 'morning'),
          ]
          : [],
        visits: [],
        expenses: [],
        warning: null,
      },
    }))
    window.hw.getSummaryExpenses = vi.fn().mockResolvedValue({ ok: true, data: [] })

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    expect(window.hw.getSummaryExpenses).not.toHaveBeenCalled()
    await openSummaryTab('Gastos')

    await waitFor(() => expect(window.hw.getSummaryExpenses).toHaveBeenCalledTimes(1))
    expect(window.hw.getSummaryExpenses).toHaveBeenCalledWith({
      shifts: [{ id: todayId, storeId: 'norte', startedAt: today }],
    })
    await openSummaryTab('Ventas')
    await openSummaryTab('Gastos')
    expect(window.hw.getSummaryExpenses).toHaveBeenCalledTimes(1)
  })

  it('el detalle de gastos muestra el local del turno', async () => {
    const at = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: [withMoney(payload.storeId === 'norte' ? 'turno-norte' : 'turno-sur', 1000, at, 'morning')],
        visits: [],
        expenses: [],
        warning: null,
      },
    }))
    window.hw.getSummaryExpenses = vi.fn().mockImplementation(async (payload: { shifts: { id: string }[] }) => ({
      ok: true,
      data: payload.shifts.map(shift => ({
        id: `gasto-${shift.id}`,
        shiftId: shift.id,
        createdAt: at,
        concept: shift.id === 'turno-norte' ? 'Hielo' : 'Bolsas',
        providerName: null,
        amount: 100,
        notes: null,
        kind: 'expense',
      })),
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Gastos')
    const list = (await screen.findByRole('heading', { name: 'Detalle de gastos' })).closest('section')!
    expect((await within(list).findByText('Hielo')).closest('[role="row"]')).toHaveTextContent('Local Norte')
    expect(within(list).getByText('Bolsas').closest('[role="row"]')).toHaveTextContent('Local Sur')
  })

  it('Hoy arma las horas con la ficha y no pide las ventas', async () => {
    const user = userEvent.setup()
    const today = `${civilYmd()}T15:00:00.000Z`
    const amounts = hourAmounts(12, 1500)
    amounts[19] = 800
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [withHours('hoy', today, 'morning', amounts, { cashierName: 'Ana' })]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    await openSummaryTab('Ventas')

    expect(await screen.findByRole('heading', { name: 'Ventas por hora' })).toBeInTheDocument()
    expect(screen.getByText('12h')).toBeInTheDocument()
    expect(screen.getByText('15h')).toBeInTheDocument()
    expect(screen.getByText('19h')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Ventas por día' })).not.toBeInTheDocument()
    expect('getSummarySaleHours' in window.hw).toBe(false)
  })

  it('un turno abierto avisa y no muestra el gráfico', async () => {
    const user = userEvent.setup()
    const today = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [withHours('abierto', today, 'evening', hourAmounts(12, 5000), {
            cashierName: 'Ana',
            closedAt: null,
            live: true,
          })]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    const section = within(await hourSection())
    expect(section.getByText('Tarde · Local Norte · Ana: Disponible cuando se cierre el turno')).toBeInTheDocument()
    expect(section.queryByText('12h')).not.toBeInTheDocument()
    expect(section.queryByText('sin dato')).not.toBeInTheDocument()
    expect(section.queryByText('No hay ventas en este día')).not.toBeInTheDocument()
  })

  it('una ficha vieja dice sin dato', async () => {
    const user = userEvent.setup()
    const today = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [withMoney('vieja', 1000, today, 'morning')]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    const section = within(await hourSection())
    expect(section.getByText('sin dato')).toBeInTheDocument()
    expect(section.queryByText('12h')).not.toBeInTheDocument()
  })

  it('veinticuatro ceros dicen que no hubo ventas', async () => {
    const user = userEvent.setup()
    const today = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [withHours('vacia', today, 'morning', Array.from({ length: 24 }, () => 0))]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    const section = within(await hourSection())
    expect(section.getByText('No hay ventas en este día')).toBeInTheDocument()
    expect(section.queryByText('sin dato')).not.toBeInTheDocument()
  })

  it('el día con un turno cerrado y otro abierto grafica el cerrado y nombra al abierto', async () => {
    const user = userEvent.setup()
    const today = `${civilYmd()}T15:00:00.000Z`
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [
            withHours('manana', today, 'morning', hourAmounts(12, 1500), { cashierName: 'Ana' }),
            withHours('tarde', today, 'evening', null, { cashierName: 'Luis', closedAt: null, live: true }),
          ]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    await choosePeriod(user, 'today')
    const section = within(await hourSection())
    expect(section.getByText('12h')).toBeInTheDocument()
    expect(section.getByText('Tarde · Local Norte · Luis: Disponible cuando se cierre el turno')).toBeInTheDocument()
  })

  it('la semana no cuenta el día incompleto y muestra cuántos quedaron afuera', async () => {
    const week = mondayWeekRange(0)
    const at = (offset: number) => new Date(`${addDaysYmd(week.startYmd, offset)}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: {
        shifts: payload.storeId === 'norte'
          ? [
            withHours('lun', at(0), 'morning', hourAmounts(10, 2000), { cashierName: 'Ana' }),
            withHours('mar', at(1), 'morning', hourAmounts(18, 9000), { cashierName: 'Ana' }),
            withHours('mar-tarde', at(1), 'evening', null, { cashierName: 'Luis', closedAt: null, live: true }),
          ]
          : [],
        visits: [],
        warning: null,
      },
    }))

    render(<SummaryScreen onBack={vi.fn()} />)
    const section = within(await hourSection())
    expect(section.getByText('10h')).toBeInTheDocument()
    expect(section.queryByText('18h')).not.toBeInTheDocument()
    expect(section.getByText('1 día no se contó por estar incompleto')).toBeInTheDocument()
    expect(section.getByText(/Pico: 10h/)).toBeInTheDocument()
    expect(section.getByText('Tarde · Local Norte · Luis: Disponible cuando se cierre el turno')).toBeInTheDocument()
  })

  it('la cuenta resta los gastos a proveedores y no los vuelve a sumar', async () => {
    const week = mondayWeekRange(0)
    const at = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [card({
            id: 'lun',
            startedAt: at,
            shiftType: 'morning',
            soldTotal: 10_000,
            cashTotal: 10_000,
            cardWalletTotal: 0,
            debtTotal: 0,
            expenseTotal: 800,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: at,
            providerExpenseTotal: 700,
          })],
          visits: [],
          purchases: [{
            createdAt: at,
            lines: [{ costTotal: 500, moneyRole: 'payable' as const }],
          }],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], purchases: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    window.hw.getPendingStoreTransfers = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        incomplete: false,
        rows: [{
          id: 'tr-1',
          productName: 'Vacío',
          quantity: 4,
          unit: 'kg',
          fromStoreId: 'norte',
          toStoreId: 'sur',
          occurredAt: at,
          notes: null,
          estimatedValue: 15_000,
          status: 'pending',
          receivedQuantity: null,
          hasDifference: false,
          confirmedAt: null,
          confirmedBy: null,
          createdAt: at,
          createdBy: 'ana',
        }],
      },
    })
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('Ventas menos compras y gastos')).toBeInTheDocument()
    expect(labeledValue('Ventas').textContent?.replace(/\D/g, '')).toBe('10000')
    expect(screen.getByText('Compras').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('500')
    expect(screen.getByText('Otros gastos').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('100')
    expect(screen.getByText('Ventas menos compras y gastos').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('9400')
    expect(screen.queryByText(/ganancia|pérdida|perdida/i)).not.toBeInTheDocument()
    expect(window.hw.getSummaryExpenses).toBeUndefined()
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Entre locales/)
    expect(await screen.findByRole('heading', { name: 'Pendiente entre locales' })).toBeInTheDocument()
    expect(screen.getByText(/Valor estimado/).textContent).toMatch(/15\.000/)
    const dates = summaryPeriodDates('week')
    expect(window.hw.getPendingStoreTransfers).toHaveBeenCalledWith(inclusiveCivilSpan(dates.startYmd, dates.endYmd))
  })

  it('más de 100 pendientes se marca incompleta y el local se filtra sin otra lectura', async () => {
    const user = userEvent.setup()
    window.hw.getPendingStoreTransfers = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        incomplete: true,
        rows: [
          {
            id: 'tr-1',
            productName: 'Vacío',
            quantity: 4,
            unit: 'kg',
            fromStoreId: 'norte',
            toStoreId: 'sur',
            occurredAt: '2026-11-16T03:00:00.000Z',
            notes: null,
            estimatedValue: null,
            status: 'pending',
            receivedQuantity: null,
            hasDifference: false,
            confirmedAt: null,
            confirmedBy: null,
            createdAt: '2026-11-20T15:00:00.000Z',
            createdBy: 'ana',
          },
          {
            id: 'tr-2',
            productName: 'Pollo',
            quantity: 1,
            unit: 'cajon',
            fromStoreId: 'este',
            toStoreId: 'otro',
            occurredAt: '2026-11-16T03:00:00.000Z',
            notes: null,
            estimatedValue: null,
            status: 'pending',
            receivedQuantity: null,
            hasDifference: false,
            confirmedAt: null,
            confirmedBy: null,
            createdAt: '2026-11-20T15:00:00.000Z',
            createdBy: 'ana',
          },
        ],
      },
    })
    render(<SummaryScreen onBack={vi.fn()} />)
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Entre locales/)
    const heading = await screen.findByRole('heading', { name: 'Pendiente entre locales' })
    const section = heading.closest('section')
    if (!section) throw new Error('Falta la sección de transferencias')
    expect(within(section).getByText('Vacío')).toBeInTheDocument()
    expect(within(section).getByText('Pollo')).toBeInTheDocument()
    expect(within(section).getByText('incompleta')).toBeInTheDocument()
    const week = inclusiveCivilSpan(
      summaryPeriodDates('week').startYmd,
      summaryPeriodDates('week').endYmd,
    )
    expect(window.hw.getPendingStoreTransfers).toHaveBeenCalledTimes(1)
    expect(window.hw.getPendingStoreTransfers).toHaveBeenCalledWith(week)

    await user.click(screen.getByRole('button', { name: 'Local' }))
    await user.click(screen.getByRole('option', { name: 'Local Norte' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Local' })).toHaveTextContent('Local Norte')
      expect(screen.getByText('Vacío')).toBeInTheDocument()
    })
    expect(window.hw.getPendingStoreTransfers).toHaveBeenCalledTimes(1)
    const filtered = screen.getByRole('heading', { name: 'Pendiente entre locales' }).closest('section')
    if (!filtered) throw new Error('Falta la sección de transferencias')
    expect(within(filtered).getByText('Vacío')).toBeInTheDocument()
    expect(within(filtered).queryByText('Pollo')).not.toBeInTheDocument()
    expect(within(filtered).getByText('incompleta')).toBeInTheDocument()

    await choosePeriod(user, 'today')
    const today = inclusiveCivilSpan(
      summaryPeriodDates('today').startYmd,
      summaryPeriodDates('today').endYmd,
    )
    await waitFor(() => expect(window.hw.getPendingStoreTransfers).toHaveBeenLastCalledWith(today))
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    await waitFor(() => expect(window.hw.getPendingStoreTransfers).toHaveBeenCalledTimes(3))
    expect(window.hw.getPendingStoreTransfers).toHaveBeenLastCalledWith(today)
  })

  it('la ficha sin el número queda sin dato y la media res sin precio avisa', async () => {
    const week = mondayWeekRange(0)
    const at = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [card({
            id: 'vieja',
            startedAt: at,
            shiftType: 'morning',
            soldTotal: 9_000,
            cashTotal: 9_000,
            cardWalletTotal: 0,
            debtTotal: 0,
            expenseTotal: 100,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: at,
            providerExpenseTotal: null,
          })],
          visits: [{
            id: 'media',
            createdAt: at,
            ymd: week.startYmd,
            providerName: 'Frigorífico',
            receivedByName: 'Ana',
            pieces: [{ kg: 90 }],
            count: 1,
            kg: 90,
            cost: null,
          }],
          purchases: [{
            createdAt: at,
            lines: [{ costTotal: 0, moneyRole: 'none' as const, mediaRes: true }],
          }],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], purchases: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('1 turno quedó afuera: la ficha no tiene el dato de gastos a proveedores.')).toBeInTheDocument()
    expect(labeledValue('Ventas')).toHaveTextContent('sin dato')
    expect(screen.getByText('Otros gastos').nextElementSibling).toHaveTextContent('sin dato')
    expect(screen.getByText('Ventas menos compras y gastos').nextElementSibling).toHaveTextContent('incompleta')
    expect(screen.getByText(/Falta el precio de 1 entrega de medias reses/)).toBeInTheDocument()
    expect(screen.getByText('Compras').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('0')
    const day = `${week.startYmd.slice(8, 10)}/${week.startYmd.slice(5, 7)}`
    await openSummaryTab('Mercadería')
    expect(screen.getByText(day)).toBeInTheDocument()
    expect(screen.getByText('sin precio')).toBeInTheDocument()
  })

  it('el jefe carga el precio desde el Resumen y la cuenta baja sin volver a leer', async () => {
    const user = userEvent.setup()
    const week = mondayWeekRange(0)
    const at = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    const piece = (id: string, count: number) => ({
      id,
      createdAt: at,
      ymd: week.startYmd,
      providerName: 'Frigorífico',
      receivedByName: 'Ana',
      pieces: [{ kg: 90 }],
      count,
      kg: 90 * count,
      cost: null,
      prices: [{ lineId: `linea-${id}`, count, kg: 100, cost: null }],
    })
    const empty = { shifts: [], visits: [], purchases: [], warning: null, fiado: { debtNow: null, payments: null } }
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId !== 'norte' ? empty : {
        ...empty,
        shifts: [card({
          id: 'turno', startedAt: at, shiftType: 'morning', soldTotal: 22_000_000, cashTotal: 22_000_000,
          cardWalletTotal: 0, debtTotal: 0, expenseTotal: 0, contributionTotal: 0, walletCashTotal: 0,
          moneySnapshottedAt: at, providerExpenseTotal: 0,
        })],
        visits: [piece('media', 4)],
        delantero: [piece('delantero', 1)],
        purchases: [{
          createdAt: at,
          lines: [{ id: 'linea-media', costTotal: 0, moneyRole: 'none' as const, mediaRes: true }],
        }, {
          createdAt: at,
          lines: [{ id: 'linea-delantero', costTotal: 0, moneyRole: 'none' as const, mediaRes: true }],
        }],
      },
    }))
    window.hw.setMediaResDeliveryPaid = vi.fn().mockImplementation(async (payload: { lineId: string; amount: number | null }) => ({
      ok: true,
      data: { lineId: payload.lineId, costTotal: payload.amount ?? 0, moneyRole: 'informed' as const },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    const digits = () => screen.getByText('Ventas menos compras y gastos').nextElementSibling?.textContent?.replace(/\D/g, '')

    expect(await screen.findByText(/Falta el precio de 2 entregas/)).toBeInTheDocument()
    expect(digits()).toBe('22000000')
    const scrolled: Element[] = []
    Element.prototype.scrollIntoView = vi.fn(function scroll(this: Element) { scrolled.push(this) })
    await user.click(screen.getByRole('button', { name: 'Cargar precios' }))
    expect(scrolled).toEqual([screen.getByRole('button', { name: /Cargar precio de 4 medias/ })])
    const calls = vi.mocked(window.hw.getAdminSummary).mock.calls.length

    await user.click(screen.getByRole('button', { name: /Cargar precio de 4 medias reses de Frigorífico/ }))
    // Sin monto no guarda: lo dice y queda en el campo.
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí cuánto se pagó.')
    expect(window.hw.setMediaResDeliveryPaid).not.toHaveBeenCalled()
    await user.keyboard('12000000{Enter}')
    expect(window.hw.setMediaResDeliveryPaid).toHaveBeenCalledWith({ lineId: 'linea-media', amount: 12_000_000 })
    expect(await screen.findByRole('button', { name: /Cambiar el precio de 4 medias reses/ })).toHaveTextContent('12.000.000')

    await openSummaryTab('Resumen')
    expect(digits()).toBe('10000000')
    expect(screen.getByText('Compras').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('12000000')
    expect(screen.getByText(/Falta el precio de 1 entrega/)).toBeInTheDocument()

    // Lo que queda es delantero: el botón lleva ahí.
    await user.click(screen.getByRole('button', { name: 'Cargar precios' }))
    expect(screen.getByRole('button', { name: /Cargar precio de 1 delantero de Frigorífico/ })).toBeInTheDocument()
    expect(vi.mocked(window.hw.getAdminSummary).mock.calls.length).toBe(calls)
  })

  it('sin ingresos de mercadería, Compras es cero y no sin dato', async () => {
    const week = mondayWeekRange(0)
    const at = new Date(`${week.startYmd}T12:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [card({
            id: 'lun',
            startedAt: at,
            shiftType: 'morning',
            soldTotal: 2_000,
            cashTotal: 2_000,
            cardWalletTotal: 0,
            debtTotal: 0,
            expenseTotal: 40,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: at,
            providerExpenseTotal: 0,
          })],
          visits: [],
          purchases: [],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], purchases: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('Compras')).toBeInTheDocument()
    const compras = screen.getByText('Compras').nextElementSibling?.textContent ?? ''
    expect(compras).not.toMatch(/sin dato/i)
    expect(compras.replace(/\D/g, '')).toBe('0')
  })

  it('el detalle cachea la semana vieja, relee la actual y Actualizar fuerza todo', async () => {
    // Fecha fija: así todas las semanas de noviembre ya terminaron.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-08T15:00:00.000-03:00'))
    onTestFinished(() => { vi.useRealTimers() })
    const user = userEvent.setup()
    const current = mondayWeekRange(0)
    const previous = summaryPickMonth(-1)
    expect(previous.startYmd).toBe('2026-11-01')
    const oldWeeks = mondayWeeksInRange(previous.startIso, previous.endIso)
    window.hw.listStoreTransfers = vi.fn().mockResolvedValue({ ok: true, data: [] })
    render(<SummaryScreen onBack={vi.fn()} />)

    await waitFor(() => expect(window.hw.listStoreTransfers).toHaveBeenCalledWith({
      startIso: current.startIso,
      endIso: current.endIso,
      refresh: true,
    }))
    const afterCurrent = vi.mocked(window.hw.listStoreTransfers).mock.calls.length

    await choosePeriod(user, 'previous')
    await waitFor(() => {
      for (const week of oldWeeks) {
        expect(window.hw.listStoreTransfers).toHaveBeenCalledWith({
          startIso: week.startIso,
          endIso: week.endIso,
          refresh: false,
        })
      }
    })
    const afterOld = vi.mocked(window.hw.listStoreTransfers).mock.calls.length
    expect(afterOld).toBe(afterCurrent + oldWeeks.length)

    await choosePeriod(user, 'week')
    await waitFor(() => expect(window.hw.listStoreTransfers).toHaveBeenCalledTimes(afterOld + 1))
    expect(window.hw.listStoreTransfers).toHaveBeenLastCalledWith({
      startIso: current.startIso,
      endIso: current.endIso,
      refresh: true,
    })

    await choosePeriod(user, 'previous')
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Entre locales/)
    await screen.findByRole('heading', { name: 'Detalle de transferencias' })
    expect(window.hw.listStoreTransfers).toHaveBeenCalledTimes(afterOld + 1)

    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    await waitFor(() => {
      const forced = vi.mocked(window.hw.listStoreTransfers).mock.calls.filter(call => (
        call[0]?.refresh === true && oldWeeks.some(week => week.startIso === call[0]?.startIso)
      ))
      expect(forced).toHaveLength(oldWeeks.length)
    })
  })

  it('el detalle muestra el estado, tacha el cancelado y deja el valor fuera de la cuenta', async () => {
    const week = mondayWeekRange(0)
    const at = new Date(`${week.startYmd}T15:00:00.000-03:00`).toISOString()
    window.hw.getAdminSummary = vi.fn().mockImplementation(async (payload: { storeId: string }) => ({
      ok: true,
      data: payload.storeId === 'norte'
        ? {
          shifts: [card({
            id: 'lun',
            startedAt: at,
            shiftType: 'morning',
            soldTotal: 10_000,
            cashTotal: 10_000,
            cardWalletTotal: 0,
            debtTotal: 0,
            expenseTotal: 0,
            contributionTotal: 0,
            walletCashTotal: 0,
            moneySnapshottedAt: at,
            providerExpenseTotal: 0,
          })],
          visits: [],
          purchases: [{
            createdAt: at,
            lines: [{ costTotal: 500, moneyRole: 'payable' as const }],
          }],
          warning: null,
          fiado: { debtNow: null, payments: null },
        }
        : { shifts: [], visits: [], purchases: [], warning: null, fiado: { debtNow: null, payments: null } },
    }))
    const base = {
      quantity: 4,
      unit: 'kg' as const,
      fromStoreId: 'norte',
      toStoreId: 'sur',
      occurredAt: at,
      notes: null,
      confirmedAt: at,
      confirmedBy: 'ana',
      createdAt: at,
      createdBy: 'ana',
    }
    window.hw.listStoreTransfers = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        {
          ...base,
          id: 'cancelado',
          productName: 'Asado',
          quantity: 2,
          estimatedValue: null,
          status: 'cancelled',
          receivedQuantity: null,
          hasDifference: false,
          confirmedAt: null,
          confirmedBy: null,
        },
        {
          ...base,
          id: 'con-diferencia',
          productName: 'Vacío',
          estimatedValue: 15_000,
          status: 'confirmed',
          receivedQuantity: 3,
          hasDifference: true,
        },
      ],
    })
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('Compras')).toBeInTheDocument()
    expect(screen.getByText('Compras').nextElementSibling?.textContent?.replace(/\D/g, '')).toBe('500')
    await openSummaryTab('Mercadería')
    await openMerchandiseKind(/Entre locales/)
    const heading = await screen.findByRole('heading', { name: 'Detalle de transferencias' })
    const section = heading.closest('section')
    if (!section) throw new Error('Falta la sección de transferencias')
    const cancelled = await within(section).findByText(/Asado/)
    expect(cancelled.closest('li')).toHaveClass('line-through')
    expect(within(section).getByText(/Cancelado/)).toBeInTheDocument()
    expect(within(section).getByText(/Vacío/).closest('li')).not.toHaveClass('line-through')
    expect(within(section).getByText(/Con diferencia/)).toBeInTheDocument()
    expect(within(section).getByText('Recibida 3 kg')).toBeInTheDocument()
    expect(within(section).getByText(/15\.000/)).toBeInTheDocument()
  })

  it('medias y pendientes abren mercadería desde el resumen', async () => {
    const user = userEvent.setup()
    window.hw.getPendingStoreTransfers = vi.fn().mockResolvedValue({ ok: true, data: { rows: [], incomplete: false } })
    window.hw.listStoreTransfers = vi.fn().mockResolvedValue({ ok: true, data: [] })
    render(<SummaryScreen onBack={vi.fn()} />)
    expect(await screen.findByText('Vendió')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Detalle de gastos' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Medias reses' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Medias y pollo/ }))
    expect(await screen.findByRole('heading', { name: 'Medias reses' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Resumen' }))
    await user.click(screen.getByRole('button', { name: /Pendientes entre locales/ }))
    expect(await screen.findByRole('heading', { name: 'Entre locales' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Entre locales/ })).toHaveAttribute('aria-pressed', 'true')
  })
})
