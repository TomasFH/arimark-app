/**
 * Servicio de sincronización de ventas con Firestore.
 *
 * Estructura Firestore:
 *   licenses/{tenantId}/sales/{saleId}
 *
 * El documento incluye items y payments embebidos (arrays) para minimizar lecturas
 * cuando el admin audita desde otro dispositivo.
 *
 * Solo pushea ventas con syncedAt=null y status='confirmed'.
 * No-op completo cuando isFirebaseAvailable() === false (entorno dev).
 */

import { getFirestore, doc, setDoc } from 'firebase/firestore'
import log from 'electron-log'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { getDb } from '../db/client'
import { sales, saleItems, salePayments, products } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { parseSaleTickets } from '@carniceria/shared'

/**
 * Busca ventas locales confirmadas con syncedAt=null, construye el documento
 * completo (sale + items + payments) y lo sube a Firestore.
 * Marca syncedAt en la tabla `sales` tras cada push exitoso.
 */
export async function pushUnsyncedSales(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const pending = db
    .select()
    .from(sales)
    // Una venta anulada también sube: si no, la nube la sigue viendo vigente.
    .where(and(isNull(sales.syncedAt), inArray(sales.status, ['confirmed', 'cancelled'])))
    .all()

  if (pending.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const sale of pending) {
    try {
      const itemRows = db
        .select({
          id: saleItems.id,
          productId: saleItems.productId,
          productName: products.name,
          quantity: saleItems.quantity,
          unitPrice: saleItems.unitPrice,
          subtotal: saleItems.subtotal,
          notes: saleItems.notes,
          listPrice: saleItems.listPrice,
          priceFlag: saleItems.priceFlag,
          priceOrigin: saleItems.priceOrigin,
          scaleSource: saleItems.scaleSource,
          ticketNo: saleItems.ticketNo,
        })
        .from(saleItems)
        .leftJoin(products, eq(saleItems.productId, products.id))
        .where(eq(saleItems.saleId, sale.id))
        .all()

      const paymentRows = db
        .select({
          id: salePayments.id,
          paymentMethod: salePayments.paymentMethod,
          amount: salePayments.amount,
          installments: salePayments.installments,
          providerId: salePayments.providerId,
          createdAt: salePayments.createdAt,
          createdBy: salePayments.createdBy,
        })
        .from(salePayments)
        .where(eq(salePayments.saleId, sale.id))
        .all()

      const ref = doc(firestore, 'licenses', tenantId, 'sales', sale.id)
      await setDoc(ref, {
        id: sale.id,
        storeId: sale.storeId,
        shiftId: sale.shiftId,
        customerId: sale.customerId ?? null,
        total: sale.total,
        isDebt: sale.isDebt,
        status: sale.status,
        manualEntry: sale.manualEntry,
        manualApprovedBy: sale.manualApprovedBy ?? null,
        manualApprovedAt: sale.manualApprovedAt ?? null,
        notes: sale.notes ?? null,
        discountAmount: sale.discountAmount ?? 0,
        discountPercent: sale.discountPercent ?? 0,
        discountException: sale.discountException === true,
        surchargeAmount: sale.surchargeAmount ?? 0,
        surchargePercent: sale.surchargePercent ?? 0,
        tickets: parseSaleTickets(sale.ticketsJson),
        createdAt: sale.createdAt,
        createdBy: sale.createdBy,
        items: itemRows.map(i => ({
          id: i.id,
          productId: i.productId,
          productName: i.productName ?? null,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          subtotal: i.subtotal,
          notes: i.notes ?? null,
          listPrice: i.listPrice ?? null,
          priceFlag: i.priceFlag ?? null,
          priceOrigin: i.priceOrigin ?? null,
          scaleSource: i.scaleSource ?? null,
          ticketNo: i.ticketNo ?? null,
        })),
        payments: paymentRows.map(p => ({
          id: p.id,
          paymentMethod: p.paymentMethod,
          amount: p.amount,
          installments: p.installments ?? null,
          providerId: p.providerId ?? null,
          createdAt: p.createdAt,
          createdBy: p.createdBy,
        })),
      }, { merge: true })

      db.update(sales)
        .set({ syncedAt: now })
        .where(eq(sales.id, sale.id))
        .run()
    } catch (err) {
      log.error('[saleSync] Error al pushear sale', { id: sale.id, err })
    }
  }

  log.info('[saleSync] Sales pusheadas', { count: pending.length })
}
