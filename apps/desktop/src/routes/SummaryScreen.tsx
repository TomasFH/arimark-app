/**
 * Resumen de los jefes. Arranca en todos los locales y en esta semana.
 * El período se elige con «Día / Semana / Mes» y flechas para ir atrás.
 * Un día filtra su semana, sin otra consulta. El mes corta por el lunes.
 * El modo de prueba solo existe con VITE_APP_ENV=dev y no consulta ni escribe.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  chickenTotals,
  civilYmd,
  collectionNote,
  combineFiadoSlices,
  coverageAccount,
  filterMediaResProvider,
  formatSummaryRange,
  mediaResProviders,
  mediaResTotals,
  onCivilDay,
  paymentsInCivilRange,
  summaryMoneyView,
  summaryNewDebt,
  summarizeExpenses,
  summaryPaymentBreakdown,
  samePick,
  summaryPickDates,
  summaryPickQuery,
  inclusiveCivilSpan,
  mondayWeekRange,
  mondayWeeksInRange,
  ymdInRange,
  summaryPreview,
  summaryPreviewSelection,
  summaryShownAmounts,
  summaryHoursView,
  summarySoldByDay,
  sumCollections,
  visitMissingPrice,
  withPiecePrice,
  type ChickenVisit,
  type ExpenseOrigin,
  type SummaryExpenseInput,
  type SummaryPurchaseIntake,
  type SummaryFiadoSlice,
  type PeriodFiadoAccount,
  type SummaryPeriodPick,
  type MediaResVisit,
  type SummaryPreviewVisit,
  type SummaryShiftCard,
} from '@carniceria/shared'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import { savePiecePrice } from '../components/PiecePriceField'
import { Button } from '../components/ui'
import { SummaryExpensesPanel } from './summary/SummaryExpensesPanel'
import { SUMMARY_TOP_DEBTORS, SummaryFiadoPanel, type SummaryDebtor } from './summary/SummaryFiadoPanel'
import { accountKey, owes } from '../lib/debtsBoard'
import { SummaryGlance } from './summary/SummaryGlance'
import { SummaryMerchandisePanel, type MerchandiseKind, type SummaryCeboRow } from './summary/SummaryMerchandisePanel'
import { SummaryNav, type SummarySectionId } from './summary/SummaryNav'
import { SummaryPeriodPicker } from './summary/SummaryPeriodPicker'
import { SummarySalesPanel } from './summary/SummarySalesPanel'
import type { AdminSummaryResult, StoreRow, StoreTransferRow } from '../types/hw-api'

/** Oculto hasta post 1.0. El bloque y la cuenta siguen en el código. Ver docs/POST_1.0.md. */
const SHOW_SUMMARY_BOXES = false

interface Props {
  onBack: () => void
  onLogout?: () => void
  /** Abre Fiados con el local elegido acá. */
  onOpenDebts?: (storeId: string) => void
}

/** Espera antes de consultar, para no pedir cada semana que se pasa con las flechas. */
const PICK_SETTLE_MS = 250

const EMPTY_FIADO: SummaryFiadoSlice = { debtNow: null, payments: null }

function devPreviewEnabled(): boolean {
  return import.meta.env.VITE_APP_ENV === 'dev'
}

/** Con «Datos de prueba» cada entrega tiene un solo precio, y el que se carga no se guarda. */
function withPreviewPrice<T extends MediaResVisit>(visit: T, prices: Record<string, number | null>): T {
  const cost = visit.id in prices ? prices[visit.id] ?? null : visit.cost ?? null
  return { ...visit, cost, prices: [{ lineId: visit.id, count: visit.count, kg: visit.kg, cost }] }
}

export default function SummaryScreen({ onBack, onLogout, onOpenDebts }: Props) {
  const [stores, setStores] = useState<StoreRow[]>([])
  const [storesReady, setStoresReady] = useState(false)
  const [storesAttempt, setStoresAttempt] = useState(0)
  const [storeId, setStoreId] = useState('all')
  const [pick, setPick] = useState<SummaryPeriodPick>({ kind: 'week', offset: 0 })
  /** El período que ya se consulta. Sigue a `pick` con una pausa corta. */
  const [settled, setSettled] = useState<SummaryPeriodPick>(pick)
  const [refreshToken, setRefreshToken] = useState(0)
  const [data, setData] = useState<AdminSummaryResult | null>(null)
  const [ceboByStore, setCeboByStore] = useState<SummaryCeboRow[]>([])
  const [loadedExpenses, setLoadedExpenses] = useState<SummaryExpenseInput[] | null>(null)
  const [expenseLoading, setExpenseLoading] = useState(false)
  const [expenseError, setExpenseError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [storesError, setStoresError] = useState<string | null>(null)
  const [periodFiado, setPeriodFiado] = useState<PeriodFiadoAccount | null>(null)
  const [periodFiadoLoading, setPeriodFiadoLoading] = useState(false)
  const [periodFiadoError, setPeriodFiadoError] = useState<string | null>(null)
  /** Qué local y período se está pidiendo a la nube; evita pedirlo dos veces. */
  const periodFiadoKeyRef = useRef<string | null>(null)
  const [debtors, setDebtors] = useState<SummaryDebtor[] | null>(null)
  const [debtorsError, setDebtorsError] = useState<string | null>(null)
  const transferRefreshRef = useRef(false)
  const transferWeeksRef = useRef(new Set<string>())
  const transferRowsRef = useRef(new Map<string, StoreTransferRow[]>())
  const [merchKind, setMerchKind] = useState<MerchandiseKind>('medias')
  const contentRef = useRef<HTMLDivElement>(null)
  const showMissingPrice = useRef(false)
  const [expenseOrigin, setExpenseOrigin] = useState<ExpenseOrigin | null>(null)
  /** Turnos cuyos gastos ya se pidieron desde la última carga del resumen. */
  const expenseRequestedRef = useRef(new Set<string>())
  /** Sube con cada carga del resumen: descarta una lectura de gastos que quedó vieja. */
  const expenseGenerationRef = useRef(0)
  const [provider, setProvider] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [section, setSection] = useState<SummarySectionId>('resumen')
  const [pending, setPending] = useState<{ rows: StoreTransferRow[]; incomplete: boolean } | null>(null)
  const [pendingLoading, setPendingLoading] = useState(false)
  const [pendingError, setPendingError] = useState<string | null>(null)
  const [transferDetail, setTransferDetail] = useState<StoreTransferRow[] | null>(null)
  const [transferDetailLoading, setTransferDetailLoading] = useState(false)
  const [transferDetailError, setTransferDetailError] = useState<string | null>(null)

  const allowPreview = devPreviewEnabled()
  const previewOn = allowPreview && preview
  const settling = !samePick(pick, settled)
  const query = summaryPickQuery(settled)
  const isDay = settled.kind === 'day'
  /** «Datos de prueba»: los precios cargados quedan solo en la pantalla. */
  const [previewPrices, setPreviewPrices] = useState<Record<string, number | null>>({})
  const previewPack = useMemo(() => (previewOn ? summaryPreview() : null), [previewOn])

  useEffect(() => {
    if (samePick(pick, settled)) return
    const timer = window.setTimeout(() => setSettled(pick), PICK_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [pick, settled])

  useEffect(() => {
    if (!previewPack) {
      if (storeId !== 'all' && storesReady && !stores.some(store => store.id === storeId)) setStoreId('all')
      return
    }
    if (storeId !== 'all' && !previewPack.stores.some(store => store.id === storeId)) setStoreId('all')
  }, [previewPack, storeId, stores, storesReady])

  useEffect(() => {
    let cancelled = false
    setStoresReady(false)
    setStoresError(null)
    setLoading(true)
    void window.hw.getStores().then(result => {
      if (cancelled) return
      if (!result.ok) {
        setStoresError(result.error ?? 'No se pudieron cargar los locales.')
        return
      }
      setStores(result.data.filter(store => !store.archivedAt))
    }).finally(() => {
      if (!cancelled) setStoresReady(true)
    })
    return () => { cancelled = true }
  }, [storesAttempt])

  useEffect(() => {
    if (previewOn) {
      setLoading(false)
      setError(null)
      return
    }
    if (!storesReady || storesError) {
      if (storesReady) setLoading(false)
      return
    }
    const targets = storeId === 'all' ? stores : stores.filter(store => store.id === storeId)
    if (targets.length === 0) {
      setData(null)
      setLoading(false)
      setError(null)
      return
    }
    const range = { startIso: query.startIso, endIso: query.endIso }
    let cancelled = false
    setLoading(true)
    setLoadedExpenses(null)
    setExpenseError(null)
    setExpenseLoading(false)
    expenseRequestedRef.current = new Set()
    expenseGenerationRef.current += 1
    setError(null)
    void Promise.all(targets.map(async store => ({
      store,
      result: await window.hw.getAdminSummary({
        storeId: store.id,
        startIso: range.startIso,
        endIso: range.endIso,
      }),
    }))).then(loaded => {
      if (cancelled) return
      const failed = loaded.find(item => !item.result.ok)
      if (failed && !failed.result.ok) {
        setError(failed.result.error ?? 'No se pudo armar el resumen.')
        setData(null)
        setLoading(false)
        return
      }
      const shifts: Array<SummaryShiftCard & { storeId: string }> = []
      const visits: AdminSummaryResult['visits'] = []
      const delantero: AdminSummaryResult['visits'] = []
      const chicken: ChickenVisit[] = []
      const purchases: SummaryPurchaseIntake[] = []
      const expenseLines: AdminSummaryResult['expenses'] = []
      const slices: SummaryFiadoSlice[] = []
      const ceboRows: SummaryCeboRow[] = []
      for (const item of loaded) {
        if (!item.result.ok) continue
        ceboRows.push({
          storeId: item.store.id,
          storeName: item.store.name,
          seboKg: item.result.data.cebo?.seboKg ?? 0,
          bonesKg: item.result.data.cebo?.bonesKg ?? 0,
          entries: item.result.data.cebo?.entries ?? [],
        })
        for (const shift of item.result.data.shifts) {
          shifts.push({ ...shift, storeName: item.store.name, storeId: item.store.id })
        }
        visits.push(...item.result.data.visits)
        delantero.push(...(item.result.data.delantero ?? []))
        purchases.push(...item.result.data.purchases ?? [])
        for (const visit of item.result.data.chicken ?? []) {
          chicken.push({ ...visit, storeName: item.store.name })
        }
        for (const expense of item.result.data.expenses ?? []) {
          expenseLines.push({ ...expense, storeName: item.store.name })
        }
        slices.push(item.result.data.fiado ?? EMPTY_FIADO)
      }
      setData({ shifts, visits, delantero, chicken, purchases, expenses: expenseLines, warning: null, fiado: combineFiadoSlices(slices) })
      setCeboByStore(ceboRows)
      setLoading(false)
    }).catch(() => {
      if (cancelled) return
      setError('No se pudo armar el resumen.')
      setData(null)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [storesReady, storesError, stores, storeId, query.startIso, query.endIso, refreshToken, previewOn])

  useEffect(() => {
    if (previewOn || !storesReady || storesError) return
    const listen = window.hw.onDebtSyncUpdated
    const readNow = window.hw.getAdminFiadoNow
    if (!listen || !readNow) return
    const targets = storeId === 'all' ? stores : stores.filter(store => store.id === storeId)
    if (targets.length === 0) return
    let cancelled = false
    const pull = (): void => {
      void Promise.all(targets.map(store => readNow({ storeId: store.id }))).then(results => {
        if (cancelled || results.some(result => !result.ok)) return
        const known = results.filter(result => result.ok && result.data.debtNow != null)
        const debtNow = known.length === 0
          ? null
          : known.reduce((sum, result) => sum + (result.ok ? result.data.debtNow ?? 0 : 0), 0)
        setData(prev => (prev ? { ...prev, fiado: { ...prev.fiado, debtNow } } : prev))
      })
    }
    return listen(pull)
  }, [previewOn, storesReady, storesError, stores, storeId])

  const dates = summaryPickDates(settled)
  const pickedDates = summaryPickDates(pick)
  const caption = formatSummaryRange(pickedDates.startYmd, pickedDates.endYmd)

  useEffect(() => {
    setPeriodFiado(null)
    setPeriodFiadoError(null)
    setPeriodFiadoLoading(false)
    periodFiadoKeyRef.current = null
  }, [storeId, dates.startYmd, dates.endYmd, refreshToken])

  // El fiado del período sale siempre de la nube, al entrar a Fiados: así el número es uno solo.
  // Un período ya cerrado queda guardado en esta sesión; el abierto se vuelve a leer con Actualizar.
  useEffect(() => {
    if (section !== 'fiados' || previewOn || !storesReady || storesError || periodFiadoError) return
    const read = window.hw.getPeriodFiado
    if (!read) return
    const targets = storeId === 'all' ? stores : stores.filter(store => store.id === storeId)
    if (targets.length === 0) return
    const key = `${storeId}|${dates.startYmd}|${dates.endYmd}|${refreshToken}`
    if (periodFiadoKeyRef.current === key) return
    periodFiadoKeyRef.current = key
    const span = inclusiveCivilSpan(dates.startYmd, dates.endYmd)
    const fail = (message: string): void => {
      if (periodFiadoKeyRef.current !== key) return
      periodFiadoKeyRef.current = null
      setPeriodFiadoError(message)
      setPeriodFiadoLoading(false)
    }
    setPeriodFiadoLoading(true)
    void Promise.all(targets.map(store => read({
      storeId: store.id,
      startIso: span.startIso,
      endIso: span.endIso,
    }))).then(results => {
      if (periodFiadoKeyRef.current !== key) return
      const failed = results.find(result => !result.ok)
      if (failed && !failed.ok) {
        fail(failed.code === 'OFFLINE'
          ? 'Sin conexión: no se pudo leer el fiado del período.'
          : failed.error ?? 'No se pudo leer el fiado del período.')
        return
      }
      const rows = results.flatMap(result => (result.ok ? [result.data] : []))
      setPeriodFiado(rows.some(row => row.incomplete)
        ? { newDebt: null, collections: null, unshifted: null, incomplete: true }
        : {
            newDebt: rows.reduce((sum, row) => sum + (row.newDebt ?? 0), 0),
            collections: rows.reduce((sum, row) => sum + (row.collections ?? 0), 0),
            unshifted: rows.reduce((sum, row) => sum + (row.unshifted ?? 0), 0),
            incomplete: false,
          })
      setPeriodFiadoLoading(false)
    }).catch(() => fail('No se pudo leer el fiado del período.'))
  }, [section, previewOn, storesReady, storesError, periodFiadoError, stores, storeId, dates.startYmd, dates.endYmd, refreshToken])

  useEffect(() => {
    const read = window.hw.getPendingStoreTransfers
    if (previewOn || !storesReady || storesError || !read) {
      setPending(null)
      setPendingError(null)
      setPendingLoading(false)
      return
    }
    const span = inclusiveCivilSpan(dates.startYmd, dates.endYmd)
    let cancelled = false
    setPendingLoading(true)
    setPendingError(null)
    void read({ startIso: span.startIso, endIso: span.endIso }).then(result => {
      if (cancelled) return
      if (!result.ok) {
        setPending(null)
        setPendingError(result.error ?? 'No se pudo leer lo pendiente entre locales.')
        setPendingLoading(false)
        return
      }
      setPending(result.data)
      setPendingLoading(false)
    }).catch(() => {
      if (cancelled) return
      setPending(null)
      setPendingError('No se pudo leer lo pendiente entre locales.')
      setPendingLoading(false)
    })
    return () => { cancelled = true }
  }, [previewOn, storesReady, storesError, dates.startYmd, dates.endYmd, refreshToken])

  useEffect(() => {
    const read = window.hw.listStoreTransfers
    if (previewOn || !storesReady || storesError || !read) {
      setTransferDetail(null)
      setTransferDetailError(null)
      setTransferDetailLoading(false)
      return
    }
    const span = inclusiveCivilSpan(dates.startYmd, dates.endYmd)
    const weeks = mondayWeeksInRange(span.startIso, span.endIso)
    const currentWeekStart = mondayWeekRange(0).startIso
    const force = transferRefreshRef.current
    let cancelled = false
    setTransferDetailLoading(true)
    setTransferDetailError(null)
    void (async () => {
      const collected: StoreTransferRow[] = []
      for (const week of weeks) {
        const closed = week.startIso < currentWeekStart
        if (closed && !force && transferWeeksRef.current.has(week.startIso)) {
          collected.push(...(transferRowsRef.current.get(week.startIso) ?? []))
          continue
        }
        const result = await read({
          startIso: week.startIso,
          endIso: week.endIso,
          refresh: force || !closed,
        })
        if (cancelled) return
        if (!result.ok) {
          setTransferDetail(null)
          setTransferDetailError(result.error ?? 'No se pudo leer el detalle entre locales.')
          setTransferDetailLoading(false)
          return
        }
        transferRowsRef.current.set(week.startIso, result.data)
        if (closed) transferWeeksRef.current.add(week.startIso)
        collected.push(...result.data)
      }
      if (cancelled) return
      setTransferDetail(collected)
      setTransferDetailLoading(false)
    })().finally(() => {
      if (!cancelled) transferRefreshRef.current = false
    })
    return () => { cancelled = true }
  }, [previewOn, storesReady, storesError, dates.startYmd, dates.endYmd, refreshToken])

  // Los que más deben: de lo que ya calcula esta PC, solo al abrir Fiados.
  useEffect(() => {
    setDebtors(null)
    setDebtorsError(null)
    if (section !== 'fiados' || previewOn || !storesReady || storesError) return
    const read = window.hw.getDebts
    if (!read) return
    let cancelled = false
    void read({ storeIdFilter: storeId }).then(result => {
      if (cancelled) return
      if (!result.ok) {
        setDebtorsError(result.error ?? 'No se pudieron leer los fiados.')
        return
      }
      setDebtors(
        result.data
          .filter(owes)
          .sort((x, y) => y.balance - x.balance || x.customerName.localeCompare(y.customerName, 'es'))
          .slice(0, SUMMARY_TOP_DEBTORS)
          .map(row => ({
            key: accountKey(row),
            name: row.customerName,
            storeName: row.storeName,
            balance: row.balance,
          })),
      )
    }).catch(() => {
      if (!cancelled) setDebtorsError('No se pudieron leer los fiados.')
    })
    return () => { cancelled = true }
  }, [section, previewOn, storesReady, storesError, storeId, refreshToken])
  const storeOptions: StoreRow[] = previewPack
    ? previewPack.stores.map(store => ({ id: store.id, name: store.name }))
    : stores
  const selected = previewPack ? summaryPreviewSelection(previewPack, storeId) : null

  const shownShifts = useMemo(() => {
    const shifts = selected?.shifts ?? data?.shifts ?? []
    if (!selected) {
      return isDay ? shifts.filter(shift => onCivilDay(shift.startedAt, dates.startYmd)) : shifts
    }
    return shifts.filter(shift => ymdInRange(civilYmd(new Date(shift.startedAt)), dates.startYmd, dates.endYmd))
  }, [selected, data, isDay, dates.startYmd, dates.endYmd])

  const shownVisits = useMemo(() => {
    const visits: SummaryPreviewVisit[] | AdminSummaryResult['visits'] = selected?.visits ?? data?.visits ?? []
    if (!selected) return isDay ? visits.filter(visit => visit.ymd === dates.startYmd) : visits
    return visits
      .filter(visit => ymdInRange(visit.ymd, dates.startYmd, dates.endYmd))
      .map(visit => withPreviewPrice(visit, previewPrices))
  }, [selected, data, isDay, dates.startYmd, dates.endYmd, previewPrices])

  const shownDelantero = useMemo(() => {
    if (selected) {
      return selected.delantero
        .filter(visit => ymdInRange(visit.ymd, dates.startYmd, dates.endYmd))
        .map(visit => withPreviewPrice(visit, previewPrices))
    }
    const rows = data?.delantero ?? []
    if (isDay) return rows.filter(visit => visit.ymd === dates.startYmd)
    return rows
  }, [selected, data, isDay, dates.startYmd, dates.endYmd, previewPrices])

  const shownChicken = useMemo(() => {
    if (selected) return selected.chicken.filter(visit => ymdInRange(visit.ymd, dates.startYmd, dates.endYmd))
    const rows = data?.chicken ?? []
    if (isDay) return rows.filter(visit => visit.ymd === dates.startYmd)
    return rows
  }, [selected, data, isDay, dates.startYmd, dates.endYmd])
  const chicken = chickenTotals(shownChicken)

  const shownCebo = useMemo<SummaryCeboRow[]>(() => {
    if (!previewPack || !selected) return ceboByStore
    return previewPack.stores.flatMap(store => {
      const entries = selected.cebo.filter(entry =>
        entry.storeId === store.id && ymdInRange(entry.ymd, dates.startYmd, dates.endYmd))
      if (entries.length === 0) return []
      return [{
        storeId: store.id,
        storeName: store.name,
        seboKg: entries.reduce((sum, entry) => sum + entry.seboKg, 0),
        bonesKg: entries.reduce((sum, entry) => sum + entry.bonesKg, 0),
        entries,
      }]
    })
  }, [previewPack, selected, ceboByStore, dates.startYmd, dates.endYmd])

  const providers = useMemo(() => mediaResProviders(shownVisits), [shownVisits])
  const providerFilter = provider && providers.includes(provider) ? provider : null
  const visits = useMemo(
    () => filterMediaResProvider(shownVisits, providerFilter),
    [shownVisits, providerFilter],
  )
  const account = useMemo(() => {
    const intakes = selected
      ? [...shownVisits, ...shownDelantero].map(visit => ({
          createdAt: visit.createdAt,
          lines: [{
            costTotal: visit.cost ?? 0,
            moneyRole: visit.cost != null && visit.cost > 0 ? 'informed' as const : 'none' as const,
            mediaRes: true,
          }],
        }))
      : (data?.purchases ?? []).filter(row => !isDay || onCivilDay(row.createdAt, dates.startYmd))
    return coverageAccount({
      fichas: shownShifts.map(shift => ({
        soldTotal: shift.soldTotal,
        expenseTotal: shift.expenseTotal,
        providerExpenseTotal: shift.providerExpenseTotal ?? null,
      })),
      intakes,
    })
  }, [selected, shownVisits, shownDelantero, data, isDay, dates.startYmd, shownShifts])
  /** El precio recién guardado entra en la cuenta sin volver a leer la nube. */
  function applyPrice(lineId: string, costTotal: number): void {
    setData(current => current && {
      ...current,
      visits: current.visits.map(visit => withPiecePrice(visit, lineId, costTotal)),
      delantero: current.delantero?.map(visit => withPiecePrice(visit, lineId, costTotal)),
      purchases: current.purchases?.map(row => ({
        ...row,
        lines: row.lines.map(line => (line.id === lineId
          ? { ...line, costTotal, moneyRole: costTotal > 0 ? 'informed' as const : 'none' as const }
          : line)),
      })),
    })
  }

  // «Cargar precios» baja hasta la primera entrega sin precio: con letra grande la tabla queda abajo.
  useEffect(() => {
    if (section !== 'mercaderia' || !showMissingPrice.current) return
    showMissingPrice.current = false
    contentRef.current?.querySelector('[data-missing-price]')?.scrollIntoView?.({ block: 'center' })
  }, [section])

  async function savePrice(lineId: string, amount: number | null): Promise<string | null> {
    if (!previewOn) return savePiecePrice(lineId, amount, applyPrice)
    setPreviewPrices(current => ({ ...current, [lineId]: amount }))
    return null
  }

  const money = useMemo(() => summaryMoneyView(shownShifts), [shownShifts])
  const payment = useMemo(() => summaryPaymentBreakdown(shownShifts), [shownShifts])
  const expenseDetail = useMemo(() => {
    if (selected) return summarizeExpenses(selected.expenses, shownShifts)
    const ids = new Set(shownShifts.map(shift => shift.id))
    const storeNameByShift = new Map(shownShifts.map(shift => [shift.id, shift.storeName?.trim() ?? '']))
    const byId = new Map<string, SummaryExpenseInput>()
    for (const line of data?.expenses ?? []) {
      if (ids.has(line.shiftId)) byId.set(line.id, line)
    }
    for (const line of loadedExpenses ?? []) {
      if (!ids.has(line.shiftId)) continue
      const storeName = line.storeName?.trim()
        || storeNameByShift.get(line.shiftId)
        || byId.get(line.id)?.storeName?.trim()
        || ''
      byId.set(line.id, { ...line, storeName: storeName || null })
    }
    return summarizeExpenses([...byId.values()], shownShifts)
  }, [selected, data, shownShifts, loadedExpenses])

  const shown = summaryShownAmounts(money)
  const soldDays = useMemo(
    () => summarySoldByDay(shownShifts, dates.startYmd, dates.endYmd),
    [shownShifts, dates.startYmd, dates.endYmd],
  )
  const totals = mediaResTotals(visits)
  const fiado = selected?.fiado ?? data?.fiado ?? EMPTY_FIADO
  // Con «Datos de prueba» no hay nube: se usan los números de prueba.
  const previewCollections = previewOn && fiado.payments
    ? sumCollections(paymentsInCivilRange(fiado.payments, dates.startYmd, dates.endYmd))
    : null
  const periodIncomplete = !previewOn && periodFiado?.incomplete === true
  const shownNewDebt = previewOn
    ? summaryNewDebt(shownShifts)
    : (periodFiado && !periodFiado.incomplete ? periodFiado.newDebt : null)
  const shownCollections = previewOn
    ? (previewCollections ? previewCollections.total : null)
    : (periodFiado && !periodFiado.incomplete ? periodFiado.collections : null)
  const note = previewOn
    ? collectionNote(previewCollections?.unshifted ?? 0)
    : (periodFiado && !periodFiado.incomplete ? collectionNote(periodFiado.unshifted ?? 0) : null)
  const moneyReady = shown.vendio != null
  const showStore = storeId === 'all'
  const ready = previewOn
    ? !loading
    : !loading && !storesError && !error && data != null
  // El detalle de gastos se lee solo al entrar a Gastos, y solo los turnos que todavía no se pidieron.
  // Las semanas cerradas quedan guardadas en la PC; la actual se vuelve a leer.
  useEffect(() => {
    if (section !== 'gastos' || previewOn || !ready || expenseError) return
    const missing = shownShifts.flatMap(shift => {
      const storeId = (shift as SummaryShiftCard & { storeId?: string }).storeId ?? ''
      if (!storeId || expenseRequestedRef.current.has(shift.id)) return []
      return [{ id: shift.id, storeId, startedAt: shift.startedAt }]
    })
    if (missing.length === 0) return
    for (const shift of missing) expenseRequestedRef.current.add(shift.id)
    const generation = expenseGenerationRef.current
    setExpenseLoading(true)
    void window.hw.getSummaryExpenses({ shifts: missing }).then(result => {
      if (generation !== expenseGenerationRef.current) return
      if (!result.ok) {
        for (const shift of missing) expenseRequestedRef.current.delete(shift.id)
        setExpenseError(result.error ?? 'No se pudieron leer los gastos.')
        return
      }
      setLoadedExpenses(prev => [...(prev ?? []), ...result.data])
    }).catch(() => {
      if (generation !== expenseGenerationRef.current) return
      for (const shift of missing) expenseRequestedRef.current.delete(shift.id)
      setExpenseError('No se pudieron leer los gastos.')
    }).finally(() => {
      if (generation === expenseGenerationRef.current) setExpenseLoading(false)
    })
  }, [section, previewOn, ready, expenseError, shownShifts])

  const showHours = isDay && !previewOn
  const pendingShown = (pending?.rows ?? []).filter(row =>
    storeId === 'all' || row.fromStoreId === storeId || row.toStoreId === storeId,
  )
  const transferSpan = inclusiveCivilSpan(dates.startYmd, dates.endYmd)
  const transferShown = (transferDetail ?? []).filter(row =>
    row.occurredAt >= transferSpan.startIso
    && row.occurredAt < transferSpan.endIso
    && (storeId === 'all' || row.fromStoreId === storeId || row.toStoreId === storeId),
  ).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
  const showTransferSection = Boolean(
    pending || pendingLoading || pendingError
    || transferDetail || transferDetailLoading || transferDetailError,
  )
  const storeName = new Map(stores.map(store => [store.id, store.name]))
  const hourView = useMemo(
    () => summaryHoursView(shownShifts, showHours ? 'today' : 'average', showStore),
    [shownShifts, showHours, showStore],
  )

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Resumen"
        subtitle={caption}
        onBack={onBack}
        onLogout={onLogout}
        actions={(
          <Button variant="secondary" size="sm" onClick={() => {
            transferRefreshRef.current = true
            setRefreshToken(token => token + 1)
          }}>
            Actualizar
          </Button>
        )}
      />
      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col self-center px-6 pb-3 pt-5">
        {/* Un solo renglón: el alto queda para las secciones de abajo. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <div className="flex min-w-[calc(16rem*var(--letter))] flex-1 items-center gap-2 [&>div]:min-w-0 [&>div]:flex-1">
                <label className="shrink-0 text-xs text-muted" htmlFor="summary-store">Local</label>
                <HistoryStoreSelect
                  id="summary-store"
                  stores={storeOptions}
                  value={storeId}
                  onChange={setStoreId}
                />
              </div>
              <div className="flex min-w-[calc(20rem*var(--letter))] flex-1 items-center gap-2 [&>div]:min-w-0 [&>div]:flex-1">
                <p className="shrink-0 text-xs text-muted">Período</p>
                <SummaryPeriodPicker pick={pick} onChange={setPick} />
              </div>
            {allowPreview && (
              <label className="flex w-fit shrink-0 items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={preview}
                  onChange={event => setPreview(event.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Datos de prueba
              </label>
            )}
          </div>

          <div className="mt-5 flex min-h-0 flex-1 flex-col gap-6 lg:flex-row">
            <SummaryNav section={section} onChange={setSection} />
            <div
              role="tabpanel"
              id={`summary-panel-${section}`}
              aria-labelledby={`summary-tab-${section}`}
              aria-busy={settling || loading}
              ref={contentRef}
              className={`min-h-0 min-w-0 flex-1 overflow-y-auto transition-opacity duration-150 [scrollbar-gutter:stable] ${section === 'gastos' ? 'xl:flex xl:flex-col' : ''} ${settling ? 'opacity-60' : ''}`}
            >
          {!previewOn && storesReady && stores.length === 0 && !loading && !storesError && (
            <p className="text-sm text-ink">No hay locales.</p>
          )}
          {!previewOn && (storesError ?? error) && (
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 truncate text-sm text-danger" title={storesError ?? error ?? ''}>{storesError ?? error}</p>
              <button
                type="button"
                onClick={() => {
                  if (storesError) setStoresAttempt(attempt => attempt + 1)
                  else setRefreshToken(token => token + 1)
                }}
                className="shrink-0 text-sm text-ink underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                Reintentar
              </button>
            </div>
          )}
          {loading && !storesError && <p className="animate-pulse text-sm text-muted">Cargando…</p>}

          {ready && (
            <>
              {section === 'resumen' && (
                <SummaryGlance
                  vendio={shown.vendio}
                  gastos={shown.gastos}
                  tarjeta={shown.tarjeta}
                  mediaCount={totals.count}
                  mediaKg={totals.kg}
                  chickenCrates={chicken.crates}
                  chickenKg={chicken.grossKg}
                  account={account}
                  debtNow={fiado.debtNow}
                  pendingCount={pendingShown.length}
                  pendingIncomplete={pending?.incomplete === true}
                  pendingLoading={pendingLoading}
                  pendingError={pendingError}
                  pendingKnown={pending != null}
                  onOpenMerchandise={kind => {
                    setMerchKind(kind)
                    setSection('mercaderia')
                  }}
                  onLoadPrices={() => {
                    // Con otro proveedor elegido, las que faltan quedarían escondidas.
                    setProvider(null)
                    setMerchKind(shownVisits.some(visitMissingPrice) ? 'medias' : 'delantero')
                    setSection('mercaderia')
                    showMissingPrice.current = true
                  }}
                />
              )}
              {section === 'ventas' && (
                <SummarySalesPanel
                  showHours={showHours}
                  hourView={hourView}
                  soldDays={soldDays}
                  previewOn={previewOn}
                  efectivo={shown.efectivo}
                  tarjeta={shown.tarjeta}
                  gastos={shown.gastos}
                  digital={shown.digital}
                  sobre={shown.sobre}
                  sinMedio={shown.sinMedio}
                  payment={payment}
                  shifts={shownShifts}
                  moneyReady={moneyReady}
                />
              )}
              {section === 'gastos' && (
                <SummaryExpensesPanel
                  total={shown.gastos}
                  origin={expenseOrigin}
                  onOrigin={setExpenseOrigin}
                  loading={expenseLoading}
                  error={expenseError}
                  onRetry={() => setExpenseError(null)}
                  detail={expenseDetail}
                  showStore={showStore}
                />
              )}
              {section === 'mercaderia' && (
                <SummaryMerchandisePanel
                  kind={merchKind}
                  onKind={setMerchKind}
                  providers={providers}
                  providerFilter={providerFilter}
                  onProvider={setProvider}
                  visits={visits}
                  chicken={chicken}
                  delantero={shownDelantero}
                  chickenRows={shownChicken}
                  cebo={shownCebo}
                  showBoxes={SHOW_SUMMARY_BOXES}
                  money={money}
                  showStore={showStore}
                  showTransfers={!previewOn && showTransferSection}
                  pending={pending}
                  pendingShown={pendingShown}
                  pendingLoading={pendingLoading}
                  pendingError={pendingError}
                  transferShown={transferShown}
                  transferDetail={transferDetail}
                  transferDetailLoading={transferDetailLoading}
                  transferDetailError={transferDetailError}
                  storeName={storeName}
                  onSavePrice={savePrice}
                />
              )}
              {section === 'fiados' && (
                <SummaryFiadoPanel
                  periodLoading={!previewOn && periodFiadoLoading}
                  periodError={previewOn ? null : periodFiadoError}
                  onRetry={() => setPeriodFiadoError(null)}
                  newDebt={shownNewDebt}
                  collections={shownCollections}
                  periodIncomplete={periodIncomplete}
                  note={note}
                  debtNow={fiado.debtNow}
                  showDebtors={!previewOn}
                  debtors={debtors}
                  debtorsError={debtorsError}
                  showStoreName={storeId === 'all'}
                  onOpenDebts={onOpenDebts ? () => onOpenDebts(storeId) : undefined}
                />
              )}
            </>
          )}
            </div>
          </div>
        </div>
      </div>
  )
}
