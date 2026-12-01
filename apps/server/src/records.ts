import {
  UNDO_WINDOW_MS,
  isMaterialClass,
  parseInstantMs,
  type Capability,
  type MaterialCategory,
  type MaterialClass,
  type PricedComponent,
  type Role,
  type StockLot,
  type TaxComponentCode,
  type TaxPresetRow,
} from "@dentax/domain";
import { isCapability, isMaterialCategory } from "./schemas.ts";
import { flag, integer, text, textOrNull, type SqlRow } from "./rows.ts";
import { HttpError } from "./http-error.ts";

export interface PracticeRecord {
  readonly id: string;
  readonly code: string;
  readonly country: string;
  readonly currency: string;
  readonly minorUnitExponent: number;
  readonly billToleranceMinor: number;
  readonly legalName: string;
  readonly tradingName: string;
  readonly documentAddress: string;
  readonly state: string;
  readonly passphraseHash: string;
  readonly createdAt: string;
}

export interface PracticePublic {
  readonly id: string;
  readonly code: string;
  readonly country: string;
  readonly currency: string;
  readonly minorUnitExponent: number;
  readonly billToleranceMinor: number;
  readonly legalName: string;
  readonly tradingName: string;
  readonly documentAddress: string;
  readonly state: string;
}

export interface StaffRecord {
  readonly id: string;
  readonly practiceId: string;
  readonly label: string;
  readonly roleId: string;
  readonly roleLabel: string;
  readonly pinHash: string;
  readonly failedAttempts: number;
  readonly locked: boolean;
  readonly createdAt: string;
}

export interface StaffPublic {
  readonly id: string;
  readonly label: string;
  readonly roleId: string;
  readonly roleLabel: string;
  readonly locked: boolean;
}

export interface RoomRecord {
  readonly id: string;
  readonly name: string;
}

export interface SupplierRecord {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly defaultTaxCategory: string | null;
}

export interface CatalogRecord {
  readonly id: string;
  readonly name: string;
  readonly packSize: number;
  readonly clinicalUnit: string;
  readonly taxCategory: MaterialCategory;
  readonly materialClass: MaterialClass;
  readonly gtin: string | null;
  readonly reorderLevel: number;
  readonly highRisk: boolean;
  readonly starter: boolean;
}

export interface LotRecord {
  readonly id: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly material: string;
  readonly lotCode: string;
  readonly clinicalUnits: number;
  readonly expiryDate: string;
  readonly receivedAt: string;
  readonly costPerClinicalUnitMinor: number;
  readonly quarantined: boolean;
  readonly deliveryId: string;
}

export interface LotPublic {
  readonly id: string;
  readonly roomId: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly lotCode: string;
  readonly clinicalUnits: number;
  readonly expiryDate: string;
  readonly receivedAt: string;
  readonly costPerClinicalUnitMinor: number;
  readonly quarantined: boolean;
  readonly expired: boolean;
  readonly deliveryId: string;
}

export interface DeliveryLineRecord {
  readonly id: string;
  readonly deliveryId: string;
  readonly position: number;
  readonly catalogItemId: string;
  readonly lotId: string;
  readonly buyPacks: number;
  readonly clinicalUnits: number;
  readonly packCostMinor: number;
  readonly costPerClinicalUnitMinor: number;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly totalMinor: number;
  readonly components: readonly PricedComponent[];
}

export interface DeliveryRecord {
  readonly id: string;
  readonly supplierId: string | null;
  readonly roomId: string;
  readonly staffId: string;
  readonly printedBillMinor: number;
  readonly computedMinor: number;
  readonly toleranceMinor: number;
  readonly absoluteGapMinor: number;
  readonly insideTolerance: boolean;
  readonly createdAt: string;
  readonly purchaseOrderId: string | null;
}

export interface DeliveryPublic extends DeliveryRecord {
  readonly lines: readonly DeliveryLineRecord[];
}

export interface DispenseRow {
  readonly id: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly catalogItemId: string;
  readonly material: string;
  readonly quantity: number;
  readonly savedAt: string;
  readonly asOfDate: string;
  readonly dispenserId: string;
  readonly dispenserLabel: string;
  readonly highRisk: boolean;
  readonly witnessId: string | null;
  readonly undone: boolean;
  readonly undoneAt: string | null;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly statusCode: number;
  readonly responseJson: string;
}

export interface DrawRow {
  readonly position: number;
  readonly lotId: string;
  readonly clinicalUnits: number;
}

export interface DispensePublic {
  readonly id: string;
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly quantityClinicalUnits: number;
  readonly savedAt: string;
  readonly undoUntil: string;
  readonly asOfDate: string;
  readonly dispenserId: string;
  readonly dispenserLabel: string;
  readonly highRisk: boolean;
  readonly witnessId: string | null;
  readonly undone: boolean;
  readonly undoneAt: string | null;
  readonly idempotencyKey: string;
  readonly draws: readonly { lotId: string; clinicalUnits: number }[];
}

export interface PurchaseOrderLineRecord {
  readonly id: string;
  readonly purchaseOrderId: string;
  readonly position: number;
  readonly catalogItemId: string;
  readonly orderedPacks: number;
  readonly receivedPacks: number;
}

export interface PurchaseOrderPublic {
  readonly id: string;
  readonly supplierId: string;
  readonly createdAt: string;
  readonly open: boolean;
  readonly lines: readonly PurchaseOrderLineRecord[];
}

export interface InvoicePublic {
  readonly id: string;
  readonly supplierId: string;
  readonly deliveryId: string;
  readonly reference: string;
  readonly printedMinor: number;
  readonly computedMinor: number;
  readonly toleranceMinor: number;
  readonly absoluteGapMinor: number;
  readonly insideTolerance: boolean;
  readonly accepted: boolean;
  readonly acceptedAt: string | null;
  readonly createdAt: string;
  readonly lines: readonly DeliveryLineRecord[];
}

export interface AuditPublic {
  readonly id: string;
  readonly at: string;
  readonly staffId: string | null;
  readonly staffLabel: string;
  readonly roleLabel: string;
  readonly roomId: string | null;
  readonly action: string;
  readonly detail: Record<string, unknown>;
}

export function parsePractice(row: SqlRow): PracticeRecord {
  return {
    id: text(row, "id"),
    code: text(row, "code"),
    country: text(row, "country"),
    currency: text(row, "currency"),
    minorUnitExponent: integer(row, "minor_unit_exponent"),
    billToleranceMinor: integer(row, "bill_tolerance_minor"),
    legalName: text(row, "legal_name"),
    tradingName: text(row, "trading_name"),
    documentAddress: text(row, "document_address"),
    state: text(row, "region_state"),
    passphraseHash: text(row, "passphrase_hash"),
    createdAt: text(row, "created_at"),
  };
}

export function toPublicPractice(practice: PracticeRecord): PracticePublic {
  return {
    id: practice.id,
    code: practice.code,
    country: practice.country,
    currency: practice.currency,
    minorUnitExponent: practice.minorUnitExponent,
    billToleranceMinor: practice.billToleranceMinor,
    legalName: practice.legalName,
    tradingName: practice.tradingName,
    documentAddress: practice.documentAddress,
    state: practice.state,
  };
}

export function parseStaff(row: SqlRow): StaffRecord {
  return {
    id: text(row, "id"),
    practiceId: text(row, "practice_id"),
    label: text(row, "label"),
    roleId: text(row, "role_id"),
    roleLabel: text(row, "role_label"),
    pinHash: text(row, "pin_hash"),
    failedAttempts: integer(row, "failed_attempts"),
    locked: flag(row, "locked"),
    createdAt: text(row, "created_at"),
  };
}

export function toStaffPublic(staff: StaffRecord): StaffPublic {
  return {
    id: staff.id,
    label: staff.label,
    roleId: staff.roleId,
    roleLabel: staff.roleLabel,
    locked: staff.locked,
  };
}

export function parseRole(row: SqlRow): Role {
  return {
    id: text(row, "id"),
    label: text(row, "label"),
    capabilities: parseCapabilities(text(row, "capabilities_json")),
  };
}

export function parseRoom(row: SqlRow): RoomRecord {
  return { id: text(row, "id"), name: text(row, "name") };
}

export function parseSupplier(row: SqlRow): SupplierRecord {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    currency: text(row, "currency"),
    defaultTaxCategory: textOrNull(row, "default_tax_category"),
  };
}

export function parseCatalog(row: SqlRow): CatalogRecord {
  const taxCategory = text(row, "tax_category");
  if (!isMaterialCategory(taxCategory)) {
    throw new HttpError(500, "bad_catalog", "Stored tax category is invalid.");
  }
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    packSize: integer(row, "pack_size"),
    clinicalUnit: text(row, "clinical_unit"),
    taxCategory,
    materialClass: assertMaterialClass(text(row, "material_class")),
    gtin: textOrNull(row, "gtin"),
    reorderLevel: integer(row, "reorder_level"),
    highRisk: flag(row, "high_risk"),
    starter: flag(row, "starter"),
  };
}

export function parseLot(row: SqlRow): LotRecord {
  return {
    id: text(row, "id"),
    practiceId: text(row, "practice_id"),
    roomId: text(row, "room_id"),
    catalogItemId: text(row, "catalog_item_id"),
    itemName: text(row, "item_name"),
    material: text(row, "material"),
    lotCode: text(row, "lot_code"),
    clinicalUnits: integer(row, "clinical_units"),
    expiryDate: text(row, "expiry_date"),
    receivedAt: text(row, "received_at"),
    costPerClinicalUnitMinor: integer(row, "cost_per_clinical_unit_minor"),
    quarantined: flag(row, "quarantined"),
    deliveryId: text(row, "delivery_id"),
  };
}

export function toStockLot(lot: LotRecord): StockLot {
  return {
    id: lot.id,
    material: lot.material,
    lotCode: lot.lotCode,
    practiceId: lot.practiceId,
    roomId: lot.roomId,
    clinicalUnits: lot.clinicalUnits,
    expiryDate: lot.expiryDate,
    receivedAt: lot.receivedAt,
  };
}

export function presentLot(lot: LotRecord, expired: boolean): LotPublic {
  return {
    id: lot.id,
    roomId: lot.roomId,
    catalogItemId: lot.catalogItemId,
    itemName: lot.itemName,
    lotCode: lot.lotCode,
    clinicalUnits: lot.clinicalUnits,
    expiryDate: lot.expiryDate,
    receivedAt: lot.receivedAt,
    costPerClinicalUnitMinor: lot.costPerClinicalUnitMinor,
    quarantined: lot.quarantined,
    expired,
    deliveryId: lot.deliveryId,
  };
}

export function parseTax(row: SqlRow): TaxPresetRow {
  const category = text(row, "category");
  const component = text(row, "component");
  if (!isMaterialCategory(category) || !isTaxComponent(component)) {
    throw new HttpError(500, "bad_tax", "Stored tax rate is invalid.");
  }
  return {
    id: text(row, "id"),
    country: text(row, "country"),
    category,
    label: text(row, "label"),
    basisPoints: integer(row, "basis_points"),
    component,
  };
}

export function parseDelivery(row: SqlRow): DeliveryRecord {
  return {
    id: text(row, "id"),
    supplierId: textOrNull(row, "supplier_id"),
    roomId: text(row, "room_id"),
    staffId: text(row, "staff_id"),
    printedBillMinor: integer(row, "printed_bill_minor"),
    computedMinor: integer(row, "computed_minor"),
    toleranceMinor: integer(row, "tolerance_minor"),
    absoluteGapMinor: integer(row, "absolute_gap_minor"),
    insideTolerance: flag(row, "inside_tolerance"),
    createdAt: text(row, "created_at"),
    purchaseOrderId: textOrNull(row, "purchase_order_id"),
  };
}

export function parsePurchaseOrderLine(row: SqlRow): PurchaseOrderLineRecord {
  return {
    id: text(row, "id"),
    purchaseOrderId: text(row, "purchase_order_id"),
    position: integer(row, "position"),
    catalogItemId: text(row, "catalog_item_id"),
    orderedPacks: integer(row, "ordered_packs"),
    receivedPacks: integer(row, "received_packs"),
  };
}

export function parseInvoiceRow(row: SqlRow): Omit<InvoicePublic, "lines"> {
  return {
    id: text(row, "id"),
    supplierId: text(row, "supplier_id"),
    deliveryId: text(row, "delivery_id"),
    reference: text(row, "reference_text"),
    printedMinor: integer(row, "printed_minor"),
    computedMinor: integer(row, "computed_minor"),
    toleranceMinor: integer(row, "tolerance_minor"),
    absoluteGapMinor: integer(row, "absolute_gap_minor"),
    insideTolerance: flag(row, "inside_tolerance"),
    accepted: flag(row, "accepted"),
    acceptedAt: textOrNull(row, "accepted_at"),
    createdAt: text(row, "created_at"),
  };
}

export function parseDeliveryLine(row: SqlRow): DeliveryLineRecord {
  return {
    id: text(row, "id"),
    deliveryId: text(row, "delivery_id"),
    position: integer(row, "position"),
    catalogItemId: text(row, "catalog_item_id"),
    lotId: text(row, "lot_id"),
    buyPacks: integer(row, "buy_packs"),
    clinicalUnits: integer(row, "clinical_units"),
    packCostMinor: integer(row, "pack_cost_minor"),
    costPerClinicalUnitMinor: integer(row, "cost_per_clinical_unit_minor"),
    netMinor: integer(row, "net_minor"),
    taxMinor: integer(row, "tax_minor"),
    totalMinor: integer(row, "total_minor"),
    components: parseComponents(text(row, "components_json")),
  };
}

export function parseDispense(row: SqlRow): DispenseRow {
  return {
    id: text(row, "id"),
    practiceId: text(row, "practice_id"),
    roomId: text(row, "room_id"),
    catalogItemId: text(row, "catalog_item_id"),
    material: text(row, "material"),
    quantity: integer(row, "quantity"),
    savedAt: text(row, "saved_at"),
    asOfDate: text(row, "as_of_date"),
    dispenserId: text(row, "dispenser_id"),
    dispenserLabel: textOrNull(row, "dispenser_label") ?? "Staff",
    highRisk: flag(row, "high_risk"),
    witnessId: textOrNull(row, "witness_id"),
    undone: flag(row, "undone"),
    undoneAt: textOrNull(row, "undone_at"),
    idempotencyKey: text(row, "idempotency_key"),
    requestHash: text(row, "request_hash"),
    statusCode: integer(row, "status_code"),
    responseJson: text(row, "response_json"),
  };
}

export function parseDraw(row: SqlRow): DrawRow {
  return {
    position: integer(row, "position"),
    lotId: text(row, "lot_id"),
    clinicalUnits: integer(row, "clinical_units"),
  };
}

export function presentDispense(
  row: DispenseRow,
  draws: readonly DrawRow[],
): DispensePublic {
  return {
    id: row.id,
    catalogItemId: row.catalogItemId,
    roomId: row.roomId,
    quantityClinicalUnits: row.quantity,
    savedAt: row.savedAt,
    undoUntil: new Date(
      parseInstantMs(row.savedAt) + UNDO_WINDOW_MS,
    ).toISOString(),
    asOfDate: row.asOfDate,
    dispenserId: row.dispenserId,
    dispenserLabel: row.dispenserLabel,
    highRisk: row.highRisk,
    witnessId: row.witnessId,
    undone: row.undone,
    undoneAt: row.undoneAt,
    idempotencyKey: row.idempotencyKey,
    draws: draws.map((draw) => ({
      lotId: draw.lotId,
      clinicalUnits: draw.clinicalUnits,
    })),
  };
}

export function parseAudit(row: SqlRow): AuditPublic {
  const parsed: unknown = JSON.parse(text(row, "detail_json"));
  const detail =
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  return {
    id: text(row, "id"),
    at: text(row, "at"),
    staffId: textOrNull(row, "staff_id"),
    staffLabel: text(row, "staff_label"),
    roleLabel: text(row, "role_label"),
    roomId: textOrNull(row, "room_id"),
    action: text(row, "action"),
    detail,
  };
}

function assertMaterialClass(value: string): MaterialClass {
  if (!isMaterialClass(value)) {
    throw new HttpError(
      500,
      "bad_catalog",
      "Stored material class is invalid.",
    );
  }
  return value;
}

function parseCapabilities(json: string): Capability[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new HttpError(500, "bad_role", "Stored role is invalid.");
  }
  const capabilities: Capability[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "string" || !isCapability(entry)) {
      throw new HttpError(500, "bad_role", "Stored role is invalid.");
    }
    capabilities.push(entry);
  }
  return capabilities;
}

function parseComponents(json: string): PricedComponent[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new HttpError(500, "bad_row", "Tax components are invalid.");
  }
  return parsed.map((entry) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new HttpError(500, "bad_row", "Tax components are invalid.");
    }
    const record = entry as Record<string, unknown>;
    return {
      code: requiredString(record.code),
      numerator: requiredInteger(record.numerator),
      denominator: requiredInteger(record.denominator),
      minor: requiredInteger(record.minor),
    };
  });
}

function requiredString(value: unknown): string {
  if (typeof value !== "string") {
    throw new HttpError(500, "bad_row", "Tax components are invalid.");
  }
  return value;
}

function requiredInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new HttpError(500, "bad_row", "Tax components are invalid.");
  }
  return value;
}

function isTaxComponent(value: string): value is TaxComponentCode {
  return value === "VAT" || value === "sales_tax";
}
