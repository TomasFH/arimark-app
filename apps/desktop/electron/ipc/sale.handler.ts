import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { eq, and, desc, gt, inArray, isNull, ne } from 'drizzle-orm'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { buildCurrentPriceMap } from '../db/currentPrices'
import { sales, saleItems, salePayments, orders, products, stores, shifts, debtEvents, customers, providers, providerDebtEvents } from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getDeviceHint } from '../lib/deviceHint'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { getBusinessConfig } from '../businessConfig'
import { pushUnsyncedSales } from '../licensing/saleSync'
import { pushUnsyncedCustomerDebtOps } from '../licensing/customerDebtSync'
import { pushUnsyncedOrders } from '../licensing/orderSync'
import { pushUnsyncedDebtEvents } from '../licensing/providerSync'
import { notifySaleOccurred } from './inactivityDaemon'
import { digitalAmountFromDeposit } from '../lib/depositPayments'
import {
  normalizeCashDiscountRule,
  parseSaleTickets,
  parseCashDiscountSchedule,
  quoteCashDiscount,
  remainderIncludesCash,
  resolveCashDiscountRule,
  saleSurchargeAmount,
  saleTotalFromQuote,
  salePriceFlag,
  weekdayInTimeZone,
} from '@carniceria/shared'
import type { IpcResult, SaleResult, ShiftSaleRow } from '../../src/types/hw-api'
import { PROVIDER_ACCOUNT_SALE_NOTE, PROVIDER_ACCOUNT_VOID_NOTE } from '../../src/lib/providerLedgerNotes'

// ---------------------------------------------------------------------------
// Schemas de validación
// ---------------------------------------------------------------------------

const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().positive(),
  unitPrice: z.number().positive(),
  subtotal: z.number().positive(),
  /** De dónde salió el precio. Lo informa la caja; la marca la calcula este proceso. */
  priceOrigin: z.enum(['typed', 'order', 'ticket']).optional(),
  /** De qué balanza vino, o si se escribió o es del botón de bolsas. */
  scaleSource: z.enum(['kretz', 'systel', 'typed', 'bag_button', 'order']).optional(),
  /** Ticket de la venta en el que quedó (1, 2…). Sin dato = en ninguno. */
  ticketNo: z.number().int().min(1).max(99).optional(),
})

/** Un total de ticket escaneado al cobrar. Ver `SaleTicketRecord` en shared. */
const saleTicketSchema = z.object({
  ticketNo: z.number().int().min(1).max(99),
  brand: z.enum(['kretz', 'systel']),
  code: z.string().regex(/^\d{13}$/),
  amount: z.number().int().min(0).max(99_999_999),
  articles: z.number().int().min(0).max(99).nullable(),
  linesSum: z.number().int().min(0),
  status: z.enum(['exact', 'rounding', 'mismatch']),
  splitByApp: z.boolean(),
})

const salePaymentSchema = z.object({
  paymentMethod: z.enum(['cash', 'debit', 'wallet', 'credit', 'provider']),
  amount: z.number().positive(),
  installments: z.number().int().positive().optional(),
  /** Solo `provider`: el proveedor cuya deuda baja con esta venta. */
  providerId: z.string().min(1).max(128).optional(),
}).refine(p => p.paymentMethod !== 'provider' || !!p.providerId, {
  message: 'Elegí el proveedor.',
  path: ['providerId'],
})


const createSaleSchema = z
  .object({
    items: z.array(saleItemSchema).min(1),
    // isDebt=true: pagos pueden estar vacíos (la deuda se registra vía createDebt)
    payments: z.array(salePaymentSchema).min(0),
    customerId: z.string().optional(),
    isDebt: z.boolean().optional(),
    manualEntry: z.boolean().optional(),
    notes: z.string().optional(),
    /** Si se pasa, marca el pedido como entregado al confirmar la venta */
    orderId: z.string().uuid().optional(),
    /**
     * Seña pagada al anotar el pedido. Los pagos cubren ítems − seña.
     * sale.total es lo que valió la venta, con la seña adentro.
     * En un fiado, la deuda resta la seña (createDebt con orderId).
     */
    depositCredit: z.number().min(0).optional(),
    /** Solo esta venta. No escribe la regla del local. */
    discountPercent: z.number().int().min(0).max(100).optional(),
    /** Tilde de descuento excepcional: aplica el % aunque no haya mínimo ni efectivo. */
    discountException: z.boolean().optional(),
    /**
     * Recargo de esta venta, en %. Va en cualquier medio, fiado o proveedor.
     * Nunca junto con un descuento: con recargo no se descuenta nada.
     */
    surchargePercent: z.number().int().min(1).max(100).optional(),
    /** Totales de ticket escaneados. Cada línea con `ticketNo` tiene que apuntar a uno. */
    tickets: z.array(saleTicketSchema).max(30).optional(),
  })
  .refine(
    data => {
      const numbers = new Set((data.tickets ?? []).map(t => t.ticketNo))
      if (numbers.size !== (data.tickets ?? []).length) return false
      return data.items.every(item => item.ticketNo == null || numbers.has(item.ticketNo))
    },
    { message: 'Los tickets de la venta no coinciden con sus productos.' },
  )
  .refine(
    data => data.surchargePercent === undefined || (data.discountException !== true && !data.discountPercent),
    { message: 'Recargo o descuento: los dos juntos no.' },
  )
  .refine(
    data => {
      // En ventas fiado el pago es diferido: no se valida la suma
      if (data.isDebt) return true
      const itemTotal = Math.round(data.items.reduce((sum, i) => sum + i.subtotal, 0))
      const credit = Math.round(data.depositCredit ?? 0)
      const surcharge = saleSurchargeAmount({ itemTotal, depositAmount: credit, percent: data.surchargePercent ?? 0 })
      const net = itemTotal - credit + surcharge
      if (net === 0) return data.payments.length === 0
      // Con descuento, la seña puede cubrir todo: el handler valida que no falte nada.
      if (data.payments.length === 0) return credit > 0
      const paymentTotal = Math.round(data.payments.reduce((sum, p) => sum + p.amount, 0))
      // El descuento solo puede bajar el neto; el handler valida el monto exacto.
      return paymentTotal > 0 && paymentTotal <= net + 0.5
    },
    { message: 'La suma de pagos no coincide con el total de la venta.' }
  )

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export function registerSaleHandlers(): void {
  ipcMain.handle(IPC.CREATE_SALE, async (_event, payload: unknown): Promise<IpcResult<SaleResult>> => {
    const parsed = createSaleSchema.safeParse(payload)
    if (!parsed.success) {
      const msg = parsed.error.errors[0]?.message ?? 'Payload inválido'
      log.error('[ipc:create-sale] Payload inválido', parsed.error)
      return { ok: false, error: msg, code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) {
      return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    }
    if (!session.shiftId) {
      return {
        ok: false,
        error: 'No hay turno activo. Abrir un turno antes de registrar ventas.',
        code: 'NO_SHIFT',
      }
    }

    const {
      items,
      payments,
      customerId,
      isDebt,
      manualEntry,
      notes,
      orderId,
      depositCredit,
      discountPercent: saleDiscountPercent,
      discountException: saleDiscountException,
      surchargePercent: saleSurchargePercent,
      tickets,
    } = parsed.data
    const itemTotal = Math.round(items.reduce((sum, i) => sum + i.subtotal, 0) * 100) / 100
    const depositAmount = Math.round(depositCredit ?? 0)
    const db = getDb()

    // A cuenta de proveedor: una sola forma de pago por venta, sin fiado.
    const providerPayments = payments.filter(p => p.paymentMethod === 'provider')
    let accountProvider: { id: string; name: string } | null = null
    if (providerPayments.length > 0) {
      if (providerPayments.length > 1 || isDebt) {
        return { ok: false, error: 'A cuenta de proveedor va solo, sin fiado ni otro proveedor.', code: 'INVALID_PAYLOAD' }
      }
      const found = db.select({ id: providers.id, name: providers.name }).from(providers)
        .where(eq(providers.id, providerPayments[0]!.providerId!)).get()
      if (!found) return { ok: false, error: 'Proveedor no encontrado.', code: 'PROVIDER_NOT_FOUND' }
      accountProvider = found
    }

    try {
      const ids = [...new Set(items.map(item => item.productId))]
      const found = db
        .select({ id: products.id })
        .from(products)
        .where(inArray(products.id, ids))
        .all()
      const foundIds = new Set(found.map(row => row.id))
      const missing = ids.filter(id => !foundIds.has(id))
      if (missing.length > 0) {
        log.error('[ipc:create-sale] Producto fuera del catálogo', {
          missing,
          found: [...foundIds],
        })
        return {
          ok: false,
          error: 'Hay un ítem sin producto del catálogo. Asignalo antes de cobrar.',
          code: 'PRODUCT_NOT_FOUND',
        }
      }
    } catch (err) {
      log.error('[ipc:create-sale] No se pudo verificar el catálogo', err)
      return { ok: false, error: 'No se pudo verificar el catálogo.', code: 'DB_ERROR' }
    }

    let rule = normalizeCashDiscountRule(0, 0)
    let depositDigitalAmount = 0
    try {
      const storeRow = db
        .select({
          cashDiscountMinAmount: stores.cashDiscountMinAmount,
          cashDiscountPercent: stores.cashDiscountPercent,
          cashDiscountSchedule: stores.cashDiscountSchedule,
        })
        .from(stores)
        .where(eq(stores.id, session.storeId))
        .get()
      const shiftRow = db
        .select({ shiftType: shifts.shiftType })
        .from(shifts)
        .where(eq(shifts.id, session.shiftId))
        .get()
      rule = resolveCashDiscountRule({
        fallback: normalizeCashDiscountRule(
          storeRow?.cashDiscountMinAmount,
          storeRow?.cashDiscountPercent,
        ),
        schedule: parseCashDiscountSchedule(storeRow?.cashDiscountSchedule),
        weekday: weekdayInTimeZone(),
        shiftType: shiftRow?.shiftType ?? 'morning',
      })
      if (depositAmount > 0 && orderId) {
        const orderRow = db
          .select({
            depositAmount: orders.depositAmount,
            depositMethod: orders.depositMethod,
            depositPayments: orders.depositPayments,
          })
          .from(orders)
          .where(eq(orders.id, orderId))
          .get()
        if (orderRow) {
          depositDigitalAmount = digitalAmountFromDeposit(orderRow)
        } else {
          depositDigitalAmount = depositAmount
        }
      }
    } catch (err) {
      log.error('[ipc:create-sale] No se pudo leer local/seña para descuento', err)
    }

    if (saleDiscountPercent !== undefined) {
      rule = normalizeCashDiscountRule(rule.minAmount, saleDiscountPercent)
    }
    // Con recargo no hay descuento: es una cosa o la otra.
    if (saleSurchargePercent !== undefined) {
      rule = normalizeCashDiscountRule(rule.minAmount, 0)
    }
    const surchargeAmount = saleSurchargeAmount({
      itemTotal,
      depositAmount,
      percent: saleSurchargePercent ?? 0,
    })
    const surchargePercent = surchargeAmount > 0 ? saleSurchargePercent ?? 0 : 0

    const discountException = saleDiscountException === true && isDebt !== true && surchargeAmount === 0
    const cashPaid = payments
      .filter(p => p.paymentMethod === 'cash')
      .reduce((sum, p) => sum + p.amount, 0)
    const digitalPaid = payments
      .filter(p => p.paymentMethod !== 'cash')
      .reduce((sum, p) => sum + p.amount, 0)
    const quote = quoteCashDiscount({
      rule,
      itemTotal,
      isDebt: isDebt === true,
      depositAmount,
      depositDigitalAmount,
      // Sin pagos, la seña cubrió todo: cuenta igual que pagar el resto en efectivo.
      remainderIncludesCash: payments.length === 0 || remainderIncludesCash(payments),
      cashAmount: digitalPaid > 0 ? cashPaid : undefined,
      force: discountException,
    })

    const amountDue = quote.amountDue + surchargeAmount
    if (!isDebt) {
      const paymentTotal = Math.round(payments.reduce((sum, p) => sum + p.amount, 0))
      if (amountDue === 0) {
        if (payments.length !== 0) {
          return { ok: false, error: 'La suma de pagos no coincide con el total de la venta.', code: 'INVALID_PAYLOAD' }
        }
      } else if (Math.abs(paymentTotal - amountDue) >= 0.5) {
        return { ok: false, error: 'La suma de pagos no coincide con el total de la venta.', code: 'INVALID_PAYLOAD' }
      }
    }

    // La seña va adentro del total: es parte de lo que valió la venta.
    // El recargo va adentro del total, también en el fiado: la deuda lo incluye.
    const total = (isDebt
      ? itemTotal
      : saleTotalFromQuote(quote, itemTotal)) + surchargeAmount
    // Fiado de un pedido: si la seña ya cubre todo, no queda nada para fiar.
    if (isDebt && itemTotal - depositAmount <= 0) {
      return { ok: false, error: 'La seña ya cubre todo el pedido: no queda nada para fiar.', code: 'NOTHING_TO_FIAR' }
    }
    const discountAmount = quote.eligible ? quote.discountAmount : 0
    const discountPercent = quote.eligible ? quote.discountPercent : 0
    const saleId = uuidv4()
    const now = new Date().toISOString()

    // La cajera que registra la venta manual queda asentada como responsable.
    const manualApprovedBy: string | null = manualEntry ? session.userId : null
    const manualApprovedAt: string | null = manualEntry ? now : null

    // Precio de lista de cada producto en este local, al momento de cobrar.
    // Lo compara este proceso, no la caja: la marca no depende de la pantalla.
    let listPrices = new Map<string, number>()
    try {
      listPrices = buildCurrentPriceMap(db, session.storeId, now)
    } catch (err) {
      log.error('[ipc:create-sale] No se pudo leer la lista de precios', err)
    }

    // -------------------------------------------------------------------------
    // Fase 1: Transacción SQLite — crear venta + ítems
    // -------------------------------------------------------------------------
    try {
      db.transaction(tx => {
        tx.insert(sales)
          .values({
            id: saleId,
            storeId: session.storeId,
            shiftId: session.shiftId!,
            customerId: customerId ?? null,
            total,
            isDebt: isDebt ?? false,
            status: 'in_progress',
            manualEntry: manualEntry ?? false,
            manualApprovedBy,
            manualApprovedAt,
            notes: notes ?? null,
            discountAmount,
            discountPercent,
            discountException,
            surchargeAmount,
            surchargePercent,
            ticketsJson: tickets && tickets.length > 0 ? JSON.stringify(tickets) : null,
            createdAt: now,
            createdBy: session.userId,
          })
          .run()

        for (const item of items) {
          tx.insert(saleItems)
            .values({
              id: uuidv4(),
              saleId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              subtotal: item.subtotal,
              notes: null,
              listPrice: listPrices.get(item.productId) ?? null,
              priceFlag: salePriceFlag(listPrices.get(item.productId), item.quantity, item.subtotal),
              priceOrigin: item.priceOrigin ?? null,
              scaleSource: item.scaleSource ?? null,
              ticketNo: item.ticketNo ?? null,
            })
            .run()
        }
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:create-sale] Error en transacción inicial', message)
      return { ok: false, error: 'Error al guardar la venta. Intentar nuevamente.', code: 'DB_ERROR' }
    }

    // -------------------------------------------------------------------------
    // Fase 2: Confirmar venta + insertar pagos
    // -------------------------------------------------------------------------
    try {
      const confirmAt = new Date().toISOString()
      db.transaction(tx => {
        tx.update(sales)
          .set({ status: 'confirmed' })
          .where(eq(sales.id, saleId))
          .run()

        for (const payment of payments) {
          tx.insert(salePayments)
            .values({
              id: uuidv4(),
              saleId,
              paymentMethod: payment.paymentMethod,
              amount: payment.amount,
              installments: payment.installments ?? null,
              providerId: payment.paymentMethod === 'provider' ? payment.providerId ?? null : null,
              createdAt: confirmAt,
              createdBy: session.userId,
            })
            .run()
          // La mercadería que se lleva el proveedor baja lo que se le debe en este local.
          if (payment.paymentMethod === 'provider' && accountProvider) {
            tx.insert(providerDebtEvents).values({
              id: uuidv4(),
              storeId: session.storeId,
              providerId: accountProvider.id,
              provider: accountProvider.name,
              type: 'payment',
              amount: payment.amount,
              saleId,
              shiftId: session.shiftId!,
              createdAt: confirmAt,
              createdBy: session.userId,
              notes: PROVIDER_ACCOUNT_SALE_NOTE,
              syncedAt: null,
            }).run()
          }
        }

        // Si hay un pedido asociado, marcarlo como entregado en la misma transacción
        if (orderId) {
          tx.update(orders)
            .set({ status: 'delivered', updatedAt: confirmAt, updatedBy: session.userId, syncedAt: null })
            .where(eq(orders.id, orderId))
            .run()
        }
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:create-sale] Error al confirmar venta', message)
      _discardSale(db, saleId)
      return {
        ok: false,
        error: 'No se pudo confirmar la venta. Intentar nuevamente.',
        code: 'DB_ERROR',
      }
    }

    log.info('[ipc:create-sale] Venta confirmada', { saleId, total, payments: payments.length, orderId })
    if (accountProvider) {
      pushUnsyncedDebtEvents(getBusinessConfig().tenant_id).catch(err =>
        log.warn('[ipc:create-sale] pushUnsyncedDebtEvents falló', err),
      )
    }
    notifySaleOccurred()

    // Push a Firestore (outbox: syncedAt=null). Fire-and-forget.
    const config = getBusinessConfig()
    pushUnsyncedSales(config.tenant_id).catch(err =>
      log.warn('[ipc:create-sale] push de venta falló (no bloqueante)', err)
    )
    if (orderId) {
      pushUnsyncedOrders(config.tenant_id).catch(err =>
        log.warn('[ipc:create-sale] pushUnsyncedOrders falló (no bloqueante)', err)
      )
    }

    return { ok: true, data: { saleId, total } }
  })

  // -------------------------------------------------------------------------
  // Listado de ventas del turno activo (vista en vivo tipo cuaderno)
  // -------------------------------------------------------------------------
  ipcMain.handle(IPC.GET_SHIFT_SALES, (_event): IpcResult<ShiftSaleRow[]> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }

    try {
      const db = getDb()

      const saleRows = db
        .select({
          id: sales.id,
          total: sales.total,
          status: sales.status,
          isDebt: sales.isDebt,
          manualEntry: sales.manualEntry,
          discountException: sales.discountException,
          discountPercent: sales.discountPercent,
          discountAmount: sales.discountAmount,
          surchargeAmount: sales.surchargeAmount,
          surchargePercent: sales.surchargePercent,
          notes: sales.notes,
          ticketsJson: sales.ticketsJson,
          createdAt: sales.createdAt,
          customerName: customers.name,
        })
        .from(sales)
        .leftJoin(customers, eq(sales.customerId, customers.id))
        .where(and(
          eq(sales.shiftId, session.shiftId),
          ne(sales.status, 'in_progress'),
          ne(sales.status, 'discarded'),
        ))
        .orderBy(desc(sales.createdAt))
        .all()

      if (saleRows.length === 0) return { ok: true, data: [] }

      const saleIds = saleRows.map(s => s.id)

      // Ítems de todas las ventas (join con products para el nombre y unidad)
      const itemRows = db
        .select({
          saleId: saleItems.saleId,
          productName: products.name,
          unit: products.unit,
          quantity: saleItems.quantity,
          unitPrice: saleItems.unitPrice,
          subtotal: saleItems.subtotal,
          listPrice: saleItems.listPrice,
          priceFlag: saleItems.priceFlag,
          priceOrigin: saleItems.priceOrigin,
          scaleSource: saleItems.scaleSource,
          ticketNo: saleItems.ticketNo,
        })
        .from(saleItems)
        .innerJoin(products, eq(saleItems.productId, products.id))
        .where(inArray(saleItems.saleId, saleIds))
        .all()

      // Pagos de todas las ventas
      const paymentRows = db
        .select({
          saleId: salePayments.saleId,
          paymentMethod: salePayments.paymentMethod,
          amount: salePayments.amount,
        })
        .from(salePayments)
        .where(inArray(salePayments.saleId, saleIds))
        .all()

      const itemsBySale = new Map<string, ShiftSaleRow['items']>()
      for (const it of itemRows) {
        const list = itemsBySale.get(it.saleId) ?? []
        list.push({
          productName: it.productName,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: it.unitPrice,
          subtotal: it.subtotal,
          listPrice: it.listPrice ?? null,
          priceFlag: it.priceFlag ?? null,
          priceOrigin: it.priceOrigin ?? null,
          scaleSource: it.scaleSource ?? null,
          ticketNo: it.ticketNo ?? null,
        })
        itemsBySale.set(it.saleId, list)
      }

      const paymentsBySale = new Map<string, typeof paymentRows>()
      for (const p of paymentRows) {
        const list = paymentsBySale.get(p.saleId) ?? []
        list.push(p)
        paymentsBySale.set(p.saleId, list)
      }

      const laterRows = db
        .select({ id: debtEvents.id, saleId: debtEvents.saleId })
        .from(debtEvents)
        .where(and(
          inArray(debtEvents.saleId, saleIds),
          inArray(debtEvents.eventType, ['partial_payment', 'paid']),
        ))
        .all()
      // Un cobro anulado ya no cuenta como cobro posterior.
      const voidedLater = voidedPaymentIds(db, laterRows.map(row => row.id))
      const laterSaleIds = new Set(
        laterRows
          .filter(row => !voidedLater.has(row.id))
          .map(row => row.saleId)
          .filter((id): id is string => Boolean(id)),
      )
      // Fiados cuya deuda ya se canceló desde Fiados: anularlos no cambia la cuenta del cliente.
      const createdRows = db
        .select({
          saleId: debtEvents.saleId,
          customerId: debtEvents.customerId,
          storeId: debtEvents.storeId,
          createdAt: debtEvents.createdAt,
        })
        .from(debtEvents)
        .where(and(inArray(debtEvents.saleId, saleIds), eq(debtEvents.eventType, 'created')))
        .all()
      const cancelledInFiadosIds = new Set(
        createdRows
          .filter(row => row.saleId && fiadoCancelledInFiados(db, row))
          .map(row => row.saleId as string),
      )

      const data: ShiftSaleRow[] = saleRows.map(s => {
        const pays = paymentsBySale.get(s.id) ?? []
        const cashAmount = pays
          .filter(p => p.paymentMethod === 'cash')
          .reduce((sum, p) => sum + p.amount, 0)
        const digitalAmount = pays
          .filter(p => p.paymentMethod !== 'cash')
          .reduce((sum, p) => sum + p.amount, 0)
        return {
          id: s.id,
          createdAt: s.createdAt,
          total: s.total,
          status: s.status as 'confirmed' | 'cancelled',
          cashAmount,
          digitalAmount,
          paymentMethods: pays.map(p => p.paymentMethod),
          payments: pays.map(p => ({ method: p.paymentMethod, amount: p.amount })),
          isDebt: s.isDebt,
          customerName: s.customerName ?? null,
          hasLaterCollection: laterSaleIds.has(s.id),
          debtCancelledInFiados: cancelledInFiadosIds.has(s.id),
          manualEntry: s.manualEntry,
          discountException: s.discountException,
          discountPercent: s.discountPercent,
          discountAmount: s.discountAmount,
          surchargeAmount: s.surchargeAmount,
          surchargePercent: s.surchargePercent,
          notes: s.notes ?? null,
          items: itemsBySale.get(s.id) ?? [],
          tickets: parseSaleTickets(s.ticketsJson),
        }
      })

      return { ok: true, data }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:get-shift-sales] Error inesperado', message)
      return { ok: false, error: 'Error al obtener las ventas del turno.' }
    }
  })

  // -------------------------------------------------------------------------
  // Cancelar una venta (soft delete — status → 'cancelled').
  // -------------------------------------------------------------------------
  ipcMain.handle(IPC.CANCEL_SALE, (_event, payload: unknown): IpcResult => {
    const parsed = z.string().uuid().safeParse(payload)
    if (!parsed.success) {
      return { ok: false, error: 'ID de venta inválido.', code: 'VALIDATION_ERROR' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }

    try {
      return cancelConfirmedSale(getDb(), parsed.data, {
        userId: session.userId,
        displayName: session.displayName,
        shiftId: session.shiftId,
        onlyShiftId: session.shiftId,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:cancel-sale] Error inesperado', message)
      return { ok: false, error: 'Error al cancelar la venta.' }
    }
  })
}

/** Sube en segundo plano. Un fallo (sin red, sin configuración) no deshace lo guardado. */
function schedulePush(label: string, push: (tenantId: string) => Promise<void>): void {
  try {
    push(getBusinessConfig().tenant_id).catch(err => log.warn(`[ipc:cancel-sale] ${label} falló`, err))
  } catch (err) {
    log.warn(`[ipc:cancel-sale] ${label} omitido`, err)
  }
}

/** Quién anula y desde qué turno. */
export interface SaleCancelActor {
  userId: string
  displayName?: string
  /** Turno abierto de quien anula. Null si anula sin caja abierta (un turno cerrado). */
  shiftId: string | null
  /** Si viene, la venta tiene que ser de ese turno (la caja solo anula las suyas). */
  onlyShiftId?: string
  /** Nota del fiado que vuelve. */
  fiadoNote?: string
}

/**
 * Anula una venta confirmada: la marca anulada y devuelve las deudas que movió
 * (el fiado y la venta a cuenta de proveedor), siempre con movimientos nuevos.
 * Lo usa la caja y la corrección de un turno cerrado.
 */
export function cancelConfirmedSale(
  db: ReturnType<typeof getDb>,
  saleId: string,
  actor: SaleCancelActor,
): IpcResult {
  const sale = db
    .select({
      id: sales.id,
      status: sales.status,
      shiftId: sales.shiftId,
      isDebt: sales.isDebt,
      total: sales.total,
    })
    .from(sales)
    .where(eq(sales.id, saleId))
    .get()

  if (!sale) {
    return { ok: false, error: 'Venta no encontrada.', code: 'NOT_FOUND' }
  }
  if (actor.onlyShiftId && sale.shiftId !== actor.onlyShiftId) {
    return { ok: false, error: 'La venta no pertenece al turno activo.', code: 'FORBIDDEN' }
  }
  if (sale.status === 'cancelled') {
    return { ok: false, error: 'La venta ya estaba cancelada.', code: 'ALREADY_CANCELLED' }
  }
  if (sale.status !== 'confirmed') {
    return { ok: false, error: 'Solo se pueden cancelar ventas confirmadas.', code: 'INVALID_STATUS' }
  }

  const createdDebt = sale.isDebt
    ? db.select().from(debtEvents).where(and(
      eq(debtEvents.saleId, sale.id),
      eq(debtEvents.eventType, 'created'),
    )).get()
    : undefined

  // Si después del fiado la deuda del cliente se canceló desde Fiados, ese fiado
  // ya quedó en cero: anular la venta no lo vuelve a descontar (si no, quedaría a favor).
  const cancelledInFiados = createdDebt ? fiadoCancelledInFiados(db, createdDebt) : false

  if (sale.isDebt && fiadoHasLaterCollection(db, sale.id)) {
    return {
      ok: false,
      error: 'Este fiado ya tuvo un cobro. Para anularlo, primero anulá el cobro en la pestaña Fiados.',
      code: 'DEBT_HAS_PAYMENT',
    }
  }

  // Venta a cuenta de proveedor: al anularla vuelve esa deuda, con un movimiento nuevo.
  const accountEvents = db.select().from(providerDebtEvents)
    .where(eq(providerDebtEvents.saleId, sale.id)).all()
  const accountPayment = accountEvents.find(ev => ev.type === 'payment')
  const accountReverted = accountEvents.some(ev => ev.type === 'debt')
  const authorName = sessionAuthorName(db, { userId: actor.userId, displayName: actor.displayName })

  db.transaction(() => {
    db.update(sales).set({ status: 'cancelled', syncedAt: null }).where(eq(sales.id, sale.id)).run()
    if (accountPayment && !accountReverted) {
      db.insert(providerDebtEvents).values({
        id: uuidv4(),
        storeId: accountPayment.storeId,
        providerId: accountPayment.providerId,
        provider: accountPayment.provider,
        type: 'debt',
        amount: accountPayment.amount,
        saleId: sale.id,
        shiftId: actor.shiftId,
        createdAt: new Date().toISOString(),
        createdBy: actor.userId,
        notes: PROVIDER_ACCOUNT_VOID_NOTE,
        syncedAt: null,
      }).run()
    }
    if (!createdDebt || cancelledInFiados) return
    const already = db.select({ id: debtEvents.id }).from(debtEvents).where(and(
      eq(debtEvents.saleId, sale.id),
      eq(debtEvents.eventType, 'cancelled'),
    )).get()
    if (already) return
    db.insert(debtEvents).values({
      id: uuidv4(),
      customerId: createdDebt.customerId,
      saleId: sale.id,
      storeId: createdDebt.storeId,
      eventType: 'cancelled',
      amount: -Number(createdDebt.amount),
      dueDate: null,
      notes: actor.fiadoNote ?? 'Anulada en la caja',
      shiftId: actor.shiftId,
      deviceHint: getDeviceHint(),
      createdByName: authorName,
      createdAt: new Date().toISOString(),
      createdBy: actor.userId,
      syncedAt: null,
    }).run()
  })

  if (createdDebt) scheduleCustomerDebtPush()
  if (accountPayment && !accountReverted) {
    schedulePush('pushUnsyncedDebtEvents', tenantId => pushUnsyncedDebtEvents(tenantId))
  }
  schedulePush('pushUnsyncedSales', tenantId => pushUnsyncedSales(tenantId))
  log.info('[ipc:cancel-sale] Venta cancelada', {
    saleId, isDebt: sale.isDebt, by: actor.userId, debtAlreadyCancelled: cancelledInFiados,
  })
  return { ok: true, data: undefined }
}

// ---------------------------------------------------------------------------
// Transacción compensatoria — descarta la venta si falla la confirmación local
// ---------------------------------------------------------------------------

const LATER_COLLECTION = ['partial_payment', 'paid'] as const

/** Un cobro hecho después, desde Fiados, no se deshace al anular la venta. */
/**
 * La deuda del cliente se canceló desde Fiados después de este fiado: ese fiado
 * ya quedó en cero y anular la venta no tiene que volver a descontarlo.
 */
function fiadoCancelledInFiados(
  db: ReturnType<typeof getDb>,
  createdDebt: { customerId: string; storeId: string; createdAt: string },
): boolean {
  const cancelled = db.select({ id: debtEvents.id }).from(debtEvents).where(and(
    eq(debtEvents.customerId, createdDebt.customerId),
    eq(debtEvents.storeId, createdDebt.storeId),
    eq(debtEvents.eventType, 'cancelled'),
    isNull(debtEvents.saleId),
    gt(debtEvents.createdAt, createdDebt.createdAt),
  )).get()
  return Boolean(cancelled)
}

function fiadoHasLaterCollection(db: ReturnType<typeof getDb>, saleId: string): boolean {
  const later = db
    .select({ id: debtEvents.id })
    .from(debtEvents)
    .where(and(
      eq(debtEvents.saleId, saleId),
      inArray(debtEvents.eventType, [...LATER_COLLECTION]),
    ))
    .all()
  const voided = voidedPaymentIds(db, later.map(row => row.id))
  return later.some(row => !voided.has(row.id))
}

/** Cobros de la lista que ya se anularon (tienen un 'reopened' que los apunta). */
function voidedPaymentIds(db: ReturnType<typeof getDb>, ids: string[]): Set<string> {
  if (ids.length === 0) return new Set()
  const rows = db
    .select({ voidsEventId: debtEvents.voidsEventId })
    .from(debtEvents)
    .where(and(eq(debtEvents.eventType, 'reopened'), inArray(debtEvents.voidsEventId, ids)))
    .all()
  return new Set(rows.map(row => row.voidsEventId).filter((id): id is string => Boolean(id)))
}

function scheduleCustomerDebtPush(): void {
  try {
    const { tenant_id } = getBusinessConfig()
    pushUnsyncedCustomerDebtOps(tenant_id).catch(err =>
      log.warn('[ipc:cancel-sale] push de deuda falló (no bloqueante)', err),
    )
  } catch (err) {
    log.warn('[ipc:cancel-sale] push de deuda omitido', err)
  }
}

function _discardSale(
  db: ReturnType<typeof getDb>,
  saleId: string
): void {
  try {
    db.transaction(tx => {
      tx.update(sales).set({ status: 'discarded' }).where(eq(sales.id, saleId)).run()
    })
  } catch (err) {
    log.error('[ipc:create-sale] Error al descartar venta', err)
  }
}
