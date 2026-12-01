import { randomUUID } from "node:crypto";
import {
  assessSupplierInvoice,
  markInvoiceAccepted,
  planPartialReceipt,
  purchaseOrderOpen,
  type Role,
} from "@dentax/domain";
import type { DatabaseSync } from "node:sqlite";
import { instant } from "./clock.ts";
import { appendAudit, sqlAll, sqlGet, sqlRun, withTransaction } from "./db.ts";
import { finish } from "./guard.ts";
import { failResult, HttpError } from "./http-error.ts";
import { findPractice, type Actor } from "./practice-service.ts";
import {
  parseDelivery,
  parseDeliveryLine,
  parseInvoiceRow,
  parsePurchaseOrderLine,
  type DeliveryLineRecord,
  type DeliveryPublic,
  type InvoicePublic,
  type PurchaseOrderLineRecord,
  type PurchaseOrderPublic,
  type StaffRecord,
} from "./records.ts";
import { text } from "./rows.ts";
import { writeDelivery, type DeliveryInput } from "./stock-service.ts";

export interface PurchaseOrderInput {
  readonly supplierId: string;
  readonly lines: readonly {
    readonly catalogItemId: string;
    readonly orderedPacks: number;
  }[];
}

export interface PurchaseReceiptInput {
  readonly roomId: string;
  readonly printedBillMinor: number;
  readonly supplierState: string | null;
  readonly lines: readonly {
    readonly lineId: string;
    readonly buyPacks: number;
    readonly lotCode: string;
    readonly expiryDate: string;
    readonly packCostMinor: number;
    readonly slabBasisPoints: number | null;
  }[];
}

export interface InvoiceInput {
  readonly supplierId: string;
  readonly deliveryId: string;
  readonly reference: string;
  readonly printedMinor: number;
}

export function listPurchaseOrders(
  db: DatabaseSync,
  practiceId: string,
): PurchaseOrderPublic[] {
  return finish(() => {
    const lines = orderLines(db, practiceId);
    return sqlAll(
      db,
      `SELECT id, supplier_id, created_at FROM purchase_orders WHERE practice_id = ? ORDER BY created_at, id`,
      [practiceId],
    ).map((row) =>
      presentOrder(
        text(row, "id"),
        text(row, "supplier_id"),
        text(row, "created_at"),
        lines.get(text(row, "id")) ?? [],
      ),
    );
  });
}

export function getPurchaseOrder(
  db: DatabaseSync,
  practiceId: string,
  orderId: string,
): PurchaseOrderPublic {
  return finish(() => {
    const order = loadOrder(db, practiceId, orderId);
    if (order === undefined) {
      throw new HttpError(
        404,
        "not_found",
        "That purchase order was not found.",
      );
    }
    return order;
  });
}

export function createPurchaseOrder(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: PurchaseOrderInput,
  now: Date,
): PurchaseOrderPublic {
  return finish(() =>
    withTransaction(db, () => {
      const supplierId = requireSupplier(db, practiceId, input.supplierId);
      const id = randomUUID();
      const createdAt = instant(now);
      sqlRun(
        db,
        `INSERT INTO purchase_orders (id, practice_id, supplier_id, created_at) VALUES (?, ?, ?, ?)`,
        [id, practiceId, supplierId, createdAt],
      );
      const lines = insertLines(db, practiceId, id, input.lines);
      audit(db, practiceId, actor, now, "purchase_order.created", {
        purchaseOrderId: id,
      });
      return presentOrder(id, supplierId, createdAt, lines);
    }),
  );
}

export function updatePurchaseOrder(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  orderId: string,
  lines: PurchaseOrderInput["lines"],
  now: Date,
): PurchaseOrderPublic {
  return finish(() =>
    withTransaction(db, () => {
      const order = requireOrder(db, practiceId, orderId);
      if (order.lines.some((line) => line.receivedPacks > 0)) {
        throw new HttpError(
          409,
          "order_received",
          "A received order cannot be edited.",
        );
      }
      sqlRun(
        db,
        `DELETE FROM purchase_order_lines WHERE practice_id = ? AND purchase_order_id = ?`,
        [practiceId, order.id],
      );
      const next = insertLines(db, practiceId, order.id, lines);
      audit(db, practiceId, actor, now, "purchase_order.updated", {
        purchaseOrderId: order.id,
      });
      return presentOrder(order.id, order.supplierId, order.createdAt, next);
    }),
  );
}

export function deletePurchaseOrder(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  orderId: string,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      const order = requireOrder(db, practiceId, orderId);
      if (order.lines.some((line) => line.receivedPacks > 0)) {
        throw new HttpError(
          409,
          "order_received",
          "A received order cannot be deleted.",
        );
      }
      sqlRun(
        db,
        `DELETE FROM purchase_order_lines WHERE practice_id = ? AND purchase_order_id = ?`,
        [practiceId, order.id],
      );
      sqlRun(
        db,
        `DELETE FROM purchase_orders WHERE practice_id = ? AND id = ?`,
        [practiceId, order.id],
      );
      audit(db, practiceId, actor, now, "purchase_order.deleted", {
        purchaseOrderId: order.id,
      });
    }),
  );
}

export function receivePurchaseOrder(
  db: DatabaseSync,
  practiceId: string,
  staff: StaffRecord,
  role: Role,
  actor: Actor,
  orderId: string,
  input: PurchaseReceiptInput,
  now: Date,
): { purchaseOrder: PurchaseOrderPublic; delivery: DeliveryPublic } {
  return finish(() =>
    withTransaction(db, () => {
      const order = requireOrder(db, practiceId, orderId);
      const planned = planPartialReceipt({
        lines: order.lines.map((line) => ({
          id: line.id,
          orderedPacks: line.orderedPacks,
          receivedPacks: line.receivedPacks,
        })),
        receiving: input.lines.map((line) => ({
          id: line.lineId,
          packs: line.buyPacks,
        })),
      });
      if (!planned.ok) {
        throw failResult(planned.code);
      }
      const requested = new Map(input.lines.map((line) => [line.lineId, line]));
      const deliveryLines: DeliveryInput["lines"][number][] = [];
      for (const plannedLine of planned.value.lines) {
        const source = requested.get(plannedLine.id);
        const orderLine = order.lines.find(
          (line) => line.id === plannedLine.id,
        );
        if (source === undefined || orderLine === undefined) {
          throw failResult("unknown_line");
        }
        deliveryLines.push({
          catalogItemId: orderLine.catalogItemId,
          buyPacks: plannedLine.packs,
          lotCode: source.lotCode,
          expiryDate: source.expiryDate,
          packCostMinor: source.packCostMinor,
          slabBasisPoints: source.slabBasisPoints,
        });
      }
      const delivery = writeDelivery(
        db,
        practiceId,
        staff,
        role,
        actor,
        {
          supplierId: order.supplierId,
          roomId: input.roomId,
          printedBillMinor: input.printedBillMinor,
          supplierState: input.supplierState,
          lines: deliveryLines,
        },
        now,
        order.id,
      );
      for (const plannedLine of planned.value.lines) {
        const changes = sqlRun(
          db,
          `UPDATE purchase_order_lines SET received_packs = ? WHERE id = ? AND practice_id = ? AND purchase_order_id = ?`,
          [plannedLine.receivedPacks, plannedLine.id, practiceId, order.id],
        );
        if (changes !== 1) {
          throw new HttpError(
            409,
            "order_changed",
            "That order line changed before the receipt was saved.",
          );
        }
      }
      const updated = loadOrder(db, practiceId, order.id);
      if (updated === undefined) {
        throw new HttpError(
          500,
          "bad_row",
          "The purchase order could not be read back.",
        );
      }
      audit(db, practiceId, actor, now, "purchase_order.received", {
        purchaseOrderId: order.id,
        deliveryId: delivery.id,
      });
      return { purchaseOrder: updated, delivery };
    }),
  );
}

export function listSupplierInvoices(
  db: DatabaseSync,
  practiceId: string,
): InvoicePublic[] {
  return finish(() => {
    const lines = deliveryLines(db, practiceId);
    return invoiceRows(db, practiceId).map((invoice) => ({
      ...invoice,
      lines: lines.get(invoice.deliveryId) ?? [],
    }));
  });
}

export function getSupplierInvoice(
  db: DatabaseSync,
  practiceId: string,
  invoiceId: string,
): InvoicePublic {
  return finish(() => {
    const invoice = loadInvoice(db, practiceId, invoiceId);
    if (invoice === undefined) {
      throw new HttpError(404, "not_found", "That invoice was not found.");
    }
    return invoice;
  });
}

export function recordSupplierInvoice(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: InvoiceInput,
  now: Date,
): InvoicePublic {
  return finish(() =>
    withTransaction(db, () => {
      const practice = requirePractice(db, practiceId);
      requireSupplier(db, practiceId, input.supplierId);
      const delivery = loadDelivery(db, practiceId, input.deliveryId);
      if (
        delivery.supplierId !== null &&
        delivery.supplierId !== input.supplierId
      ) {
        throw new HttpError(
          409,
          "supplier_mismatch",
          "The invoice supplier does not match the delivery.",
        );
      }
      const existing = sqlGet(
        db,
        `SELECT id FROM supplier_invoices WHERE practice_id = ? AND delivery_id = ?`,
        [practiceId, delivery.id],
      );
      if (existing !== undefined) {
        throw new HttpError(
          409,
          "invoice_exists",
          "This delivery already has an invoice.",
        );
      }
      const bill = assessSupplierInvoice({
        deliveryTotalsMinor: delivery.lines.map((line) => line.totalMinor),
        printedMinor: input.printedMinor,
        toleranceMinor: practice.billToleranceMinor,
      });
      const id = randomUUID();
      const createdAt = instant(now);
      sqlRun(
        db,
        `INSERT INTO supplier_invoices (
          id, practice_id, supplier_id, delivery_id, reference_text, printed_minor, computed_minor,
          tolerance_minor, absolute_gap_minor, inside_tolerance, accepted, accepted_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
        [
          id,
          practiceId,
          input.supplierId,
          delivery.id,
          input.reference,
          bill.printedMinor,
          bill.computedMinor,
          bill.toleranceMinor,
          bill.absoluteGapMinor,
          bill.insideTolerance ? 1 : 0,
          createdAt,
        ],
      );
      audit(db, practiceId, actor, now, "invoice.recorded", {
        invoiceId: id,
        deliveryId: delivery.id,
        insideTolerance: bill.insideTolerance,
      });
      return {
        id,
        supplierId: input.supplierId,
        deliveryId: delivery.id,
        reference: input.reference,
        printedMinor: bill.printedMinor,
        computedMinor: bill.computedMinor,
        toleranceMinor: bill.toleranceMinor,
        absoluteGapMinor: bill.absoluteGapMinor,
        insideTolerance: bill.insideTolerance,
        accepted: false,
        acceptedAt: null,
        createdAt,
        lines: delivery.lines,
      };
    }),
  );
}

export function acceptSupplierInvoice(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  invoiceId: string,
  now: Date,
): InvoicePublic {
  return finish(() =>
    withTransaction(db, () => {
      const invoice = loadInvoice(db, practiceId, invoiceId);
      if (invoice === undefined) {
        throw new HttpError(404, "not_found", "That invoice was not found.");
      }
      const decision = markInvoiceAccepted(invoice.accepted);
      if (!decision.ok) {
        throw failResult(decision.code);
      }
      const acceptedAt = instant(now);
      const changes = sqlRun(
        db,
        `UPDATE supplier_invoices SET accepted = 1, accepted_at = ? WHERE practice_id = ? AND id = ? AND accepted = 0`,
        [acceptedAt, practiceId, invoice.id],
      );
      if (changes !== 1) {
        throw failResult("already_accepted");
      }
      audit(db, practiceId, actor, now, "invoice.accepted", {
        invoiceId: invoice.id,
      });
      return { ...invoice, accepted: true, acceptedAt };
    }),
  );
}

function insertLines(
  db: DatabaseSync,
  practiceId: string,
  orderId: string,
  lines: PurchaseOrderInput["lines"],
): PurchaseOrderLineRecord[] {
  const stored = [];
  for (const [position, line] of lines.entries()) {
    requireCatalog(db, practiceId, line.catalogItemId);
    const id = randomUUID();
    sqlRun(
      db,
      `INSERT INTO purchase_order_lines (
        id, practice_id, purchase_order_id, position, catalog_item_id, ordered_packs, received_packs
      ) VALUES (?, ?, ?, ?, ?, ?, 0)`,
      [
        id,
        practiceId,
        orderId,
        position,
        line.catalogItemId,
        line.orderedPacks,
      ],
    );
    stored.push({
      id,
      purchaseOrderId: orderId,
      position,
      catalogItemId: line.catalogItemId,
      orderedPacks: line.orderedPacks,
      receivedPacks: 0,
    });
  }
  return stored;
}

function requireSupplier(
  db: DatabaseSync,
  practiceId: string,
  supplierId: string,
): string {
  const practice = requirePractice(db, practiceId);
  const row = sqlGet(
    db,
    `SELECT id, currency FROM suppliers WHERE practice_id = ? AND id = ?`,
    [practiceId, supplierId],
  );
  if (row === undefined) {
    throw new HttpError(404, "not_found", "That supplier was not found.");
  }
  if (text(row, "currency") !== practice.currency) {
    throw new HttpError(
      409,
      "currency_mismatch",
      "The supplier currency does not match the practice currency.",
    );
  }
  return text(row, "id");
}

function requireCatalog(
  db: DatabaseSync,
  practiceId: string,
  itemId: string,
): void {
  const row = sqlGet(
    db,
    `SELECT id FROM catalog_items WHERE practice_id = ? AND id = ?`,
    [practiceId, itemId],
  );
  if (row === undefined) {
    throw new HttpError(404, "not_found", "That catalog item was not found.");
  }
}

function requirePractice(db: DatabaseSync, practiceId: string) {
  const practice = findPractice(db, practiceId);
  if (practice === undefined) {
    throw new HttpError(404, "not_found", "That practice was not found.");
  }
  return practice;
}

function requireOrder(
  db: DatabaseSync,
  practiceId: string,
  orderId: string,
): PurchaseOrderPublic {
  const order = loadOrder(db, practiceId, orderId);
  if (order === undefined) {
    throw new HttpError(404, "not_found", "That purchase order was not found.");
  }
  return order;
}

function loadOrder(
  db: DatabaseSync,
  practiceId: string,
  orderId: string,
): PurchaseOrderPublic | undefined {
  const row = sqlGet(
    db,
    `SELECT id, supplier_id, created_at FROM purchase_orders WHERE practice_id = ? AND id = ?`,
    [practiceId, orderId],
  );
  if (row === undefined) {
    return undefined;
  }
  const lines = orderLines(db, practiceId).get(text(row, "id")) ?? [];
  return presentOrder(
    text(row, "id"),
    text(row, "supplier_id"),
    text(row, "created_at"),
    lines,
  );
}

function presentOrder(
  id: string,
  supplierId: string,
  createdAt: string,
  lines: PurchaseOrderLineRecord[],
): PurchaseOrderPublic {
  return {
    id,
    supplierId,
    createdAt,
    open: purchaseOrderOpen(lines),
    lines,
  };
}

function orderLines(
  db: DatabaseSync,
  practiceId: string,
): Map<string, PurchaseOrderLineRecord[]> {
  const map = new Map<string, PurchaseOrderLineRecord[]>();
  const rows = sqlAll(
    db,
    `SELECT id, purchase_order_id, position, catalog_item_id, ordered_packs, received_packs
     FROM purchase_order_lines WHERE practice_id = ? ORDER BY position, id`,
    [practiceId],
  ).map(parsePurchaseOrderLine);
  for (const line of rows) {
    const list = map.get(line.purchaseOrderId) ?? [];
    list.push(line);
    map.set(line.purchaseOrderId, list);
  }
  return map;
}

function loadDelivery(
  db: DatabaseSync,
  practiceId: string,
  deliveryId: string,
): DeliveryPublic {
  const row = sqlGet(
    db,
    `SELECT id, supplier_id, room_id, staff_id, printed_bill_minor, computed_minor, tolerance_minor,
      absolute_gap_minor, inside_tolerance, created_at, purchase_order_id
     FROM deliveries WHERE practice_id = ? AND id = ? AND kind = 'receipt'`,
    [practiceId, deliveryId],
  );
  if (row === undefined) {
    throw new HttpError(404, "not_found", "That delivery was not found.");
  }
  const delivery = parseDelivery(row);
  return {
    ...delivery,
    lines: deliveryLines(db, practiceId).get(delivery.id) ?? [],
  };
}

function invoiceRows(
  db: DatabaseSync,
  practiceId: string,
): Omit<InvoicePublic, "lines">[] {
  return sqlAll(
    db,
    `SELECT id, supplier_id, delivery_id, reference_text, printed_minor, computed_minor, tolerance_minor,
      absolute_gap_minor, inside_tolerance, accepted, accepted_at, created_at
     FROM supplier_invoices WHERE practice_id = ? ORDER BY created_at, id`,
    [practiceId],
  ).map(parseInvoiceRow);
}

function loadInvoice(
  db: DatabaseSync,
  practiceId: string,
  invoiceId: string,
): InvoicePublic | undefined {
  const row = sqlGet(
    db,
    `SELECT id, supplier_id, delivery_id, reference_text, printed_minor, computed_minor, tolerance_minor,
      absolute_gap_minor, inside_tolerance, accepted, accepted_at, created_at
     FROM supplier_invoices WHERE practice_id = ? AND id = ?`,
    [practiceId, invoiceId],
  );
  if (row === undefined) {
    return undefined;
  }
  const invoice = parseInvoiceRow(row);
  return {
    ...invoice,
    lines: deliveryLines(db, practiceId).get(invoice.deliveryId) ?? [],
  };
}

function deliveryLines(
  db: DatabaseSync,
  practiceId: string,
): Map<string, DeliveryLineRecord[]> {
  const map = new Map<string, DeliveryLineRecord[]>();
  const rows = sqlAll(
    db,
    `SELECT id, delivery_id, position, catalog_item_id, lot_id, buy_packs, clinical_units, pack_cost_minor,
      cost_per_clinical_unit_minor, net_minor, tax_minor, total_minor, components_json
     FROM delivery_lines WHERE practice_id = ? ORDER BY position`,
    [practiceId],
  ).map(parseDeliveryLine);
  for (const line of rows) {
    const list = map.get(line.deliveryId) ?? [];
    list.push(line);
    map.set(line.deliveryId, list);
  }
  return map;
}

function audit(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
  action: string,
  detail: Record<string, string | number | boolean | null>,
): void {
  appendAudit(db, {
    practiceId,
    at: instant(now),
    staffId: actor.staffId,
    staffLabel: actor.staffLabel,
    roleLabel: actor.roleLabel,
    roomId: null,
    action,
    detail,
  });
}
