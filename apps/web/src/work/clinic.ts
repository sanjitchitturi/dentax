import {
  assessBill,
  assessSupplierInvoice,
  clinicalUnitsFromPacks,
  isMaterialClass,
  priceIndiaLine,
  pricePresetLine,
  type BillComparison,
  type MaterialClass,
  type StockLot,
} from "@dentax/domain";
import { ApiError, api, resourcePath } from "./api";
import type { PracticePublic, RoomRecord, TaxRateRecord } from "./types";

export const EXPIRY_WARNING_DAYS = 90;

export type CatalogItem = {
  id: string;
  name: string;
  packSize: number;
  clinicalUnit: string;
  taxCategory: "medicine" | "standard";
  materialClass: MaterialClass;
  gtin: string | null;
  reorderLevel: number;
  highRisk: boolean;
  starter: boolean;
};

export type CatalogBody = {
  name: string;
  packSize: number;
  clinicalUnit: string;
  taxCategory: "medicine" | "standard";
  materialClass: MaterialClass;
  gtin: string | null;
  reorderLevel: number;
  highRisk: boolean;
};

export type LotItem = {
  id: string;
  roomId: string;
  catalogItemId: string;
  itemName: string;
  lotCode: string;
  clinicalUnits: number;
  expiryDate: string;
  receivedAt: string;
  costPerClinicalUnitMinor: number;
  quarantined: boolean;
  expired: boolean;
  deliveryId: string;
};

export type DeliveryLine = {
  id: string;
  deliveryId: string;
  position: number;
  catalogItemId: string;
  lotId: string;
  buyPacks: number;
  clinicalUnits: number;
  packCostMinor: number;
  costPerClinicalUnitMinor: number;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
};

export type Delivery = {
  id: string;
  supplierId: string | null;
  roomId: string;
  staffId: string;
  printedBillMinor: number;
  computedMinor: number;
  toleranceMinor: number;
  absoluteGapMinor: number;
  insideTolerance: boolean;
  createdAt: string;
  purchaseOrderId: string | null;
  lines: DeliveryLine[];
};

export type DispenseDraw = {
  lotId: string;
  clinicalUnits: number;
};

export type Dispense = {
  id: string;
  catalogItemId: string;
  roomId: string;
  quantityClinicalUnits: number;
  savedAt: string;
  undoUntil: string;
  asOfDate: string;
  dispenserId: string;
  dispenserLabel: string;
  highRisk: boolean;
  witnessId: string | null;
  undone: boolean;
  undoneAt: string | null;
  idempotencyKey: string;
  draws: DispenseDraw[];
};

export type DispenseBody = {
  catalogItemId: string;
  roomId: string;
  quantityClinicalUnits: number;
  asOfDate: string;
  witnessId: string | null;
};

export type OrderLine = {
  id: string;
  purchaseOrderId: string;
  position: number;
  catalogItemId: string;
  orderedPacks: number;
  receivedPacks: number;
};

export type PurchaseOrder = {
  id: string;
  supplierId: string;
  createdAt: string;
  open: boolean;
  lines: OrderLine[];
};

export type RecallRoomBalance = {
  practiceId: string;
  practiceName: string;
  roomId: string;
  roomName: string;
  clinicalUnits: number;
};

export type RecallPracticeBalance = {
  practiceId: string;
  practiceName: string;
  clinicalUnits: number;
};

export type RecallResult = {
  lotCode: string;
  inGroup: boolean;
  byRoom: RecallRoomBalance[];
  byPractice: RecallPracticeBalance[];
};

export type GroupMemberView = {
  practiceId: string;
  code: string;
  legalName: string;
  tradingName: string;
};

export type GroupView = {
  id: string;
  name: string;
  code: string | null;
  members: GroupMemberView[];
};

export type AuditEvent = {
  id: string;
  at: string;
  staffLabel: string;
  roleLabel: string;
  roomId: string | null;
  action: string;
  detail: Record<string, string | number | boolean | null>;
};

export type TransferResult = {
  id: string;
  sourceLotId: string;
  destinationLotId: string;
  quantityClinicalUnits: number;
  lotCode: string;
  expiryDate: string;
  costPerClinicalUnitMinor: number;
  sourceRoomId: string;
  destinationPracticeId: string;
  destinationRoomId: string;
};

export type SupplierInvoice = {
  id: string;
  supplierId: string;
  deliveryId: string;
  reference: string;
  printedMinor: number;
  computedMinor: number;
  toleranceMinor: number;
  absoluteGapMinor: number;
  insideTolerance: boolean;
  accepted: boolean;
  acceptedAt: string | null;
  createdAt: string;
  lines: DeliveryLine[];
};

export type BillPreview =
  { ok: true; bill: BillComparison } | { ok: false; message: string };

export function civilToday(now = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addCivilDays(iso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return iso;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function toStockLot(lot: LotItem, practiceId: string): StockLot {
  return {
    id: lot.id,
    material: lot.catalogItemId,
    lotCode: lot.lotCode,
    practiceId,
    roomId: lot.roomId,
    clinicalUnits: lot.clinicalUnits,
    expiryDate: lot.expiryDate,
    receivedAt: lot.receivedAt,
  };
}

export function searchMaterials(
  items: readonly CatalogItem[],
  query: string,
): CatalogItem[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return [];
  return items.filter((item) => item.name.toLocaleLowerCase().includes(needle));
}

export function remainedText(remaining: number | null, unit: string): string {
  if (remaining === null) return "The quantity was not available.";
  if (remaining === 0) return `No in-date ${unit} remained.`;
  return `${String(remaining)} ${unit} remained.`;
}

export function packSentence(
  packs: number,
  packSize: number,
  unit: string,
): string {
  const units = clinicalUnitsFromPacks(packs, packSize);
  return `${String(packs)} ${packs === 1 ? "pack" : "packs"} hold ${String(units)} ${unit}.`;
}

export function loadCatalog(): Promise<CatalogItem[]> {
  return api<unknown>("/api/catalog").then(parseCatalogList);
}

export function loadCatalogGtin(gtin: string): Promise<CatalogItem[]> {
  return api<unknown>(`/api/catalog?gtin=${encodeURIComponent(gtin)}`).then(
    parseCatalogList,
  );
}

export function loadLots(asOf: string): Promise<LotItem[]> {
  return api<unknown>(`/api/lots?asOf=${encodeURIComponent(asOf)}`).then(
    parseLotList,
  );
}

export function loadDeliveries(): Promise<Delivery[]> {
  return api<unknown>("/api/deliveries").then(parseDeliveryList);
}

export function loadDispenses(): Promise<Dispense[]> {
  return api<unknown>("/api/dispenses").then(parseDispenseList);
}

export function loadOrders(): Promise<PurchaseOrder[]> {
  return api<unknown>("/api/purchase-orders").then(parseOrderList);
}

export function loadOrder(id: string): Promise<PurchaseOrder> {
  return api<unknown>(resourcePath("/api/purchase-orders", id)).then(
    parseOrderPayload,
  );
}

export function loadInvoices(): Promise<SupplierInvoice[]> {
  return api<unknown>("/api/invoices").then(parseInvoiceList);
}

export function loadRecall(lotCode: string): Promise<RecallResult> {
  return api<unknown>(
    `/api/recalls?lotCode=${encodeURIComponent(lotCode)}`,
  ).then(parseRecallPayload);
}

export function loadAudit(): Promise<AuditEvent[]> {
  return api<unknown>("/api/audit").then(parseAuditList);
}

export function loadGroup(): Promise<GroupView | null> {
  return api<unknown>("/api/group").then(parseGroupPayload);
}

export function quarantineLot(
  lotCode: string,
): Promise<{ quarantinedLotCount: number; recall: RecallResult }> {
  return api<unknown>("/api/lots/quarantine", {
    method: "POST",
    body: { lotCode },
  }).then((payload) => {
    const body = record(payload, "recall");
    return {
      quarantinedLotCount: integer(body.quarantinedLotCount, "recall"),
      recall: parseRecall(body.recall),
    };
  });
}

export function postTransfer(body: {
  lotId: string;
  quantityClinicalUnits: number;
  destinationRoomId: string;
  destinationPracticeId?: string;
}): Promise<TransferResult> {
  return api<unknown>("/api/transfers", { method: "POST", body }).then(
    parseTransferPayload,
  );
}

export function postDispense(
  body: DispenseBody,
  idempotencyKey: string,
): Promise<Dispense> {
  return api<unknown>("/api/dispenses", {
    method: "POST",
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  }).then(parseDispensePayload);
}

export function undoDispense(id: string): Promise<Dispense> {
  return api<unknown>(`${resourcePath("/api/dispenses", id)}/undo`, {
    method: "POST",
  }).then(parseDispensePayload);
}

export function previewDeliveryBill(input: {
  practice: PracticePublic;
  rates: readonly TaxRateRecord[];
  supplierState: string;
  printedMinor: number;
  lines: readonly {
    taxCategory: "medicine" | "standard";
    buyPacks: number;
    packCostMinor: number;
    slabBasisPoints: number | null;
  }[];
}): BillPreview {
  if (input.lines.length === 0) return { ok: false, message: "Add a line." };
  const totals: number[] = [];
  for (const line of input.lines) {
    if (input.practice.country === "IN") {
      if (line.slabBasisPoints === null)
        return { ok: false, message: "Enter the GST slab in basis points." };
      const priced = priceIndiaLine({
        category: line.taxCategory,
        quantityNumerator: line.buyPacks,
        quantityDenominator: 1,
        unitPriceMinor: line.packCostMinor,
        slabBasisPoints: line.slabBasisPoints,
        supplierState: input.supplierState,
        practiceState: input.practice.state,
      });
      if (!priced.ok) {
        return {
          ok: false,
          message:
            priced.code === "state_required"
              ? "Enter the supplier state and the practice state."
              : "Enter a GST slab in basis points.",
        };
      }
      totals.push(priced.value.line.totalMinor);
    } else {
      const priced = pricePresetLine({
        rows: input.rates,
        country: input.practice.country,
        category: line.taxCategory,
        quantityNumerator: line.buyPacks,
        quantityDenominator: 1,
        unitPriceMinor: line.packCostMinor,
        usStateRateBps: null,
      });
      if (!priced.ok)
        return {
          ok: false,
          message: "This practice has no tax rate for that category.",
        };
      totals.push(priced.value.totalMinor);
    }
  }
  return {
    ok: true,
    bill: assessBill({
      lineTotalsMinor: totals,
      printedMinor: input.printedMinor,
      toleranceMinor: input.practice.billToleranceMinor,
    }),
  };
}

export function previewInvoice(
  delivery: Delivery,
  printedMinor: number,
  toleranceMinor: number,
): BillComparison {
  return assessSupplierInvoice({
    deliveryTotalsMinor: delivery.lines.map((line) => line.totalMinor),
    printedMinor,
    toleranceMinor,
  });
}

export function purchaseOrderCsv(input: {
  supplierName: string;
  createdAt: string;
  lines: readonly {
    name: string;
    clinicalUnit: string;
    packSize: number;
    orderedPacks: number;
    receivedPacks: number;
  }[];
}): string {
  const rows = [
    [
      "Supplier",
      "Created",
      "Item",
      "Clinical unit",
      "Pack size",
      "Ordered packs",
      "Received packs",
      "Remaining packs",
    ],
    ...input.lines.map((line) => [
      input.supplierName,
      input.createdAt,
      line.name,
      line.clinicalUnit,
      String(line.packSize),
      String(line.orderedPacks),
      String(line.receivedPacks),
      String(line.orderedPacks - line.receivedPacks),
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadText(
  filename: string,
  contents: string,
  type: string,
): void {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`;
  return safe;
}

function parseCatalogList(payload: unknown): CatalogItem[] {
  const body = record(payload, "catalog");
  return arrayOf(body.items, "catalog").map(parseCatalogItem);
}

function parseLotList(payload: unknown): LotItem[] {
  const body = record(payload, "lots");
  return arrayOf(body.lots, "lots").map(parseLot);
}

function parseDeliveryList(payload: unknown): Delivery[] {
  const body = record(payload, "deliveries");
  return arrayOf(body.deliveries, "deliveries").map(parseDelivery);
}

function parseDispenseList(payload: unknown): Dispense[] {
  const body = record(payload, "dispenses");
  return arrayOf(body.dispenses, "dispenses").map(parseDispense);
}

function parseDispensePayload(payload: unknown): Dispense {
  const body = record(payload, "dispense");
  return parseDispense(body.dispense);
}

function parseOrderList(payload: unknown): PurchaseOrder[] {
  const body = record(payload, "orders");
  return arrayOf(body.purchaseOrders, "orders").map(parseOrder);
}

export function parseOrderPayload(payload: unknown): PurchaseOrder {
  const body = record(payload, "order");
  return parseOrder(body.purchaseOrder);
}

function parseInvoiceList(payload: unknown): SupplierInvoice[] {
  const body = record(payload, "invoices");
  return arrayOf(body.invoices, "invoices").map(parseInvoice);
}

export function parseDeliveryPayload(payload: unknown): Delivery {
  const body = record(payload, "delivery");
  return parseDelivery(body.delivery);
}

export function parseOrderReceipt(payload: unknown): {
  purchaseOrder: PurchaseOrder;
  delivery: Delivery;
} {
  const body = record(payload, "receipt");
  return {
    purchaseOrder: parseOrder(body.purchaseOrder),
    delivery: parseDelivery(body.delivery),
  };
}

export function parseInvoicePayload(payload: unknown): SupplierInvoice {
  const body = record(payload, "invoice");
  return parseInvoice(body.invoice);
}

export function parseCatalogPayload(payload: unknown): CatalogItem {
  const body = record(payload, "catalog");
  return parseCatalogItem(body.item);
}

function parseMaterialClass(value: unknown): MaterialClass {
  if (typeof value === "string" && isMaterialClass(value)) return value;
  throw new ApiError(
    500,
    "bad_response",
    "The catalog response was not recognized.",
  );
}

export type WriteOffItem = {
  id: string;
  lotId: string;
  catalogItemId: string;
  roomId: string;
  lotCode: string;
  quantityClinicalUnits: number;
  valueMinor: number;
  reason: string;
  staffLabel: string;
  createdAt: string;
  remainingClinicalUnits: number;
};

export function loadWriteOffs(): Promise<WriteOffItem[]> {
  return api<unknown>("/api/write-offs").then((payload) => {
    const body = record(payload, "write-off");
    return arrayOf(body.writeOffs, "write-off").map(parseWriteOff);
  });
}

function parseWriteOff(value: unknown): WriteOffItem {
  const row = record(value, "write-off");
  return {
    id: text(row.id, "write-off"),
    lotId: text(row.lotId, "write-off"),
    catalogItemId: text(row.catalogItemId, "write-off"),
    roomId: text(row.roomId, "write-off"),
    lotCode: text(row.lotCode, "write-off"),
    quantityClinicalUnits: integer(row.quantityClinicalUnits, "write-off"),
    valueMinor: integer(row.valueMinor, "write-off"),
    reason: text(row.reason, "write-off"),
    staffLabel: text(row.staffLabel, "write-off"),
    createdAt: text(row.createdAt, "write-off"),
    remainingClinicalUnits: integer(row.remainingClinicalUnits, "write-off"),
  };
}

function parseCatalogItem(value: unknown): CatalogItem {
  const item = record(value, "catalog");
  const taxCategory = text(item.taxCategory, "catalog");
  if (taxCategory !== "medicine" && taxCategory !== "standard") {
    throw new ApiError(
      500,
      "bad_response",
      "The catalog response was not recognized.",
    );
  }
  const gtin = item.gtin;
  return {
    id: text(item.id, "catalog"),
    name: text(item.name, "catalog"),
    packSize: integer(item.packSize, "catalog"),
    clinicalUnit: text(item.clinicalUnit, "catalog"),
    taxCategory,
    materialClass: parseMaterialClass(item.materialClass),
    gtin: gtin === null ? null : text(gtin, "catalog"),
    reorderLevel: integer(item.reorderLevel, "catalog"),
    highRisk: bool(item.highRisk, "catalog"),
    starter: bool(item.starter, "catalog"),
  };
}

function parseLot(value: unknown): LotItem {
  const lot = record(value, "lot");
  return {
    id: text(lot.id, "lot"),
    roomId: text(lot.roomId, "lot"),
    catalogItemId: text(lot.catalogItemId, "lot"),
    itemName: text(lot.itemName, "lot"),
    lotCode: text(lot.lotCode, "lot"),
    clinicalUnits: integer(lot.clinicalUnits, "lot"),
    expiryDate: text(lot.expiryDate, "lot"),
    receivedAt: text(lot.receivedAt, "lot"),
    costPerClinicalUnitMinor: integer(lot.costPerClinicalUnitMinor, "lot"),
    quarantined: bool(lot.quarantined, "lot"),
    expired: bool(lot.expired, "lot"),
    deliveryId: text(lot.deliveryId, "lot"),
  };
}

function parseDelivery(value: unknown): Delivery {
  const delivery = record(value, "delivery");
  const supplierId = delivery.supplierId;
  const purchaseOrderId = delivery.purchaseOrderId;
  return {
    id: text(delivery.id, "delivery"),
    supplierId: supplierId === null ? null : text(supplierId, "delivery"),
    roomId: text(delivery.roomId, "delivery"),
    staffId: text(delivery.staffId, "delivery"),
    printedBillMinor: integer(delivery.printedBillMinor, "delivery"),
    computedMinor: integer(delivery.computedMinor, "delivery"),
    toleranceMinor: integer(delivery.toleranceMinor, "delivery"),
    absoluteGapMinor: integer(delivery.absoluteGapMinor, "delivery"),
    insideTolerance: bool(delivery.insideTolerance, "delivery"),
    createdAt: text(delivery.createdAt, "delivery"),
    purchaseOrderId:
      purchaseOrderId === null || purchaseOrderId === undefined
        ? null
        : text(purchaseOrderId, "delivery"),
    lines: arrayOf(delivery.lines, "delivery").map(parseDeliveryLine),
  };
}

function parseDeliveryLine(value: unknown): DeliveryLine {
  const line = record(value, "delivery");
  return {
    id: text(line.id, "delivery"),
    deliveryId: text(line.deliveryId, "delivery"),
    position: integer(line.position, "delivery"),
    catalogItemId: text(line.catalogItemId, "delivery"),
    lotId: text(line.lotId, "delivery"),
    buyPacks: integer(line.buyPacks, "delivery"),
    clinicalUnits: integer(line.clinicalUnits, "delivery"),
    packCostMinor: integer(line.packCostMinor, "delivery"),
    costPerClinicalUnitMinor: integer(
      line.costPerClinicalUnitMinor,
      "delivery",
    ),
    netMinor: integer(line.netMinor, "delivery"),
    taxMinor: integer(line.taxMinor, "delivery"),
    totalMinor: integer(line.totalMinor, "delivery"),
  };
}

function parseDispense(value: unknown): Dispense {
  const dispense = record(value, "dispense");
  const witnessId = dispense.witnessId;
  const undoneAt = dispense.undoneAt;
  return {
    id: text(dispense.id, "dispense"),
    catalogItemId: text(dispense.catalogItemId, "dispense"),
    roomId: text(dispense.roomId, "dispense"),
    quantityClinicalUnits: integer(dispense.quantityClinicalUnits, "dispense"),
    savedAt: text(dispense.savedAt, "dispense"),
    undoUntil: text(dispense.undoUntil, "dispense"),
    asOfDate: text(dispense.asOfDate, "dispense"),
    dispenserId: text(dispense.dispenserId, "dispense"),
    dispenserLabel:
      typeof dispense.dispenserLabel === "string"
        ? dispense.dispenserLabel
        : "",
    highRisk: bool(dispense.highRisk, "dispense"),
    witnessId: witnessId === null ? null : text(witnessId, "dispense"),
    undone: bool(dispense.undone, "dispense"),
    undoneAt: undoneAt === null ? null : text(undoneAt, "dispense"),
    idempotencyKey: text(dispense.idempotencyKey, "dispense"),
    draws: arrayOf(dispense.draws, "dispense").map(parseDraw),
  };
}

function parseDraw(value: unknown): DispenseDraw {
  const draw = record(value, "dispense");
  return {
    lotId: text(draw.lotId, "dispense"),
    clinicalUnits: integer(draw.clinicalUnits, "dispense"),
  };
}

function parseOrder(value: unknown): PurchaseOrder {
  const order = record(value, "order");
  return {
    id: text(order.id, "order"),
    supplierId: text(order.supplierId, "order"),
    createdAt: text(order.createdAt, "order"),
    open: bool(order.open, "order"),
    lines: arrayOf(order.lines, "order").map(parseOrderLine),
  };
}

function parseOrderLine(value: unknown): OrderLine {
  const line = record(value, "order");
  return {
    id: text(line.id, "order"),
    purchaseOrderId: text(line.purchaseOrderId, "order"),
    position: integer(line.position, "order"),
    catalogItemId: text(line.catalogItemId, "order"),
    orderedPacks: integer(line.orderedPacks, "order"),
    receivedPacks: integer(line.receivedPacks, "order"),
  };
}

function parseInvoice(value: unknown): SupplierInvoice {
  const invoice = record(value, "invoice");
  const acceptedAt = invoice.acceptedAt;
  return {
    id: text(invoice.id, "invoice"),
    supplierId: text(invoice.supplierId, "invoice"),
    deliveryId: text(invoice.deliveryId, "invoice"),
    reference: text(invoice.reference, "invoice"),
    printedMinor: integer(invoice.printedMinor, "invoice"),
    computedMinor: integer(invoice.computedMinor, "invoice"),
    toleranceMinor: integer(invoice.toleranceMinor, "invoice"),
    absoluteGapMinor: integer(invoice.absoluteGapMinor, "invoice"),
    insideTolerance: bool(invoice.insideTolerance, "invoice"),
    accepted: bool(invoice.accepted, "invoice"),
    acceptedAt: acceptedAt === null ? null : text(acceptedAt, "invoice"),
    createdAt: text(invoice.createdAt, "invoice"),
    lines: arrayOf(invoice.lines, "invoice").map(parseDeliveryLine),
  };
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value as Record<string, unknown>;
}

function arrayOf(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value))
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  return value;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== "boolean")
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  return value;
}

function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value;
}

function parseRecallPayload(payload: unknown): RecallResult {
  const body = record(payload, "recall");
  return parseRecall(body.recall);
}

function parseRecall(value: unknown): RecallResult {
  const recall = record(value, "recall");
  return {
    lotCode: text(recall.lotCode, "recall"),
    inGroup: bool(recall.inGroup, "recall"),
    byRoom: arrayOf(recall.byRoom, "recall").map(parseRecallRoom),
    byPractice: arrayOf(recall.byPractice, "recall").map(parseRecallPractice),
  };
}

function parseRecallRoom(value: unknown): RecallRoomBalance {
  const row = record(value, "recall");
  return {
    practiceId: text(row.practiceId, "recall"),
    practiceName: text(row.practiceName, "recall"),
    roomId: text(row.roomId, "recall"),
    roomName: text(row.roomName, "recall"),
    clinicalUnits: integer(row.clinicalUnits, "recall"),
  };
}

function parseRecallPractice(value: unknown): RecallPracticeBalance {
  const row = record(value, "recall");
  return {
    practiceId: text(row.practiceId, "recall"),
    practiceName: text(row.practiceName, "recall"),
    clinicalUnits: integer(row.clinicalUnits, "recall"),
  };
}

function parseGroupPayload(payload: unknown): GroupView | null {
  const body = record(payload, "group");
  if (body.group === null) return null;
  const group = record(body.group, "group");
  const code = group.code;
  return {
    id: text(group.id, "group"),
    name: text(group.name, "group"),
    code: code === null ? null : text(code, "group"),
    members: arrayOf(group.members, "group").map(parseGroupMember),
  };
}

function parseGroupMember(value: unknown): GroupMemberView {
  const member = record(value, "group");
  return {
    practiceId: text(member.practiceId, "group"),
    code: text(member.code, "group"),
    legalName: text(member.legalName, "group"),
    tradingName: text(member.tradingName, "group"),
  };
}

function parseAuditList(payload: unknown): AuditEvent[] {
  const body = record(payload, "audit");
  return arrayOf(body.events, "audit").map(parseAuditEvent);
}

function parseAuditEvent(value: unknown): AuditEvent {
  const event = record(value, "audit");
  const roomId = event.roomId;
  return {
    id: text(event.id, "audit"),
    at: text(event.at, "audit"),
    staffLabel: text(event.staffLabel, "audit"),
    roleLabel: text(event.roleLabel, "audit"),
    roomId: roomId === null ? null : text(roomId, "audit"),
    action: text(event.action, "audit"),
    detail: parseDetail(event.detail),
  };
}

function parseDetail(
  value: unknown,
): Record<string, string | number | boolean | null> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  const detail: Record<string, string | number | boolean | null> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof entry === "string" ||
      typeof entry === "boolean" ||
      entry === null
    ) {
      detail[key] = entry;
    } else if (typeof entry === "number" && Number.isFinite(entry)) {
      detail[key] = entry;
    }
  }
  return detail;
}

function parseTransferPayload(payload: unknown): TransferResult {
  const body = record(payload, "transfer");
  const transfer = record(body.transfer, "transfer");
  return {
    id: text(transfer.id, "transfer"),
    sourceLotId: text(transfer.sourceLotId, "transfer"),
    destinationLotId: text(transfer.destinationLotId, "transfer"),
    quantityClinicalUnits: integer(transfer.quantityClinicalUnits, "transfer"),
    lotCode: text(transfer.lotCode, "transfer"),
    expiryDate: text(transfer.expiryDate, "transfer"),
    costPerClinicalUnitMinor: integer(
      transfer.costPerClinicalUnitMinor,
      "transfer",
    ),
    sourceRoomId: text(transfer.sourceRoomId, "transfer"),
    destinationPracticeId: text(transfer.destinationPracticeId, "transfer"),
    destinationRoomId: text(transfer.destinationRoomId, "transfer"),
  };
}

export function roomName(rooms: readonly RoomRecord[], roomId: string): string {
  return rooms.find((room) => room.id === roomId)?.name ?? "Room";
}
