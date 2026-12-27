import { ipcMain, net } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { eq, and, isNull, desc, count, sum, sql, ne } from 'drizzle-orm'
import { billLinesTotal, compactBillLines, isEmptyBillCount, parseBillLines } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { requestDailyBackup } from '../db/dailyBackup'
import { shifts, sales, salePayments, expenses, debtEvents, orders, users } from '../db/schema'
import { cashLeftFromClose, insertBillLines, readLastClosedHandover } from '../db/billCountStore'
import { closingCashFromParts } from '../db/shiftCloseAmounts'
import { snapshotShiftMoney } from '../db/shiftMoney'
import { SHIFT_REVISION_REASON_MAX, SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import { correctableShift, recordShiftRevision, scheduleRevisionPushes } from './shiftRevision.handler'
import { formatARS } from '../../src/lib/datetime'
import { invalidateSummaryWeek } from '../summary/summaryWeekCache'
import { getActiveSession, updateActiveShift } from '../activeSession'
import { startDaemon, stopDaemon, dismissWarning } from './inactivityDaemon'
import { getBusinessConfig } from '../businessConfig'
import { activePartialTotal, listPartialDeliveries, partialDeliveredTotal } from '../db/partialDeliveries'
import { loadCashHandoverForStore, pushUnsyncedShifts, reconcileStoreShifts } from '../licensing/shiftSync'
import type { CashHandoverSnapshot, IpcResult, ShiftInfo, ShiftSummary, StoreOpenShift } from '../../src/types/hw-api'
import { addDepositToTotals, emptyDepositTotals } from '../lib/depositPayments'
import { cashDebtCollected } from '../lib/debtCash'
import { currentCashMargin } from '../db/cashMargin'

const billLineSchema = z.object({
  denomination: z.number().int().positive(),
  quantity: z.number().int().min(0),
})

const openShiftSchema = z.object({
  shiftType: z.enum(['morning', 'evening']),
  openingCash: z.number().min(0),
  openingBillDenominations: z.array(billLineSchema).optional(),
  handoverFromShiftId: z.string().min(1).optional(),
  handoverFromCashierName: z.string().max(120).optional(),
  handoverFromClosedAt: z.string().optional(),
  handoverExpectedBills: z.array(billLineSchema).optional(),
})

const closeShiftSchema = z.object({
  /** Total del cierre (lo que queda + entrega). 0 es un monto declarado. */
  closingCash: z.number().min(0).optional(),
  /** Quedó en la caja. 0 es un dato. Si falta y hay total, se deriva y se guarda. */
  cashLeft: z.number().min(0).optional(),
  safeAmount: z.number().min(0).optional(),
  deliveredAmount: z.number().min(0).optional(),
  deliveredTo: z.string().optional(),
  notes: z.string().optional(),
  billDenominations: z.array(billLineSchema).optional(),
  confirmEmptyRegister: z.boolean().optional(),
})

const forceCloseOpenShiftSchema = z.object({
  shiftId: z.string().min(1),
})

/** Monto escrito. Omitir el campo = no se anotó. Null no es cero. */
const writtenAmountSchema = z.number().min(0)

const closeOtherShiftSchema = z.object({
  shiftId: z.string().min(1),
  cashLeft: writtenAmountSchema.optional(),
  withdrawn: writtenAmountSchema.optional(),
})

const correctShiftCloseSchema = closeOtherShiftSchema.extend({
  reason: z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(SHIFT_REVISION_REASON_MAX),
}).refine(
  data => data.cashLeft !== undefined || data.withdrawn !== undefined,
  { message: 'Falta quedó o se retiró' },
)

function closerIdentity(userId: string, displayName?: string): { closedByUserId: string; closedByName: string | null } {
  const row = getDb().select({ name: users.name }).from(users).where(eq(users.id, userId)).get()
  const fromDb = row?.name?.trim()
  const fromSession = displayName?.trim()
  return {
    closedByUserId: userId,
    closedByName: fromDb || fromSession || null,
  }
}

function isProdEnv(): boolean {
  return (process.env['APP_ENV'] ?? 'dev') === 'production'
}

function rejectMissingBillCount(
  denoms: Array<{ denomination: number; quantity: number }> | undefined,
  confirmEmpty: boolean | undefined,
): IpcResult<never> | null {
  if (!isProdEnv()) return null
  if (denoms === undefined) {
    return { ok: false, error: 'El conteo de billetes es obligatorio.', code: 'BILLS_REQUIRED' }
  }
  if (isEmptyBillCount(denoms) && confirmEmpty !== true) {
    return {
      ok: false,
      error: 'Confirmá que no queda ningún billete en caja.',
      code: 'EMPTY_BILLS_CONFIRM_REQUIRED',
    }
  }
  return null
}

const SHIFT_RECONCILE_TIMEOUT_MS = 2500

function isElectronOnline(): boolean {
  try {
    return typeof net.isOnline === 'function' ? net.isOnline() : true
  } catch {
    return true
  }
}

/** Reconcilia turnos con Firestore. Nunca bloquea el flujo local si falla o no hay red. */
async function syncShiftsSafe(filter: { storeId?: string; userId?: string }): Promise<void> {
  if (!isElectronOnline()) {
    log.info('[shift] omito reconcileStoreShifts (sin red)')
    return
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const config = getBusinessConfig()
    await Promise.race([
      reconcileStoreShifts(config.tenant_id, filter).finally(() => {
        if (timer) clearTimeout(timer)
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('reconcile timeout')), SHIFT_RECONCILE_TIMEOUT_MS)
      }),
    ])
  } catch (err) {
    log.warn('[shift] reconcileStoreShifts falló (no bloqueante)', err)
  }
}

export function registerShiftHandlers(): void {
  ipcMain.handle(IPC.GET_ACTIVE_SHIFT, async (_event): Promise<IpcResult<ShiftInfo | null>> => {
    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    await syncShiftsSafe({ storeId: session.storeId, userId: session.userId })

    try {
      const db = getDb()
      const shift = db
        .select()
        .from(shifts)
        .where(and(
          eq(shifts.storeId, session.storeId),
          eq(shifts.userId, session.userId),
          isNull(shifts.closedAt),
          eq(shifts.source, 'desktop')
        ))
        .orderBy(desc(shifts.startedAt))
        .limit(1)
        .all()[0]

      if (!shift) {
        return { ok: true, data: null }
      }

      // Sincronizar la sesión en memoria con el turno que ya estaba abierto en DB.
      // Esto cubre el caso en que el usuario hace login cuando ya hay un turno abierto
      // (no pasó por OPEN_SHIFT) y el hook de tickets necesita saber el shiftId.
      updateActiveShift(shift.id)

      // Iniciar el daemon de inactividad para el turno reanudado.
      const thresholdHours = _getInactivityThreshold()
      startDaemon(thresholdHours)

      return {
        ok: true,
        data: {
          id: shift.id,
          storeId: shift.storeId,
          userId: shift.userId,
          shiftType: shift.shiftType,
          startedAt: shift.startedAt,
          openingCash: shift.openingCash,
        },
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:get-active-shift] Error inesperado', message)
      return { ok: false, error: 'Error al consultar el turno activo.' }
    }
  })

  ipcMain.handle(IPC.OPEN_SHIFT, async (_event, payload: unknown): Promise<IpcResult<ShiftInfo>> => {
    const parsed = openShiftSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:open-shift] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    await syncShiftsSafe({ storeId: session.storeId })

    try {
      const db = getDb()

      // Verificar que no haya ningún turno abierto en este local.
      // La regla es un único turno activo por local (storeId), independientemente
      // de quién lo abrió. Si otra cajera o el admin ya tiene el turno del local
      // abierto, no se puede abrir uno nuevo hasta que ese cierre.
      const existing = db
        .select()
        .from(shifts)
        .where(and(
          eq(shifts.storeId, session.storeId),
          isNull(shifts.closedAt),
          eq(shifts.source, 'desktop')
        ))
        .orderBy(desc(shifts.startedAt))
        .limit(1)
        .all()[0]

      if (existing) {
        // Si el turno abierto pertenece al mismo usuario, retomarlo sin error.
        // Esto cubre el caso en que la PC se reinició o la sesión se cerró
        // sin cerrar el turno: la cajera puede retomar su turno directamente.
        if (existing.userId === session.userId) {
          // Resume local (misma SQLite / source=desktop). Un turno abierto en el
          // celular es otra base (DT-06) y no se retoma desde acá.
          updateActiveShift(existing.id)
          const thresholdHoursResume = _getInactivityThreshold()
          startDaemon(thresholdHoursResume)
          log.info('[ipc:open-shift] Turno propio retomado', { id: existing.id })
          return {
            ok: true,
            data: {
              id: existing.id,
              storeId: existing.storeId,
              userId: existing.userId,
              shiftType: existing.shiftType,
              startedAt: existing.startedAt,
              openingCash: existing.openingCash,
              resumed: true,
            },
          }
        }
        // Si pertenece a otra cajera, rechazar con el nombre de quien tiene el turno abierto.
        const ownerUser = db.select({ name: users.name }).from(users).where(eq(users.id, existing.userId)).get()
        const ownerName = ownerUser?.name ?? 'otra cajera'
        return {
          ok: false,
          error: `Ya hay un turno abierto en este local (${ownerName}). Pedile que cierre su turno antes de iniciar uno nuevo.`,
          code: 'SHIFT_ALREADY_OPEN',
        }
      }

      const {
        shiftType,
        openingCash,
        openingBillDenominations,
        handoverFromShiftId,
        handoverFromCashierName,
        handoverFromClosedAt,
        handoverExpectedBills,
      } = parsed.data

      // Como en el cierre: el monto escrito alcanza y el desglose es opcional.
      const openingBills = parseBillLines(openingBillDenominations ?? [])
      const expectedBills = parseBillLines(handoverExpectedBills ?? [])
      const openingCounted = openingBillDenominations !== undefined
      const id = uuidv4()
      const now = new Date().toISOString()

      db.transaction(tx => {
        const t = tx as unknown as ReturnType<typeof getDb>
        t.insert(shifts).values({
          id,
          storeId: session.storeId,
          userId: session.userId,
          shiftType,
          startedAt: now,
          openingCash,
          source: 'desktop',
          openingCounted,
          openedLocally: true,
          // Se guarda aunque no hayan contado: el Historial compara lo que dejó una con lo que encontró la otra.
          handoverFromShiftId: handoverFromShiftId ?? null,
          handoverFromCashierName: handoverFromCashierName ?? null,
          handoverFromClosedAt: handoverFromClosedAt ?? null,
        }).run()
        insertBillLines(t, id, 'opening', openingBills)
        insertBillLines(t, id, 'expected', expectedBills)
      })

      updateActiveShift(id)
      log.info('[ipc:open-shift] Turno abierto', { id, shiftType, openingCash })

      // Iniciar daemon de inactividad para el turno recién abierto.
      const thresholdHours = _getInactivityThreshold()
      startDaemon(thresholdHours)

      // Push a Firestore (outbox: syncedAt=null). Fire-and-forget.
      const config = getBusinessConfig()
      pushUnsyncedShifts(config.tenant_id).catch(err =>
        log.warn('[ipc:open-shift] push de turno falló (no bloqueante)', err)
      )

      return {
        ok: true,
        data: { id, storeId: session.storeId, userId: session.userId, shiftType, startedAt: now, openingCash },
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:open-shift] Error inesperado', message)
      return { ok: false, error: 'Error al abrir el turno.' }
    }
  })

  ipcMain.handle(IPC.GET_SHIFT_SUMMARY, (_event): IpcResult<ShiftSummary> => {
    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }
    if (!session.shiftId) {
      return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }
    }

    try {
      const db = getDb()

      const shift = db
        .select()
        .from(shifts)
        .where(eq(shifts.id, session.shiftId))
        .limit(1)
        .all()[0]

      if (!shift) {
        return { ok: false, error: 'Turno no encontrado.', code: 'NOT_FOUND' }
      }

      // Ventas confirmadas del turno
      const [salesStats] = db
        .select({
          salesCount: count(sales.id),
          totalRevenue: sum(sales.total),
        })
        .from(sales)
        .where(and(
          eq(sales.shiftId, session.shiftId),
          eq(sales.status, 'confirmed')
        ))
        .all()

      // Total cobrado en efectivo: join sales → sale_payments donde paymentMethod = 'cash'
      const [cashStats] = db
        .select({ totalCash: sum(salePayments.amount) })
        .from(salePayments)
        .innerJoin(sales, eq(salePayments.saleId, sales.id))
        .where(and(
          eq(sales.shiftId, session.shiftId),
          eq(sales.status, 'confirmed'),
          eq(salePayments.paymentMethod, 'cash')
        ))
        .all()

      // Totales por tipo de pago digital (débito / billetera / crédito)
      const digitalStats = db
        .select({ method: salePayments.paymentMethod, total: sum(salePayments.amount) })
        .from(salePayments)
        .innerJoin(sales, eq(salePayments.saleId, sales.id))
        .where(and(
          eq(sales.shiftId, session.shiftId),
          eq(sales.status, 'confirmed'),
        ))
        .groupBy(salePayments.paymentMethod)
        .all()

      const digitalByMethod: Record<string, number> = {}
      for (const row of digitalStats) {
        digitalByMethod[row.method] = Number(row.total ?? 0)
      }

      const methodRows = db
        .select({ saleId: salePayments.saleId, method: salePayments.paymentMethod })
        .from(salePayments)
        .innerJoin(sales, eq(salePayments.saleId, sales.id))
        .where(and(
          eq(sales.shiftId, session.shiftId),
          eq(sales.status, 'confirmed'),
        ))
        .all()

      const methodsBySale = new Map<string, Set<string>>()
      for (const row of methodRows) {
        const methods = methodsBySale.get(row.saleId) ?? new Set<string>()
        methods.add(row.method)
        methodsBySale.set(row.saleId, methods)
      }
      let cashSaleCount = 0
      let digitalSaleCount = 0
      let debitSaleCount = 0
      let walletSaleCount = 0
      let creditSaleCount = 0
      for (const methods of methodsBySale.values()) {
        const hasDigital = methods.has('debit') || methods.has('wallet') || methods.has('credit')
        if (methods.has('cash')) cashSaleCount += 1
        if (hasDigital) digitalSaleCount += 1
        if (methods.has('debit')) debitSaleCount += 1
        if (methods.has('wallet')) walletSaleCount += 1
        if (methods.has('credit')) creditSaleCount += 1
      }

      // Gastos y aportes del turno en un solo select (mocks encadenados de GET_SHIFT_SUMMARY).
      // kind != 'inject' (o ausente en filas viejas) = gasto; kind == 'inject' = aporte.
      const [expenseStats] = db
        .select({
          totalExpenses: sql<number>`coalesce(sum(case when ${expenses.kind} = 'inject' then 0 else ${expenses.amount} end), 0)`,
          totalInjects: sql<number>`coalesce(sum(case when ${expenses.kind} = 'inject' and coalesce(${expenses.injectReason}, '') != 'sobre_aparte' then ${expenses.amount} else 0 end), 0)`,
          sobreAparte: sql<number>`coalesce(sum(case when ${expenses.kind} = 'inject' and ${expenses.injectReason} = 'sobre_aparte' then ${expenses.amount} else 0 end), 0)`,
        })
        .from(expenses)
        // Un ingreso anulado o corregido no suma.
        .where(and(eq(expenses.shiftId, session.shiftId), isNull(expenses.voidedAt)))
        .all()

      const totalCashSales = Number(cashStats?.totalCash ?? 0)
      const totalDebitSales = digitalByMethod['debit'] ?? 0
      const totalWalletSales = digitalByMethod['wallet'] ?? 0
      const totalCreditSales = digitalByMethod['credit'] ?? 0
      const totalExpenses = Number(expenseStats?.totalExpenses ?? 0)
      const totalCashInjects = Number(expenseStats?.totalInjects ?? 0)
      const sobreAparteTotal = Number(expenseStats?.sobreAparte ?? 0)
      // A cuenta de proveedor: bajó una deuda con un proveedor. No entra en la caja.
      const totalProviderAccountSales = digitalByMethod['provider'] ?? 0

      // Señas recibidas en este turno — desglosa por medio de pago parseando depositPayments JSON
      const depositOrders = db
        .select({ depositAmount: orders.depositAmount, depositMethod: orders.depositMethod, depositPayments: orders.depositPayments })
        .from(orders)
        .where(eq(orders.depositShiftId, session.shiftId))
        .all()

      const depositTotals = emptyDepositTotals()
      let depositsCount = 0
      for (const d of depositOrders) {
        if (d.depositAmount <= 0) continue
        depositsCount++
        addDepositToTotals(d, depositTotals)
      }
      const totalCashDeposits = depositTotals.cash
      const totalDebitDeposits = depositTotals.debit
      const totalWalletDeposits = depositTotals.wallet
      const totalCreditDeposits = depositTotals.credit
      const totalDigitalDeposits = totalDebitDeposits + totalWalletDeposits + totalCreditDeposits

      // Cobranzas de fiado en efectivo de este turno (amount es negativo en el ledger)
      const cashDebtRows = db
        .select({ amount: debtEvents.amount, eventType: debtEvents.eventType, paymentMethod: debtEvents.paymentMethod })
        .from(debtEvents)
        .where(and(
          eq(debtEvents.shiftId, session.shiftId),
          eq(debtEvents.paymentMethod, 'cash'),
        ))
        .all()
      // Un cobro anulado resta lo que había sumado.
      const totalCashDebtPayments = cashDebtCollected(cashDebtRows)

      // Las entregas parciales ya salieron de la caja.
      const partialDeliveries = listPartialDeliveries(db, session.shiftId)
      const partialTotal = activePartialTotal(partialDeliveries)
      const cashInHand = shift.openingCash + totalCashSales + totalCashDeposits + totalCashDebtPayments + totalCashInjects - totalExpenses - partialTotal

      // Fiados del turno: eventos 'created' cuya venta pertenece a este turno
      const [debtStats] = db
        .select({
          debtsCount: count(debtEvents.id),
          totalDebts: sum(debtEvents.amount),
        })
        .from(debtEvents)
        .innerJoin(sales, eq(debtEvents.saleId, sales.id))
        .where(and(
          eq(sales.shiftId, session.shiftId),
          ne(sales.status, 'cancelled'),
          eq(debtEvents.eventType, 'created'),
        ))
        .all()

      return {
        ok: true,
        data: {
          shiftId: shift.id,
          shiftType: shift.shiftType,
          startedAt: shift.startedAt,
          openingCash: shift.openingCash,
          salesCount: salesStats?.salesCount ?? 0,
          totalRevenue: Number(salesStats?.totalRevenue ?? 0),
          totalCashSales,
          totalDebitSales,
          totalWalletSales,
          totalCreditSales,
          cashSaleCount,
          digitalSaleCount,
          debitSaleCount,
          walletSaleCount,
          creditSaleCount,
          totalExpenses,
          totalCashInjects,
          sobreAparteTotal,
          totalProviderAccountSales,
          partialDeliveredTotal: partialTotal,
          partialDeliveries,
          cashInHand,
          debtsCount: debtStats?.debtsCount ?? 0,
          totalDebts: Number(debtStats?.totalDebts ?? 0),
          totalCashDebtPayments,
          totalCashDeposits,
          totalDebitDeposits,
          totalWalletDeposits,
          totalCreditDeposits,
          totalDigitalDeposits,
          depositsCount,
        },
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:get-shift-summary] Error inesperado', message)
      return { ok: false, error: 'Error al obtener el resumen del turno.' }
    }
  })

  ipcMain.handle(IPC.CLOSE_SHIFT, (_event, payload: unknown): IpcResult => {
    const parsed = closeShiftSchema.safeParse(payload ?? {})
    if (!parsed.success) {
      log.error('[ipc:close-shift] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }
    if (!session.shiftId) {
      return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }
    }

    try {
      const db = getDb()
      const now = new Date().toISOString()
      const {
        closingCash,
        cashLeft: cashLeftInput,
        safeAmount,
        deliveredAmount,
        deliveredTo,
        notes,
        billDenominations: denoms,
        confirmEmptyRegister,
      } = parsed.data

      const isArqueoClose = denoms !== undefined
        || confirmEmptyRegister === true
        || closingCash !== undefined
        || cashLeftInput !== undefined
        || deliveredAmount !== undefined
        || safeAmount !== undefined
        || Boolean(deliveredTo)
        || Boolean(notes)

      const hasDeclaredCash = closingCash !== undefined || cashLeftInput !== undefined
      const declaredLeft = cashLeftInput !== undefined
        ? cashLeftInput
        : cashLeftFromClose(closingCash, deliveredAmount)

      // Con monto declarado (incluido 0) el desglose no es obligatorio.
      // Sin monto, el cierre de arqueo en producción sigue pidiendo conteo.
      if (isArqueoClose && !hasDeclaredCash) {
        const countError = rejectMissingBillCount(denoms, confirmEmptyRegister)
        if (countError) return countError
      }

      const closingBills = parseBillLines(denoms ?? [])
      const billsMatchDeclared = hasDeclaredCash
        && denoms !== undefined
        && closingBills.length > 0
        && declaredLeft !== null
        && billLinesTotal(closingBills) === declaredLeft
      const closingCounted = hasDeclaredCash
        ? billsMatchDeclared
        : denoms !== undefined || confirmEmptyRegister === true

      // Las entregas parciales se suman a lo entregado y al efectivo al cerrar:
      // la ficha queda igual que si se hubiera entregado todo junto al final.
      const partials = partialDeliveredTotal(db, session.shiftId)
      const storedClosingCash = closingCash !== undefined ? closingCash + partials : null
      const storedDelivered = deliveredAmount !== undefined || partials > 0
        ? (deliveredAmount ?? 0) + partials
        : null

      db.transaction(tx => {
        const t = tx as unknown as ReturnType<typeof getDb>
        t.update(shifts)
          .set({
            closedAt: now,
            closingCash: storedClosingCash,
            cashLeft: declaredLeft,
            cashMargin: currentCashMargin(t),
            safeAmount: safeAmount ?? null,
            deliveredAmount: storedDelivered,
            deliveredTo: deliveredTo ?? null,
            notes: notes ?? null,
            closingCounted,
            // Marcar para re-push: el turno pudo haberse sincronizado al abrir.
            syncedAt: null,
          })
          .where(eq(shifts.id, session.shiftId!))
          .run()

        if (closingCounted) {
          insertBillLines(t, session.shiftId!, 'closing', compactBillLines(closingBills))
        }
      })

      const closedShiftId = session.shiftId
      updateActiveShift(null)
      stopDaemon()

      sealClosedShiftMoney(db, closedShiftId, now)

      // Push a Firestore con datos de cierre. Fire-and-forget.
      const config = getBusinessConfig()
      pushUnsyncedShifts(config.tenant_id).catch(err =>
        log.warn('[ipc:close-shift] push de turno falló (no bloqueante)', err)
      )

      log.info('[ipc:close-shift] Turno cerrado', {
        shiftId: closedShiftId,
        closingCash,
        auto: closingCash === undefined,
      })
      void requestDailyBackup('shift-closed')

      return { ok: true, data: undefined }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:close-shift] Error inesperado', message)
      return { ok: false, error: 'Error al cerrar el turno.' }
    }
  })

  ipcMain.handle(IPC.DISMISS_INACTIVITY_WARNING, (): IpcResult => {
    dismissWarning()
    return { ok: true, data: undefined }
  })

  // Retorna el turno abierto del local actual (cualquier usuario), o null si no hay ninguno.
  // Usado por el renderer para pre-verificar el estado del local antes de mostrar el formulario
  // de apertura de turno (evita el parpadeo de carga al hacer click en "Abrir turno").
  ipcMain.handle(IPC.GET_STORE_OPEN_SHIFT, async (_event): Promise<IpcResult<StoreOpenShift | null>> => {
    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    await syncShiftsSafe({ storeId: session.storeId })

    try {
      const db = getDb()
      const shift = db
        .select({ id: shifts.id, userId: shifts.userId, shiftType: shifts.shiftType, startedAt: shifts.startedAt })
        .from(shifts)
        .where(and(
          eq(shifts.storeId, session.storeId),
          isNull(shifts.closedAt),
          eq(shifts.source, 'desktop')
        ))
        .orderBy(desc(shifts.startedAt))
        .limit(1)
        .all()[0]

      if (!shift) return { ok: true, data: null }

      const ownerUser = db.select({ name: users.name }).from(users).where(eq(users.id, shift.userId)).get()
      const userName = ownerUser?.name ?? shift.userId

      return { ok: true, data: { userId: shift.userId, shiftId: shift.id, userName, shiftType: shift.shiftType, startedAt: shift.startedAt } }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:get-store-open-shift] Error inesperado', message)
      return { ok: false, error: 'Error al consultar el turno del local.' }
    }
  })

  ipcMain.handle(IPC.GET_CASH_HANDOVER, async (_event): Promise<IpcResult<CashHandoverSnapshot | null>> => {
    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    await syncShiftsSafe({ storeId: session.storeId })

    try {
      const config = getBusinessConfig()
      const data = await loadCashHandoverForStore(config.tenant_id, session.storeId)
      return { ok: true, data }
    } catch (err) {
      log.warn('[ipc:get-cash-handover] Firestore no disponible; se usa SQLite', err)
      try {
        const data = readLastClosedHandover(getDb(), session.storeId)
        return { ok: true, data }
      } catch (localErr) {
        const message = localErr instanceof Error ? localErr.message : String(localErr)
        log.error('[ipc:get-cash-handover] Error inesperado', message)
        return { ok: false, error: 'Error al consultar el cambio en caja.' }
      }
    }
  })

  // Retorna el turno abierto del usuario en sesión (cualquier local), o null si no hay ninguno.
  // Usado al post-login para detectar si la cajera tiene un turno sin cerrar y reanudarla
  // directamente, salteando el store picker y la pantalla de apertura de turno.
  ipcMain.handle(IPC.GET_USER_OPEN_SHIFT, async (_event): Promise<IpcResult<{ shiftId: string; storeId: string; shiftType: string; openingCash: number } | null>> => {
    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    await syncShiftsSafe({ userId: session.userId })

    try {
      const db = getDb()
      const shift = db
        .select()
        .from(shifts)
        .where(and(
          eq(shifts.userId, session.userId),
          isNull(shifts.closedAt),
          eq(shifts.source, 'desktop')
        ))
        .orderBy(desc(shifts.startedAt))
        .limit(1)
        .all()[0]

      if (!shift) return { ok: true, data: null }
      return {
        ok: true,
        data: {
          shiftId: shift.id,
          storeId: shift.storeId,
          shiftType: shift.shiftType,
          openingCash: shift.openingCash,
        },
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:get-user-open-shift] Error inesperado', message)
      return { ok: false, error: 'Error al consultar el turno del usuario.' }
    }
  })

  // Cierra un turno abierto ajeno (o propio) sin pasar por el arqueo.
  // Solo admin: desbloquea el local cuando el turno quedó colgado en esta u otra PC.
  ipcMain.handle(IPC.FORCE_CLOSE_OPEN_SHIFT, async (_event, payload: unknown): Promise<IpcResult> => {
    const parsed = forceCloseOpenShiftSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:force-close-open-shift] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede cerrar un turno ajeno.', code: 'FORBIDDEN' }
    }

    try {
      const db = getDb()
      const { shiftId } = parsed.data
      const shift = db.select().from(shifts).where(eq(shifts.id, shiftId)).get()
      if (!shift) {
        return { ok: false, error: 'Turno no encontrado.', code: 'NOT_FOUND' }
      }
      if (shift.closedAt) {
        return { ok: true, data: undefined }
      }

      const now = new Date().toISOString()
      const closer = closerIdentity(session.userId)
      const partials = partialDeliveredTotal(db, shiftId)
      db.update(shifts)
        .set({
          closedAt: now,
          ...(partials > 0 ? { deliveredAmount: partials } : {}),
          notes: shift.notes ?? 'Cerrado por un jefe',
          cashMargin: currentCashMargin(db),
          closedByUserId: closer.closedByUserId,
          closedByName: closer.closedByName,
          syncedAt: null,
        })
        .where(eq(shifts.id, shiftId))
        .run()

      if (session.shiftId === shiftId) {
        updateActiveShift(null)
        stopDaemon()
      }

      sealClosedShiftMoney(db, shiftId, now)

      void requestDailyBackup('shift-closed')
      const config = getBusinessConfig()
      await pushUnsyncedShifts(config.tenant_id)

      log.info('[ipc:force-close-open-shift] Turno cerrado por admin', {
        shiftId,
        previousUserId: shift.userId,
        by: session.userId,
      })
      return { ok: true, data: undefined }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:force-close-open-shift] Error inesperado', message)
      return { ok: false, error: 'Error al cerrar el turno.' }
    }
  })

  // Cierra un turno abierto que no es el de esta sesión: la cajera que llega
  // o un admin. Solo escribe el cierre. «Quedó» y «se retiró» son opcionales
  // e independientes. Vacío no es cero.
  ipcMain.handle(IPC.CLOSE_OTHER_SHIFT, async (_event, payload: unknown): Promise<IpcResult> => {
    const parsed = closeOtherShiftSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:close-other-shift] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    try {
      const db = getDb()
      const { shiftId, cashLeft: cashLeftInput, withdrawn: withdrawnInput } = parsed.data
      const shift = db.select().from(shifts).where(eq(shifts.id, shiftId)).get()
      if (!shift) {
        return { ok: false, error: 'Turno no encontrado.', code: 'NOT_FOUND' }
      }
      if (session.role !== 'admin' && shift.storeId !== session.storeId) {
        return { ok: false, error: 'Ese turno es de otro local.', code: 'WRONG_STORE' }
      }
      if (shift.closedAt) {
        return { ok: false, error: 'Ese turno ya está cerrado.', code: 'ALREADY_CLOSED' }
      }

      const cashLeft = cashLeftInput ?? null
      // «Se retiró» es lo del cierre; las entregas parciales del turno se suman.
      const partials = partialDeliveredTotal(db, shiftId)
      const withdrawn = withdrawnInput !== undefined || partials > 0 ? (withdrawnInput ?? 0) + partials : null
      const now = new Date().toISOString()
      const closer = closerIdentity(session.userId, session.displayName)
      const money = snapshotShiftMoney(db, shift, now)

      db.update(shifts)
        .set({
          closedAt: now,
          cashLeft,
          deliveredAmount: withdrawn,
          closingCash: closingCashFromParts(cashLeft, withdrawn),
          closedByUserId: closer.closedByUserId,
          closedByName: closer.closedByName,
          cashMargin: currentCashMargin(db),
          syncedAt: null,
          ...(money ?? {}),
        })
        .where(eq(shifts.id, shiftId))
        .run()

      if (session.shiftId === shiftId) {
        updateActiveShift(null)
        stopDaemon()
      }

      void requestDailyBackup('shift-closed')
      const config = getBusinessConfig()
      await pushUnsyncedShifts(config.tenant_id)

      log.info('[ipc:close-other-shift] Turno ajeno cerrado', {
        shiftId,
        previousUserId: shift.userId,
        by: session.userId,
        cashLeft,
        withdrawn,
      })
      return { ok: true, data: undefined }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:close-other-shift] Error inesperado', message)
      return { ok: false, error: 'Error al cerrar el turno.' }
    }
  })

  // Completa o corrige «quedó» y «se retiró» de un turno ya cerrado.
  // No cambia el efectivo inicial de un turno que se abrió después, ni quién cerró.
  ipcMain.handle(IPC.CORRECT_SHIFT_CLOSE, async (_event, payload: unknown): Promise<IpcResult> => {
    const parsed = correctShiftCloseSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:correct-shift-close] Payload inválido', parsed.error)
      const missingReason = parsed.error.issues.some(issue => issue.path[0] === 'reason')
      return missingReason
        ? { ok: false, error: 'Escribí el motivo de la corrección.', code: 'REASON_REQUIRED' }
        : { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }

    try {
      const db = getDb()
      const { shiftId, cashLeft: cashLeftInput, withdrawn: withdrawnInput, reason } = parsed.data
      const shift = db.select().from(shifts).where(eq(shifts.id, shiftId)).get()
      if (!shift) {
        return { ok: false, error: 'Turno no encontrado.', code: 'NOT_FOUND' }
      }
      if (!shift.closedAt) {
        return { ok: false, error: 'Ese turno sigue abierto.', code: 'SHIFT_OPEN' }
      }
      // El admin corrige cualquier cierre; la cajera, los de esta semana y la anterior.
      if (session.role !== 'admin') {
        const found = correctableShift(db, shiftId)
        if (!found.ok) return found
      }

      const cashLeft = cashLeftInput !== undefined ? cashLeftInput : shift.cashLeft
      const withdrawn = withdrawnInput !== undefined ? withdrawnInput : shift.deliveredAmount
      const closeText = (left: number | null, out: number | null): string =>
        `Quedó ${left == null ? 'sin anotar' : formatARS(left)} · Se retiró ${out == null ? 'sin anotar' : formatARS(out)}`
      const at = new Date().toISOString()
      db.transaction(tx => {
        tx.update(shifts)
          .set({
            cashLeft,
            deliveredAmount: withdrawn,
            closingCash: closingCashFromParts(cashLeft, withdrawn),
            syncedAt: null,
          })
          .where(eq(shifts.id, shiftId))
          .run()
        recordShiftRevision(tx, {
          shift,
          kind: 'close',
          reason,
          beforeText: closeText(shift.cashLeft, shift.deliveredAmount),
          afterText: closeText(cashLeft ?? null, withdrawn ?? null),
          refId: null,
          session,
          at,
          // Quedó y se retiró no son plata de la ficha: el Resumen los lee del turno.
          moneyBefore: null,
        })
      })
      scheduleRevisionPushes()

      invalidateSummaryWeek(db, shift.storeId, shift.startedAt)

      const config = getBusinessConfig()
      await pushUnsyncedShifts(config.tenant_id)

      log.info('[ipc:correct-shift-close] Montos de cierre corregidos', {
        shiftId,
        by: session.userId,
        cashLeft,
        withdrawn,
      })
      return { ok: true, data: undefined }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:correct-shift-close] Error inesperado', message)
      return { ok: false, error: 'Error al corregir el cierre.' }
    }
  })
}

/**
 * Anota la ficha desde SQLite después de que el cierre ya quedó escrito
 * y antes de subirlo. Si esta PC no tiene el libro, no inventa ceros.
 * Un error acá no deshace el cierre.
 */
function sealClosedShiftMoney(
  db: ReturnType<typeof getDb>,
  shiftId: string,
  at: string,
): void {
  try {
    const shift = db.select().from(shifts).where(eq(shifts.id, shiftId)).get()
    if (!shift) return
    const money = snapshotShiftMoney(db, shift, at)
    if (!money) return
    db.update(shifts)
      .set({ ...money, syncedAt: null })
      .where(eq(shifts.id, shiftId))
      .run()
  } catch (err) {
    log.error('[shift] No se pudo sellar la ficha de plata', { shiftId, err })
  }
}

function _getInactivityThreshold(): number {
  try {
    return getBusinessConfig().inactivityThresholdHours ?? 2
  } catch {
    return 2
  }
}
