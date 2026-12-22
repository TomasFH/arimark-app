/**
 * Datos inventados del resumen. No lee ni escribe SQLite ni Firestore.
 * La pantalla lo usa solo con el interruptor de prueba encendido.
 *
 * Cubre el mes en curso (semanas del lunes), para que Hoy, esta semana
 * y este mes no muestren los mismos números. Las cantidades son las de una
 * carnicería con movimiento (visitas de 6 a 10 medias, varios gastos por
 * turno), para ver si las pantallas aguantan.
 */
import { civilYmd } from './pickupHours'
import type { ChickenVisit } from './chickenSummary'
import type { SummaryExpenseInput } from './expenseSummary'
import { MEDIA_RES_RUBRO_ID, mediaResVisits, type MediaResVisit } from './mediaResSummary'
import { type SummaryShiftCard } from './summaryMoney'
import { combineFiadoSlices, type SummaryFiadoSlice } from './summaryFiado'
import { addDaysYmd, calendarMonthRange, summaryMonthStep, mondayWeekRange } from './weekRange'

export interface SummaryPreviewVisit extends MediaResVisit {
  storeId: string
}

export interface SummaryPreviewChicken extends ChickenVisit {
  storeId: string
}

export interface SummaryPreviewCebo {
  storeId: string
  storeName: string
  ymd: string
  id: string
  createdAt: string
  seboKg: number
  bonesKg: number
  notes: string | null
  createdByName: string
  amount: number | null
  paymentMethod: 'cash' | null
}

export interface SummaryPreview {
  stores: { id: string; name: string }[]
  shifts: SummaryShiftCard[]
  visits: SummaryPreviewVisit[]
  delantero: SummaryPreviewVisit[]
  chicken: SummaryPreviewChicken[]
  cebo: SummaryPreviewCebo[]
  expenses: SummaryExpenseInput[]
  fiadoByStore: Record<string, SummaryFiadoSlice>
}

const NORTE = 'preview-norte'
const SUR = 'preview-sur'

function noon(ymd: string): string {
  return new Date(`${ymd}T12:00:00.000-03:00`).toISOString()
}

function evening(ymd: string): string {
  return new Date(`${ymd}T21:00:00.000-03:00`).toISOString()
}

function daysFrom(startYmd: string, endYmd: string): string[] {
  const days: string[] = []
  let cursor = startYmd
  while (cursor <= endYmd) {
    days.push(cursor)
    cursor = addDaysYmd(cursor, 1)
  }
  return days
}

function filled(
  id: string,
  storeName: string,
  shiftType: 'morning' | 'evening',
  startedAt: string,
  money: {
    soldTotal: number
    cashTotal: number
    cardWalletTotal: number
    debtTotal: number
    expenseTotal: number
    contributionTotal: number
    walletCashTotal: number
    openingCash: number
  },
): SummaryShiftCard {
  return {
    id,
    cashierName: storeName === 'Mostrador Norte' ? 'Ana' : 'Luis',
    storeName,
    shiftType,
    startedAt,
    closedAt: startedAt,
    openingCash: money.openingCash,
    cashLeft: null,
    withdrawn: null,
    soldTotal: money.soldTotal,
    cashTotal: money.cashTotal,
    cardWalletTotal: money.cardWalletTotal,
    debtTotal: money.debtTotal,
    expenseTotal: money.expenseTotal,
    contributionTotal: money.contributionTotal,
    walletCashTotal: money.walletCashTotal,
    moneySnapshottedAt: startedAt,
    live: false,
    providerExpenseTotal: 0,
  }
}

/** Gastos que se van turnando. Suman lo mismo que el total de la ficha. */
const EXPENSE_SAMPLES: Array<{ concept: string; providerName: string | null; amount: number; notes: string | null }> = [
  { concept: 'Mercadería: Bondiola, Matambre de cerdo, Costillitas', providerName: 'Oso', amount: 184_500, notes: null },
  { concept: 'Bolsas', providerName: 'Papelera San José', amount: 18_500, notes: 'Camiseta y arranque' },
  { concept: 'Vale: Mauri', providerName: null, amount: 30_000, notes: 'Adelanto' },
  { concept: 'Mercadería: Pollo', providerName: 'Avícola del Norte', amount: 246_000, notes: null },
  { concept: 'Limpieza', providerName: null, amount: 9_800, notes: 'Lavandina y detergente' },
  { concept: 'Flete', providerName: null, amount: 25_000, notes: 'Lo pidieron de urgencia porque el camión del frigorífico no llegaba. Fueron dos viajes: el primero a la mañana con las medias y el segundo a la tarde con los cajones de pollo. El fletero cobra aparte si espera más de media hora, así que conviene avisarle con tiempo la próxima vez.' },
  { concept: 'Vale: Lucho', providerName: null, amount: 15_000, notes: null },
  { concept: 'Mercadería: Chorizo, Morcilla, Salchicha parrillera', providerName: 'Fiambres del Sur Distribuidora', amount: 97_300, notes: null },
  { concept: 'Luz', providerName: 'Edesur', amount: 86_400, notes: null },
  { concept: 'Afilado de cuchillos', providerName: null, amount: 12_000, notes: null },
  { concept: 'Mercadería: Papas, Carbón, Leña', providerName: 'Verdulería Tito', amount: 41_200, notes: 'Trajo 10 bolsas de carbón y 6 de leña' },
]

const SALARY_NAMES = ['Mauri', 'Lucho', 'Amelie', 'Pedro']

const MEDIA_WEIGHTS = [104.5, 98, 112.35, 95.8, 101, 107.6, 99.25, 110, 93.4, 105.15]

const VISIT_PROVIDERS = ['Frigorífico del norte', 'Frigorífico del sur', 'Matadero Municipal de San Vicente']

function pieceVisit(
  input: { id: string; createdAt: string; providerName: string; receivedByName: string; storeId: string },
  weightsKg: number[],
  cost: number | null,
): SummaryPreviewVisit[] {
  return mediaResVisits([{
    ...input,
    lines: [{
      rubroId: MEDIA_RES_RUBRO_ID,
      count: weightsKg.length,
      netKg: weightsKg.reduce((sum, kg) => sum + kg, 0),
      weightsKg,
    }],
  }]).map(visit => ({ ...visit, cost, storeId: input.storeId }))
}

export function summaryPreview(now: Date = new Date()): SummaryPreview {
  // Cubre el mes del calendario (PC) y el mes de los lunes (celu, hasta la 1.0).
  const mondays = summaryMonthStep(0, now)
  const calendar = calendarMonthRange(0, now)
  const firstYmd = calendar.startYmd < mondays.startYmd ? calendar.startYmd : mondays.startYmd
  const lastYmd = calendar.endInclusiveYmd > mondays.endInclusiveYmd ? calendar.endInclusiveYmd : mondays.endInclusiveYmd
  const week = mondayWeekRange(0, now)
  const today = civilYmd(now)
  const hole = addDaysYmd(week.startYmd, 2)
  const holeYmd = hole === today ? addDaysYmd(week.startYmd, 1) : hole
  const days = daysFrom(firstYmd, lastYmd)
  const shifts: SummaryShiftCard[] = []
  const visits: SummaryPreviewVisit[] = []
  const delantero: SummaryPreviewVisit[] = []
  const chicken: SummaryPreviewChicken[] = []
  const cebo: SummaryPreviewCebo[] = []
  const expenses: SummaryExpenseInput[] = []

  function addExpenses(shiftId: string, storeName: string, createdAt: string, from: number, count: number): number {
    const lines = Array.from({ length: count }, (_, i) => EXPENSE_SAMPLES[(from + i) % EXPENSE_SAMPLES.length]!)
    if (civilYmd(new Date(createdAt)) === today) {
      lines.push(...SALARY_NAMES.map(name => ({ concept: `Salario: ${name}`, providerName: null, amount: 180_000, notes: null })))
    }
    lines.forEach((line, i) => expenses.push({ ...line, id: `${shiftId}-g${i}`, shiftId, createdAt, kind: 'expense', storeName }))
    return lines.reduce((sum, line) => sum + line.amount, 0)
  }

  const nortePayments: { amount: number; createdAt: string; shiftId: string | null }[] = []
  const surPayments: { amount: number; createdAt: string; shiftId: string | null }[] = []

  days.forEach((ymd, index) => {
    if (ymd === holeYmd) return
    const norteSold = 3_900_000 + index * 62_000
    const norteCard = Math.round(norteSold * 0.35)
    const norteDebt = index % 3 === 0 ? 25_000 : 0
    const norteExpense = addExpenses(`preview-n-${ymd}`, 'Mostrador Norte', noon(ymd), index * 3, 3 + index % 4)
    const norteWallet = index % 6 === 0 ? 6_000 : 0
    const norteCash = norteSold - norteCard - norteDebt
    shifts.push(filled(`preview-n-${ymd}`, 'Mostrador Norte', 'morning', noon(ymd), {
      soldTotal: norteSold,
      cashTotal: norteCash,
      cardWalletTotal: norteCard,
      debtTotal: norteDebt,
      expenseTotal: norteExpense,
      contributionTotal: 0,
      walletCashTotal: norteWallet,
      openingCash: 10_000,
    }))
    if (index % 2 === 0) {
      const surSold = 2_450_000 + index * 47_000
      const surCard = Math.round(surSold * 0.4)
      const surExpense = addExpenses(`preview-s-${ymd}`, 'Mostrador Sur', evening(ymd), index * 5 + 1, 2 + index % 3)
      shifts.push(filled(`preview-s-${ymd}`, 'Mostrador Sur', 'evening', evening(ymd), {
        soldTotal: surSold,
        cashTotal: surSold - surCard,
        cardWalletTotal: surCard,
        debtTotal: index % 4 === 0 ? 10_000 : 0,
        expenseTotal: surExpense,
        contributionTotal: 0,
        walletCashTotal: 0,
        openingCash: 5_000,
      }))
    }
    // Un local un día y el otro al siguiente; hoy, los dos.
    const receiving = ymd === today ? [NORTE, SUR] : [index % 2 === 0 ? NORTE : SUR]
    for (const storeId of receiving) {
      const isNorte = storeId === NORTE
      const base = {
        createdAt: noon(ymd),
        providerName: VISIT_PROVIDERS[index % VISIT_PROVIDERS.length]!,
        receivedByName: isNorte ? 'Ana Belén Rodríguez' : 'Maximiliano',
        storeId,
      }
      // De 6 a 10 medias; la de hoy en el norte es siempre la más grande.
      const count = ymd === today && isNorte ? 10 : 6 + index % 5
      const weights = Array.from({ length: count }, (_, i) => MEDIA_WEIGHTS[(index + i) % MEDIA_WEIGHTS.length]!)
      const kg = weights.reduce((sum, weight) => sum + weight, 0)
      visits.push(...pieceVisit({ ...base, id: `preview-visit-${ymd}-${storeId}` }, weights, index % 3 === 0 ? null : Math.round(kg * 7_850)))
      if (index % 3 === 1 || ymd === today) {
        delantero.push(...pieceVisit(
          { ...base, id: `preview-delantero-${ymd}-${storeId}` },
          weights.slice(0, 2 + index % 4).map(weight => Math.round(weight * 6) / 10),
          null,
        ))
      }
      const crates = 12 + (index * 5) % 19
      chicken.push({
        id: `preview-pollo-${ymd}-${storeId}`,
        createdAt: base.createdAt,
        ymd,
        providerName: index % 2 === 0 ? 'Avícola del Norte' : 'Granja Don Raúl',
        receivedByName: base.receivedByName,
        storeName: isNorte ? 'Mostrador Norte' : 'Mostrador Sur',
        crates,
        grossKg: Math.round(crates * 20.35 * 10) / 10,
        crateKg: [],
        storeId,
      })
      cebo.push({
        storeId,
        storeName: isNorte ? 'Mostrador Norte' : 'Mostrador Sur',
        ymd,
        id: `preview-sebo-${ymd}-${storeId}`,
        createdAt: base.createdAt,
        seboKg: index % 5 === 4 ? 0 : 18.5 + (index * 7) % 23,
        bonesKg: index % 2 === 0 || index % 5 === 4 ? 12 + index % 9 : 0,
        notes: index % 4 === 0 ? 'Se lo llevó el camión de la tarde' : null,
        createdByName: base.receivedByName,
        amount: index % 3 === 0 ? 14_000 + index * 500 : null,
        paymentMethod: index % 3 === 0 ? 'cash' : null,
      })
    }
  })

  nortePayments.push(
    { amount: 12_000, createdAt: noon(firstYmd), shiftId: `preview-n-${firstYmd}` },
    { amount: 8_000, createdAt: noon(addDaysYmd(firstYmd, 7)), shiftId: null },
    { amount: 4_000, createdAt: noon(today), shiftId: null },
    { amount: 15_000, createdAt: noon(today), shiftId: `preview-n-${today}` },
  )
  surPayments.push(
    { amount: 5_000, createdAt: evening(firstYmd), shiftId: `preview-s-${firstYmd}` },
    { amount: 7_000, createdAt: evening(week.startYmd), shiftId: `preview-s-${week.startYmd}` },
  )

  return {
    stores: [
      { id: NORTE, name: 'Mostrador Norte' },
      { id: SUR, name: 'Mostrador Sur' },
    ],
    shifts,
    visits,
    delantero,
    chicken,
    cebo,
    expenses,
    fiadoByStore: {
      [NORTE]: { debtNow: 90_000, payments: nortePayments },
      [SUR]: { debtNow: 30_000, payments: surPayments },
    },
  }
}

export function summaryPreviewSelection(
  preview: SummaryPreview,
  storeId: string,
): Pick<SummaryPreview, 'shifts' | 'visits' | 'delantero' | 'chicken' | 'cebo' | 'expenses'> & { fiado: SummaryFiadoSlice } {
  const all = storeId === 'all' || storeId === ''
  const storeIds = all ? preview.stores.map(store => store.id) : [storeId]
  const names = new Set(
    preview.stores.filter(store => storeIds.includes(store.id)).map(store => store.name),
  )
  return {
    shifts: preview.shifts.filter(shift => shift.storeName != null && names.has(shift.storeName)),
    visits: preview.visits.filter(visit => storeIds.includes(visit.storeId)),
    delantero: preview.delantero.filter(visit => storeIds.includes(visit.storeId)),
    chicken: preview.chicken.filter(visit => storeIds.includes(visit.storeId)),
    cebo: preview.cebo.filter(entry => storeIds.includes(entry.storeId)),
    expenses: preview.expenses.filter(line => line.storeName != null && names.has(line.storeName)),
    fiado: combineFiadoSlices(
      storeIds.map(id => preview.fiadoByStore[id] ?? { debtNow: null, payments: null }),
    ),
  }
}
