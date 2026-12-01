import { createHash, randomUUID } from "node:crypto";
import {
  UNDO_WINDOW_MS,
  assessBill,
  commitDispense,
  inDateClinicalUnits,
  isExpired,
  needsReorder,
  normalizeGtin,
  parseInstantMs,
  planClinicalMove,
  postDelivery,
  priceIndiaLine,
  pricePresetLine,
  recallByLotCode,
  undoDispense,
  isMaterialClass,
  planWriteOff,
  type DispenseRecord,
  type MaterialCategory,
  type MaterialClass,
  type PricedLine,
  type Role,
} from "@dentax/domain";
import type { DatabaseSync } from "node:sqlite";
import { civilDate, instant } from "./clock.ts";
import { hashesEqual } from "./cookies.ts";
import { appendAudit, sqlAll, sqlGet, sqlRun, withTransaction } from "./db.ts";
import {
  practiceIdsInGroup,
  practiceLabel,
  requireGroupPeer,
} from "./group-service.ts";
import { finish } from "./guard.ts";
import { failResult, HttpError } from "./http-error.ts";
import type { Actor } from "./practice-service.ts";
import { findPractice } from "./practice-service.ts";
import {
  parseAudit,
  parseCatalog,
  parseDelivery,
  parseDeliveryLine,
  parseDispense,
  parseDraw,
  parseLot,
  parseRoom,
  parseSupplier,
  presentDispense,
  presentLot,
  toPublicPractice,
  toStockLot,
  type AuditPublic,
  type CatalogRecord,
  type DeliveryLineRecord,
  type DeliveryPublic,
  type DeliveryRecord,
  type DispensePublic,
  type DispenseRow,
  type DrawRow,
  type LotPublic,
  type LotRecord,
  type RoomRecord,
  type StaffRecord,
  type SupplierRecord,
} from "./records.ts";
import { integer, text, type SqlRow } from "./rows.ts";
import { isMaterialCategory } from "./schemas.ts";
import { starterMaterials } from "./starter.ts";

const CATALOG_COLUMNS = `id, name, pack_size, clinical_unit, tax_category, material_class, gtin, reorder_level, high_risk, starter`;

const DISPENSE_SQL = `SELECT id, practice_id, room_id, catalog_item_id, material, quantity, saved_at, as_of_date, dispenser_id,
  (SELECT label FROM staff WHERE staff.id = dispenses.dispenser_id AND staff.practice_id = dispenses.practice_id) AS dispenser_label,
  high_risk, witness_id, undone, undone_at, idempotency_key, request_hash, status_code, response_json
  FROM dispenses`;

const LOT_SQL = `SELECT lots.id, lots.practice_id, lots.room_id, lots.catalog_item_id, catalog_items.name AS item_name,
  lots.material, lots.lot_code, lots.clinical_units, lots.expiry_date, lots.received_at,
  lots.cost_per_clinical_unit_minor, lots.quarantined, lots.delivery_id
  FROM lots
  JOIN catalog_items ON catalog_items.id = lots.catalog_item_id AND catalog_items.practice_id = lots.practice_id`;

export interface CatalogInput {
  readonly name: string;
  readonly packSize: number;
  readonly clinicalUnit: string;
  readonly taxCategory: string;
  readonly materialClass: string;
  readonly gtin: string | null;
  readonly reorderLevel: number;
  readonly highRisk: boolean;
}

export interface CatalogPatch {
  name?: string;
  packSize?: number;
  clinicalUnit?: string;
  taxCategory?: string;
  materialClass?: string;
  gtin?: string | null;
  reorderLevel?: number;
  highRisk?: boolean;
}

export interface DeliveryInput {
  readonly supplierId?: string;
  readonly roomId: string;
  readonly printedBillMinor: number;
  readonly supplierState: string | null;
  readonly lines: readonly {
    readonly catalogItemId: string;
    readonly buyPacks: number;
    readonly lotCode: string;
    readonly expiryDate: string;
    readonly packCostMinor: number;
    readonly slabBasisPoints: number | null;
  }[];
}

export interface DispenseInput {
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly quantityClinicalUnits: number;
  readonly asOfDate: string | null;
  readonly witnessId: string | null;
}

export interface PurchaseLine {
  readonly catalogItemId: string;
  readonly name: string;
  readonly clinicalUnit: string;
  readonly packSize: number;
  readonly taxCategory: MaterialCategory;
  readonly onHandClinicalUnits: number;
  readonly reorderLevel: number;
  readonly shortfallClinicalUnits: number;
}

export function listRooms(db: DatabaseSync, practiceId: string): RoomRecord[] {
  return sqlAll(
    db,
    `SELECT id, name FROM rooms WHERE practice_id = ? ORDER BY name`,
    [practiceId],
  ).map(parseRoom);
}

export function createRoom(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  name: string,
  now: Date,
): RoomRecord {
  return finish(() =>
    withTransaction(db, () => {
      const id = randomUUID();
      sqlRun(
        db,
        `INSERT INTO rooms (id, practice_id, name, created_at) VALUES (?, ?, ?, ?)`,
        [id, practiceId, name, instant(now)],
      );
      audit(db, practiceId, actor, now, null, "room.created", { roomId: id });
      return { id, name };
    }),
  );
}

export function updateRoom(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  roomId: string,
  name: string,
  now: Date,
): RoomRecord {
  return finish(() =>
    withTransaction(db, () => {
      const changes = sqlRun(
        db,
        `UPDATE rooms SET name = ? WHERE id = ? AND practice_id = ?`,
        [name, roomId, practiceId],
      );
      if (changes !== 1) {
        throw new HttpError(404, "not_found", "That room was not found.");
      }
      audit(db, practiceId, actor, now, roomId, "room.updated", { roomId });
      return { id: roomId, name };
    }),
  );
}

export function deleteRoom(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  roomId: string,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      const changes = sqlRun(
        db,
        `DELETE FROM rooms WHERE id = ? AND practice_id = ?`,
        [roomId, practiceId],
      );
      if (changes !== 1) {
        throw new HttpError(404, "not_found", "That room was not found.");
      }
      audit(db, practiceId, actor, now, roomId, "room.deleted", { roomId });
    }),
  );
}

export function listSuppliers(
  db: DatabaseSync,
  practiceId: string,
): SupplierRecord[] {
  return sqlAll(
    db,
    `SELECT id, name, currency, default_tax_category FROM suppliers WHERE practice_id = ? ORDER BY name`,
    [practiceId],
  ).map(parseSupplier);
}

export function createSupplier(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: { name: string; currency: string; defaultTaxCategory: string | null },
  now: Date,
): SupplierRecord {
  const defaultTaxCategory = assertOptionalCategory(input.defaultTaxCategory);
  return finish(() =>
    withTransaction(db, () => {
      const id = randomUUID();
      sqlRun(
        db,
        `INSERT INTO suppliers (id, practice_id, name, currency, default_tax_category, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          practiceId,
          input.name,
          input.currency.toUpperCase(),
          defaultTaxCategory,
          instant(now),
        ],
      );
      audit(db, practiceId, actor, now, null, "supplier.created", {
        supplierId: id,
      });
      return {
        id,
        name: input.name,
        currency: input.currency.toUpperCase(),
        defaultTaxCategory,
      };
    }),
  );
}

export function updateSupplier(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  supplierId: string,
  patch: {
    name?: string;
    currency?: string;
    defaultTaxCategory?: string | null;
  },
  now: Date,
): SupplierRecord {
  return finish(() =>
    withTransaction(db, () => {
      const current = findSupplier(db, practiceId, supplierId);
      if (current === undefined) {
        throw new HttpError(404, "not_found", "That supplier was not found.");
      }
      const next = {
        name: patch.name ?? current.name,
        currency: (patch.currency ?? current.currency).toUpperCase(),
        defaultTaxCategory:
          patch.defaultTaxCategory === undefined
            ? current.defaultTaxCategory
            : assertOptionalCategory(patch.defaultTaxCategory),
      };
      sqlRun(
        db,
        `UPDATE suppliers SET name = ?, currency = ?, default_tax_category = ? WHERE id = ? AND practice_id = ?`,
        [
          next.name,
          next.currency,
          next.defaultTaxCategory,
          supplierId,
          practiceId,
        ],
      );
      audit(db, practiceId, actor, now, null, "supplier.updated", {
        supplierId,
      });
      return { id: supplierId, ...next };
    }),
  );
}

export function deleteSupplier(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  supplierId: string,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      const changes = sqlRun(
        db,
        `DELETE FROM suppliers WHERE id = ? AND practice_id = ?`,
        [supplierId, practiceId],
      );
      if (changes !== 1) {
        throw new HttpError(404, "not_found", "That supplier was not found.");
      }
      audit(db, practiceId, actor, now, null, "supplier.deleted", {
        supplierId,
      });
    }),
  );
}

export function listCatalog(
  db: DatabaseSync,
  practiceId: string,
): CatalogRecord[] {
  return sqlAll(
    db,
    `SELECT ${CATALOG_COLUMNS} FROM catalog_items WHERE practice_id = ? ORDER BY name`,
    [practiceId],
  ).map(parseCatalog);
}

export function getCatalog(
  db: DatabaseSync,
  practiceId: string,
  itemId: string,
): CatalogRecord {
  const item = findCatalog(db, practiceId, itemId);
  if (item === undefined) {
    throw new HttpError(404, "not_found", "That catalog item was not found.");
  }
  return item;
}

export function createCatalogItem(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: CatalogInput,
  now: Date,
): CatalogRecord {
  return finish(() =>
    withTransaction(db, () =>
      insertCatalog(db, practiceId, actor, input, false, now),
    ),
  );
}

export function updateCatalogItem(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  itemId: string,
  patch: CatalogPatch,
  now: Date,
): CatalogRecord {
  return finish(() =>
    withTransaction(db, () => {
      const current = findCatalog(db, practiceId, itemId);
      if (current === undefined) {
        throw new HttpError(
          404,
          "not_found",
          "That catalog item was not found.",
        );
      }
      const next: CatalogInput & { starter: boolean } = {
        name: patch.name ?? current.name,
        packSize: patch.packSize ?? current.packSize,
        clinicalUnit: patch.clinicalUnit ?? current.clinicalUnit,
        taxCategory: patch.taxCategory ?? current.taxCategory,
        materialClass: patch.materialClass ?? current.materialClass,
        gtin:
          patch.gtin === undefined ? current.gtin : canonicalGtin(patch.gtin),
        reorderLevel: patch.reorderLevel ?? current.reorderLevel,
        highRisk: patch.highRisk ?? current.highRisk,
        starter: current.starter,
      };
      const category = assertCategory(next.taxCategory);
      const materialClass = assertMaterialClass(next.materialClass);
      sqlRun(
        db,
        `UPDATE catalog_items SET name = ?, pack_size = ?, clinical_unit = ?, tax_category = ?, material_class = ?, gtin = ?,
          reorder_level = ?, high_risk = ? WHERE id = ? AND practice_id = ?`,
        [
          next.name,
          next.packSize,
          next.clinicalUnit,
          category,
          materialClass,
          next.gtin,
          next.reorderLevel,
          next.highRisk ? 1 : 0,
          itemId,
          practiceId,
        ],
      );
      audit(db, practiceId, actor, now, null, "catalog.updated", {
        catalogItemId: itemId,
      });
      return { ...current, ...next, taxCategory: category, materialClass };
    }),
  );
}

export function deleteCatalogItem(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  itemId: string,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      const changes = sqlRun(
        db,
        `DELETE FROM catalog_items WHERE id = ? AND practice_id = ?`,
        [itemId, practiceId],
      );
      if (changes !== 1) {
        throw new HttpError(
          404,
          "not_found",
          "That catalog item was not found.",
        );
      }
      audit(db, practiceId, actor, now, null, "catalog.deleted", {
        catalogItemId: itemId,
      });
    }),
  );
}

export function loadStarterMaterials(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
): CatalogRecord[] {
  return finish(() =>
    withTransaction(db, () => {
      const existing = new Map(
        listCatalog(db, practiceId).map((item) => [item.name, item]),
      );
      const items: CatalogRecord[] = [];
      for (const seed of starterMaterials) {
        const found = existing.get(seed.name);
        if (found !== undefined) {
          items.push(found);
          continue;
        }
        items.push(
          insertCatalog(
            db,
            practiceId,
            actor,
            {
              name: seed.name,
              packSize: seed.packSize,
              clinicalUnit: seed.clinicalUnit,
              taxCategory: seed.taxCategory,
              materialClass: seed.materialClass,
              gtin: null,
              reorderLevel: seed.reorderLevel,
              highRisk: seed.highRisk,
            },
            true,
            now,
          ),
        );
      }
      audit(db, practiceId, actor, now, null, "catalog.starter_loaded", {
        count: items.length,
      });
      return items;
    }),
  );
}

export function listLots(
  db: DatabaseSync,
  practiceId: string,
  asOfDate: string,
): LotPublic[] {
  return finish(() =>
    listLotRecords(db, practiceId).map((lot) =>
      presentLot(lot, isExpired(lot.expiryDate, asOfDate)),
    ),
  );
}

export function getLot(
  db: DatabaseSync,
  practiceId: string,
  lotId: string,
  asOfDate: string,
): LotPublic {
  return finish(() => {
    const lot = findLot(db, practiceId, lotId);
    if (lot === undefined) {
      throw new HttpError(404, "not_found", "That lot was not found.");
    }
    return presentLot(lot, isExpired(lot.expiryDate, asOfDate));
  });
}

export function receiveDelivery(
  db: DatabaseSync,
  practiceId: string,
  staff: StaffRecord,
  role: Role,
  actor: Actor,
  input: DeliveryInput,
  now: Date,
): DeliveryPublic {
  return finish(() =>
    withTransaction(db, () =>
      writeDelivery(db, practiceId, staff, role, actor, input, now, null),
    ),
  );
}

export function writeDelivery(
  db: DatabaseSync,
  practiceId: string,
  staff: StaffRecord,
  role: Role,
  actor: Actor,
  input: DeliveryInput,
  now: Date,
  purchaseOrderId: string | null,
): DeliveryPublic {
  const practice = requirePractice(db, practiceId);
  const room = findRoom(db, practiceId, input.roomId);
  if (room === undefined) {
    throw new HttpError(404, "not_found", "That room was not found.");
  }
  let supplierId: string | null = null;
  if (input.supplierId !== undefined) {
    const supplier = findSupplier(db, practiceId, input.supplierId);
    if (supplier === undefined) {
      throw new HttpError(404, "not_found", "That supplier was not found.");
    }
    if (supplier.currency !== practice.currency) {
      throw new HttpError(
        409,
        "currency_mismatch",
        "The supplier currency does not match the practice currency.",
      );
    }
    supplierId = supplier.id;
  }
  const receivedAt = instant(now);
  const taxRows = sqlAll(
    db,
    `SELECT id, country, category, label, basis_points, component FROM tax_rates WHERE practice_id = ? ORDER BY id`,
    [practiceId],
  ).map((row) => {
    const category = textOf(row, "category");
    if (!isMaterialCategory(category)) {
      throw new HttpError(500, "bad_tax", "Stored tax rate is invalid.");
    }
    const component = assertTaxComponent(textOf(row, "component"));
    return {
      id: textOf(row, "id"),
      country: textOf(row, "country"),
      category,
      label: textOf(row, "label"),
      basisPoints: numberOf(row, "basis_points"),
      component,
    };
  });
  const prepared: PreparedLine[] = [];
  for (const line of input.lines) {
    const item = findCatalog(db, practiceId, line.catalogItemId);
    if (item === undefined) {
      throw new HttpError(404, "not_found", "That catalog item was not found.");
    }
    const lotId = randomUUID();
    const posted = postDelivery({
      role,
      buyPacks: line.buyPacks,
      clinicalUnitsPerPack: item.packSize,
      packCostMinor: line.packCostMinor,
      lot: {
        id: lotId,
        material: item.id,
        lotCode: line.lotCode,
        practiceId,
        roomId: room.id,
        expiryDate: line.expiryDate,
        receivedAt,
      },
    });
    if (!posted.ok) {
      throw failResult(posted.code);
    }
    const priced = priceReceivedLine(
      practice,
      taxRows,
      item.taxCategory,
      line,
      input.supplierState,
    );
    prepared.push({
      item,
      line,
      lotId,
      clinicalUnits: posted.value.lot.clinicalUnits,
      costPerClinicalUnitMinor: posted.value.costPerClinicalUnitMinor,
      priced,
    });
  }
  const bill = assessBill({
    lineTotalsMinor: prepared.map((line) => line.priced.totalMinor),
    printedMinor: input.printedBillMinor,
    toleranceMinor: practice.billToleranceMinor,
  });
  const deliveryId = randomUUID();
  const createdAt = instant(now);
  sqlRun(
    db,
    `INSERT INTO deliveries (
          id, practice_id, supplier_id, room_id, staff_id, printed_bill_minor, computed_minor,
          tolerance_minor, absolute_gap_minor, inside_tolerance, created_at, purchase_order_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      deliveryId,
      practiceId,
      supplierId,
      room.id,
      staff.id,
      bill.printedMinor,
      bill.computedMinor,
      bill.toleranceMinor,
      bill.absoluteGapMinor,
      bill.insideTolerance ? 1 : 0,
      createdAt,
      purchaseOrderId,
    ],
  );
  const lines: DeliveryLineRecord[] = [];
  for (const [position, row] of prepared.entries()) {
    const lineId = randomUUID();
    sqlRun(
      db,
      `INSERT INTO lots (
            id, practice_id, room_id, catalog_item_id, material, lot_code, clinical_units, expiry_date,
            received_at, cost_per_clinical_unit_minor, quarantined, delivery_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        row.lotId,
        practiceId,
        room.id,
        row.item.id,
        row.item.id,
        row.line.lotCode,
        row.clinicalUnits,
        row.line.expiryDate,
        receivedAt,
        row.costPerClinicalUnitMinor,
        deliveryId,
      ],
    );
    sqlRun(
      db,
      `INSERT INTO delivery_lines (
            id, practice_id, delivery_id, position, catalog_item_id, lot_id, buy_packs, clinical_units,
            pack_cost_minor, cost_per_clinical_unit_minor, net_minor, tax_minor, total_minor, components_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lineId,
        practiceId,
        deliveryId,
        position,
        row.item.id,
        row.lotId,
        row.line.buyPacks,
        row.clinicalUnits,
        row.line.packCostMinor,
        row.costPerClinicalUnitMinor,
        row.priced.netMinor,
        row.priced.taxMinor,
        row.priced.totalMinor,
        JSON.stringify(row.priced.components),
      ],
    );
    lines.push({
      id: lineId,
      deliveryId,
      position,
      catalogItemId: row.item.id,
      lotId: row.lotId,
      buyPacks: row.line.buyPacks,
      clinicalUnits: row.clinicalUnits,
      packCostMinor: row.line.packCostMinor,
      costPerClinicalUnitMinor: row.costPerClinicalUnitMinor,
      netMinor: row.priced.netMinor,
      taxMinor: row.priced.taxMinor,
      totalMinor: row.priced.totalMinor,
      components: row.priced.components,
    });
  }
  audit(db, practiceId, actor, now, room.id, "delivery.posted", {
    deliveryId,
    insideTolerance: bill.insideTolerance,
    computedMinor: bill.computedMinor,
    purchaseOrderId,
  });
  return {
    id: deliveryId,
    supplierId,
    roomId: room.id,
    staffId: staff.id,
    printedBillMinor: bill.printedMinor,
    computedMinor: bill.computedMinor,
    toleranceMinor: bill.toleranceMinor,
    absoluteGapMinor: bill.absoluteGapMinor,
    insideTolerance: bill.insideTolerance,
    createdAt,
    purchaseOrderId,
    lines,
  };
}

export function listDeliveries(
  db: DatabaseSync,
  practiceId: string,
): DeliveryPublic[] {
  const lines = linesByDelivery(db, practiceId);
  return listDeliveryRows(db, practiceId).map((delivery) => ({
    ...delivery,
    lines: lines.get(delivery.id) ?? [],
  }));
}

export function getDelivery(
  db: DatabaseSync,
  practiceId: string,
  deliveryId: string,
): DeliveryPublic {
  const delivery = listDeliveryRows(db, practiceId).find(
    (row) => row.id === deliveryId,
  );
  if (delivery === undefined) {
    throw new HttpError(404, "not_found", "That delivery was not found.");
  }
  return {
    ...delivery,
    lines: linesByDelivery(db, practiceId).get(delivery.id) ?? [],
  };
}

export function postDispense(
  db: DatabaseSync,
  practiceId: string,
  staff: StaffRecord,
  role: Role,
  actor: Actor,
  input: DispenseInput,
  idempotencyKey: string,
  now: Date,
): { status: number; body: { dispense: DispensePublic } } {
  return finish(() =>
    withTransaction(db, () => {
      const digest = hashDispense(staff.id, input);
      const existing = findDispenseByKey(db, practiceId, idempotencyKey);
      if (existing !== undefined) {
        if (!hashesEqual(existing.requestHash, digest)) {
          throw new HttpError(
            409,
            "idempotency_mismatch",
            "This Idempotency-Key was already used for a different dispense.",
          );
        }
        const stored: unknown = JSON.parse(existing.responseJson);
        if (!isDispenseBody(stored)) {
          throw new HttpError(
            500,
            "bad_row",
            "Stored dispense response is invalid.",
          );
        }
        return { status: existing.statusCode, body: stored };
      }
      const room = findRoom(db, practiceId, input.roomId);
      if (room === undefined) {
        throw new HttpError(404, "not_found", "That room was not found.");
      }
      const item = findCatalog(db, practiceId, input.catalogItemId);
      if (item === undefined) {
        throw new HttpError(
          404,
          "not_found",
          "That catalog item was not found.",
        );
      }
      let witnessId = input.witnessId;
      if (item.highRisk && witnessId !== null) {
        const witness = sqlGet(
          db,
          `SELECT id FROM staff WHERE practice_id = ? AND id = ?`,
          [practiceId, witnessId],
        );
        if (witness === undefined) {
          throw new HttpError(
            422,
            "unknown_witness",
            "The confirming staff id is not in this practice.",
          );
        }
      }
      const asOfDate = input.asOfDate ?? civilDate(now);
      const savedAt = instant(now);
      const lots = sqlAll(
        db,
        `${LOT_SQL} WHERE lots.practice_id = ? AND lots.room_id = ? AND lots.catalog_item_id = ? AND lots.quarantined = 0`,
        [practiceId, room.id, item.id],
      ).map((row) => toStockLot(parseLot(row)));
      const committed = commitDispense({
        lots,
        material: item.id,
        quantityClinicalUnits: input.quantityClinicalUnits,
        asOfDate,
        practiceId,
        roomId: room.id,
        savedAt,
        id: randomUUID(),
        role,
        dispenserId: staff.id,
        highRisk: item.highRisk,
        witnessId: item.highRisk ? witnessId : null,
      });
      if (!committed.ok) {
        if (
          committed.code === "insufficient_in_date" ||
          committed.code === "none_in_date"
        ) {
          const remainingClinicalUnits = inDateClinicalUnits({
            lots,
            material: item.id,
            practiceId,
            roomId: room.id,
            asOfDate,
          });
          const message =
            committed.code === "none_in_date"
              ? "No in-date lot has stock for this item."
              : "In-date stock is short of the requested quantity.";
          throw new HttpError(409, committed.code, message, {
            remainingClinicalUnits,
          });
        }
        throw failResult(committed.code);
      }
      for (const lot of committed.value.lots) {
        const changes = sqlRun(
          db,
          `UPDATE lots SET clinical_units = ? WHERE id = ? AND practice_id = ?`,
          [lot.clinicalUnits, lot.id, practiceId],
        );
        if (changes !== 1) {
          throw new HttpError(
            409,
            "lot_missing",
            "A lot from this dispense is no longer on record.",
          );
        }
      }
      const record = committed.value.record;
      const dispense: DispensePublic = {
        id: record.id,
        catalogItemId: item.id,
        roomId: room.id,
        quantityClinicalUnits: input.quantityClinicalUnits,
        savedAt: record.savedAt,
        undoUntil: new Date(
          parseInstantMs(record.savedAt) + UNDO_WINDOW_MS,
        ).toISOString(),
        asOfDate,
        dispenserId: record.dispenserId,
        dispenserLabel: actor.staffLabel,
        highRisk: record.highRisk,
        witnessId: record.witnessId,
        undone: false,
        undoneAt: null,
        idempotencyKey,
        draws: record.draws.map((draw) => ({
          lotId: draw.lotId,
          clinicalUnits: draw.clinicalUnits,
        })),
      };
      const body = { dispense };
      sqlRun(
        db,
        `INSERT INTO dispenses (
          id, practice_id, room_id, catalog_item_id, material, quantity, saved_at, as_of_date, dispenser_id,
          high_risk, witness_id, undone, undone_at, idempotency_key, request_hash, status_code, response_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, 201, ?)`,
        [
          record.id,
          practiceId,
          room.id,
          item.id,
          item.id,
          input.quantityClinicalUnits,
          record.savedAt,
          asOfDate,
          record.dispenserId,
          record.highRisk ? 1 : 0,
          record.witnessId,
          idempotencyKey,
          digest,
          JSON.stringify(body),
        ],
      );
      for (const [position, draw] of record.draws.entries()) {
        sqlRun(
          db,
          `INSERT INTO dispense_draws (practice_id, dispense_id, position, lot_id, clinical_units) VALUES (?, ?, ?, ?, ?)`,
          [practiceId, record.id, position, draw.lotId, draw.clinicalUnits],
        );
      }
      audit(db, practiceId, actor, now, room.id, "dispense.posted", {
        dispenseId: record.id,
        quantity: input.quantityClinicalUnits,
      });
      return { status: 201, body };
    }),
  );
}

export function listDispenses(
  db: DatabaseSync,
  practiceId: string,
): DispensePublic[] {
  const draws = drawsByDispense(db, practiceId);
  return listDispenseRows(db, practiceId).map((row) =>
    presentDispense(row, draws.get(row.id) ?? []),
  );
}

export function getDispense(
  db: DatabaseSync,
  practiceId: string,
  dispenseId: string,
): DispensePublic {
  const row = findDispense(db, practiceId, dispenseId);
  if (row === undefined) {
    throw new HttpError(404, "not_found", "That dispense was not found.");
  }
  return presentDispense(
    row,
    drawsByDispense(db, practiceId).get(row.id) ?? [],
  );
}

export function undoPostedDispense(
  db: DatabaseSync,
  practiceId: string,
  dispenseId: string,
  role: Role,
  actor: Actor,
  now: Date,
): DispensePublic {
  return finish(() =>
    withTransaction(db, () => {
      const dispense = findDispense(db, practiceId, dispenseId);
      if (dispense === undefined) {
        throw new HttpError(404, "not_found", "That dispense was not found.");
      }
      const draws = drawsByDispense(db, practiceId).get(dispense.id) ?? [];
      const stockLots = [];
      for (const draw of draws) {
        const lot = findLot(db, practiceId, draw.lotId);
        if (lot !== undefined) {
          stockLots.push(toStockLot(lot));
        }
      }
      const record: DispenseRecord = {
        id: dispense.id,
        material: dispense.material,
        practiceId: dispense.practiceId,
        roomId: dispense.roomId,
        savedAt: dispense.savedAt,
        dispenserId: dispense.dispenserId,
        highRisk: dispense.highRisk,
        witnessId: dispense.witnessId,
        draws: draws.map((draw) => ({
          lotId: draw.lotId,
          clinicalUnits: draw.clinicalUnits,
        })),
        undone: dispense.undone,
      };
      const restored = undoDispense({
        lots: stockLots,
        record,
        now: instant(now),
        role,
      });
      if (!restored.ok) {
        throw failResult(restored.code);
      }
      for (const lot of restored.value.lots) {
        const changes = sqlRun(
          db,
          `UPDATE lots SET clinical_units = ? WHERE id = ? AND practice_id = ?`,
          [lot.clinicalUnits, lot.id, practiceId],
        );
        if (changes !== 1) {
          throw new HttpError(
            409,
            "lot_missing",
            "A lot from this dispense is no longer on record.",
          );
        }
      }
      const undoneAt = instant(now);
      sqlRun(
        db,
        `UPDATE dispenses SET undone = 1, undone_at = ? WHERE id = ? AND practice_id = ?`,
        [undoneAt, dispense.id, practiceId],
      );
      audit(db, practiceId, actor, now, dispense.roomId, "dispense.undone", {
        dispenseId: dispense.id,
      });
      return presentDispense({ ...dispense, undone: true, undoneAt }, draws);
    }),
  );
}

export interface RecallView {
  readonly lotCode: string;
  readonly inGroup: boolean;
  readonly byRoom: readonly {
    readonly practiceId: string;
    readonly practiceName: string;
    readonly roomId: string;
    readonly roomName: string;
    readonly clinicalUnits: number;
  }[];
  readonly byPractice: readonly {
    readonly practiceId: string;
    readonly practiceName: string;
    readonly clinicalUnits: number;
  }[];
}

export function recallLots(
  db: DatabaseSync,
  practiceId: string,
  lotCode: string,
): RecallView {
  return finish(() => presentRecall(db, practiceId, lotCode));
}

export interface WriteOffPublic {
  readonly id: string;
  readonly lotId: string;
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly lotCode: string;
  readonly quantityClinicalUnits: number;
  readonly valueMinor: number;
  readonly reason: string;
  readonly staffLabel: string;
  readonly createdAt: string;
  readonly remainingClinicalUnits: number;
}

export function listWriteOffs(
  db: DatabaseSync,
  practiceId: string,
): WriteOffPublic[] {
  return sqlAll(
    db,
    `SELECT write_offs.id, write_offs.lot_id, write_offs.catalog_item_id, write_offs.room_id, lots.lot_code,
      write_offs.quantity, write_offs.value_minor, write_offs.reason, write_offs.staff_label, write_offs.created_at,
      lots.clinical_units
     FROM write_offs
     JOIN lots ON lots.id = write_offs.lot_id AND lots.practice_id = write_offs.practice_id
     WHERE write_offs.practice_id = ?
     ORDER BY write_offs.created_at, write_offs.id`,
    [practiceId],
  ).map(parseWriteOff);
}

export function writeOffLot(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  lotId: string,
  quantityClinicalUnits: number,
  reason: string,
  now: Date,
): WriteOffPublic {
  return finish(() =>
    withTransaction(db, () => {
      const lot = findLot(db, practiceId, lotId);
      if (lot === undefined) {
        throw new HttpError(404, "not_found", "That lot was not found.");
      }
      const planned = planWriteOff({
        onHandClinicalUnits: lot.clinicalUnits,
        quantityClinicalUnits,
        costPerClinicalUnitMinor: lot.costPerClinicalUnitMinor,
        reason,
      });
      if (!planned.ok) {
        throw failResult(planned.code);
      }
      if (actor.staffId === null) {
        throw new HttpError(
          403,
          "staff_required",
          "Choose a staff chip and PIN first.",
        );
      }
      const changes = sqlRun(
        db,
        `UPDATE lots SET clinical_units = ? WHERE id = ? AND practice_id = ? AND clinical_units = ?`,
        [
          planned.value.remainingClinicalUnits,
          lot.id,
          practiceId,
          lot.clinicalUnits,
        ],
      );
      if (changes !== 1) {
        throw new HttpError(
          409,
          "lot_changed",
          "That lot changed before the write-off was saved.",
        );
      }
      const id = randomUUID();
      const createdAt = instant(now);
      sqlRun(
        db,
        `INSERT INTO write_offs (
          id, practice_id, lot_id, catalog_item_id, room_id, staff_id, staff_label, quantity, value_minor, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          practiceId,
          lot.id,
          lot.catalogItemId,
          lot.roomId,
          actor.staffId,
          actor.staffLabel,
          planned.value.quantityClinicalUnits,
          planned.value.valueMinor,
          planned.value.reason,
          createdAt,
        ],
      );
      audit(db, practiceId, actor, now, lot.roomId, "lot.written_off", {
        writeOffId: id,
        lotId: lot.id,
        quantity: planned.value.quantityClinicalUnits,
        valueMinor: planned.value.valueMinor,
        reason: planned.value.reason,
      });
      return {
        id,
        lotId: lot.id,
        catalogItemId: lot.catalogItemId,
        roomId: lot.roomId,
        lotCode: lot.lotCode,
        quantityClinicalUnits: planned.value.quantityClinicalUnits,
        valueMinor: planned.value.valueMinor,
        reason: planned.value.reason,
        staffLabel: actor.staffLabel,
        createdAt,
        remainingClinicalUnits: planned.value.remainingClinicalUnits,
      };
    }),
  );
}

export function quarantineLotCode(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  lotCode: string,
  now: Date,
): { quarantinedLotCount: number; recall: RecallView } {
  return finish(() =>
    withTransaction(db, () => {
      const matches = sqlGet(
        db,
        `SELECT COUNT(*) AS total FROM lots WHERE practice_id = ? AND lot_code = ?`,
        [practiceId, lotCode],
      );
      const total = matches === undefined ? 0 : numberOf(matches, "total");
      if (total === 0) {
        throw new HttpError(404, "not_found", "That lot code was not found.");
      }
      const changes = sqlRun(
        db,
        `UPDATE lots SET quarantined = 1 WHERE practice_id = ? AND lot_code = ?`,
        [practiceId, lotCode],
      );
      const recall = presentRecall(db, practiceId, lotCode);
      audit(db, practiceId, actor, now, null, "lot.quarantined", {
        lotCode,
        quarantinedLotCount: changes,
      });
      return { quarantinedLotCount: changes, recall };
    }),
  );
}

export interface TransferResult {
  readonly id: string;
  readonly sourceLotId: string;
  readonly destinationLotId: string;
  readonly quantityClinicalUnits: number;
  readonly lotCode: string;
  readonly expiryDate: string;
  readonly costPerClinicalUnitMinor: number;
  readonly sourcePracticeId: string;
  readonly sourceRoomId: string;
  readonly destinationPracticeId: string;
  readonly destinationRoomId: string;
}

export function postTransfer(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: {
    lotId: string;
    quantityClinicalUnits: number;
    destinationRoomId: string;
    destinationPracticeId: string | null;
  },
  now: Date,
): TransferResult {
  return finish(() =>
    withTransaction(db, () => {
      const source = findLot(db, practiceId, input.lotId);
      if (source === undefined) {
        throw new HttpError(404, "not_found", "That lot was not found.");
      }
      const destinationPracticeId = input.destinationPracticeId ?? practiceId;
      if (destinationPracticeId !== practiceId) {
        requireGroupPeer(db, practiceId, destinationPracticeId);
      }
      const room = findRoom(db, destinationPracticeId, input.destinationRoomId);
      if (room === undefined) {
        throw new HttpError(404, "not_found", "That room was not found.");
      }
      const sourceItem = findCatalog(db, practiceId, source.catalogItemId);
      if (sourceItem === undefined) {
        throw new HttpError(
          404,
          "not_found",
          "That catalog item was not found.",
        );
      }
      const planned = planClinicalMove({
        source: {
          id: source.id,
          practiceId: source.practiceId,
          roomId: source.roomId,
          lotCode: source.lotCode,
          clinicalUnits: source.clinicalUnits,
          expiryDate: source.expiryDate,
          receivedAt: source.receivedAt,
          costPerClinicalUnitMinor: source.costPerClinicalUnitMinor,
          quarantined: source.quarantined,
        },
        quantityClinicalUnits: input.quantityClinicalUnits,
        destinationPracticeId,
        destinationRoomId: room.id,
      });
      if (!planned.ok) {
        throw failResult(planned.code);
      }
      const move = planned.value;
      const destinationItem =
        destinationPracticeId === practiceId
          ? sourceItem
          : matchDestinationItem(db, destinationPracticeId, sourceItem);
      const reduced = sqlRun(
        db,
        `UPDATE lots SET clinical_units = ? WHERE id = ? AND practice_id = ? AND clinical_units = ?`,
        [
          move.remainingClinicalUnits,
          source.id,
          practiceId,
          source.clinicalUnits,
        ],
      );
      if (reduced !== 1) {
        throw new HttpError(
          409,
          "lot_missing",
          "That lot changed before the transfer was saved.",
        );
      }
      const destinationLotId = placeMovedUnits(
        db,
        actor,
        destinationItem.id,
        move,
        source.deliveryId,
        now,
      );
      const result: TransferResult = {
        id: randomUUID(),
        sourceLotId: source.id,
        destinationLotId,
        quantityClinicalUnits: move.quantityClinicalUnits,
        lotCode: move.lotCode,
        expiryDate: move.expiryDate,
        costPerClinicalUnitMinor: move.costPerClinicalUnitMinor,
        sourcePracticeId: practiceId,
        sourceRoomId: source.roomId,
        destinationPracticeId,
        destinationRoomId: room.id,
      };
      const detail = {
        transferId: result.id,
        sourceLotId: result.sourceLotId,
        destinationLotId: result.destinationLotId,
        quantityClinicalUnits: result.quantityClinicalUnits,
        lotCode: result.lotCode,
        expiryDate: result.expiryDate,
        costPerClinicalUnitMinor: result.costPerClinicalUnitMinor,
        sourcePracticeId: practiceId,
        sourceRoomId: source.roomId,
        destinationPracticeId,
        destinationRoomId: room.id,
      };
      if (destinationPracticeId === practiceId) {
        audit(
          db,
          practiceId,
          actor,
          now,
          source.roomId,
          "transfer.moved",
          detail,
        );
      } else {
        audit(
          db,
          practiceId,
          actor,
          now,
          source.roomId,
          "transfer.sent",
          detail,
        );
        audit(
          db,
          destinationPracticeId,
          actor,
          now,
          room.id,
          "transfer.received",
          detail,
        );
      }
      return result;
    }),
  );
}

function presentRecall(
  db: DatabaseSync,
  practiceId: string,
  lotCode: string,
): RecallView {
  const peers = practiceIdsInGroup(db, practiceId);
  const lots = peers.flatMap((id) => listLotRecords(db, id));
  const report = recallByLotCode(lots.map(toStockLot), lotCode);
  const practiceNames = new Map<string, string>();
  for (const row of report.byPractice) {
    if (practiceNames.has(row.practiceId)) continue;
    const practice = findPractice(db, row.practiceId);
    practiceNames.set(
      row.practiceId,
      practice === undefined ? row.practiceId : practiceLabel(practice),
    );
  }
  const roomNames = new Map<string, string>();
  for (const row of report.byRoom) {
    if (roomNames.has(row.roomId)) continue;
    const room = findRoom(db, row.practiceId, row.roomId);
    roomNames.set(row.roomId, room === undefined ? row.roomId : room.name);
  }
  return {
    lotCode: report.lotCode,
    inGroup: peers.length > 1,
    byRoom: report.byRoom.map((row) => ({
      practiceId: row.practiceId,
      practiceName: practiceNames.get(row.practiceId) ?? row.practiceId,
      roomId: row.roomId,
      roomName: roomNames.get(row.roomId) ?? row.roomId,
      clinicalUnits: row.clinicalUnits,
    })),
    byPractice: report.byPractice.map((row) => ({
      practiceId: row.practiceId,
      practiceName: practiceNames.get(row.practiceId) ?? row.practiceId,
      clinicalUnits: row.clinicalUnits,
    })),
  };
}

function matchDestinationItem(
  db: DatabaseSync,
  practiceId: string,
  source: CatalogRecord,
): CatalogRecord {
  const row =
    source.gtin === null
      ? sqlGet(
          db,
          `SELECT ${CATALOG_COLUMNS} FROM catalog_items WHERE practice_id = ? AND name = ?`,
          [practiceId, source.name],
        )
      : sqlGet(
          db,
          `SELECT ${CATALOG_COLUMNS} FROM catalog_items WHERE practice_id = ? AND gtin = ?`,
          [practiceId, source.gtin],
        );
  if (row === undefined) {
    throw new HttpError(
      409,
      "catalog_unmatched",
      "The receiving practice has no matching material.",
    );
  }
  const item = parseCatalog(row);
  if (item.clinicalUnit !== source.clinicalUnit) {
    throw new HttpError(
      409,
      "catalog_unmatched",
      "The receiving practice has no matching material.",
    );
  }
  return item;
}

function placeMovedUnits(
  db: DatabaseSync,
  actor: Actor,
  catalogItemId: string,
  move: {
    quantityClinicalUnits: number;
    lotCode: string;
    expiryDate: string;
    receivedAt: string;
    costPerClinicalUnitMinor: number;
    quarantined: boolean;
    destinationPracticeId: string;
    destinationRoomId: string;
  },
  sourceDeliveryId: string,
  now: Date,
): string {
  const existing = sqlGet(
    db,
    `SELECT id, clinical_units, received_at FROM lots
     WHERE practice_id = ? AND room_id = ? AND catalog_item_id = ? AND lot_code = ?
       AND expiry_date = ? AND cost_per_clinical_unit_minor = ? AND quarantined = ?
     ORDER BY received_at, id LIMIT 1`,
    [
      move.destinationPracticeId,
      move.destinationRoomId,
      catalogItemId,
      move.lotCode,
      move.expiryDate,
      move.costPerClinicalUnitMinor,
      move.quarantined ? 1 : 0,
    ],
  );
  if (existing !== undefined) {
    const current = numberOf(existing, "clinical_units");
    const next = current + move.quantityClinicalUnits;
    if (!Number.isSafeInteger(next)) {
      throw new HttpError(
        400,
        "invalid_body",
        "The quantity exceeds the safe integer range.",
      );
    }
    const receivedAt = textOf(existing, "received_at");
    const earlier = receivedAt < move.receivedAt ? receivedAt : move.receivedAt;
    sqlRun(
      db,
      `UPDATE lots SET clinical_units = ?, received_at = ? WHERE id = ? AND practice_id = ?`,
      [next, earlier, textOf(existing, "id"), move.destinationPracticeId],
    );
    return textOf(existing, "id");
  }
  const lotId = randomUUID();
  const deliveryId =
    sourceDeliveryId.length > 0 &&
    samePracticeDelivery(db, move.destinationPracticeId, sourceDeliveryId)
      ? sourceDeliveryId
      : insertTransferDelivery(
          db,
          actor,
          move.destinationPracticeId,
          move.destinationRoomId,
          now,
        );
  sqlRun(
    db,
    `INSERT INTO lots (
      id, practice_id, room_id, catalog_item_id, material, lot_code, clinical_units, expiry_date,
      received_at, cost_per_clinical_unit_minor, quarantined, delivery_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      lotId,
      move.destinationPracticeId,
      move.destinationRoomId,
      catalogItemId,
      catalogItemId,
      move.lotCode,
      move.quantityClinicalUnits,
      move.expiryDate,
      move.receivedAt,
      move.costPerClinicalUnitMinor,
      move.quarantined ? 1 : 0,
      deliveryId,
    ],
  );
  return lotId;
}

function samePracticeDelivery(
  db: DatabaseSync,
  practiceId: string,
  deliveryId: string,
): boolean {
  const row = sqlGet(
    db,
    `SELECT id FROM deliveries WHERE id = ? AND practice_id = ?`,
    [deliveryId, practiceId],
  );
  return row !== undefined;
}

function insertTransferDelivery(
  db: DatabaseSync,
  actor: Actor,
  practiceId: string,
  roomId: string,
  now: Date,
): string {
  const id = randomUUID();
  sqlRun(
    db,
    `INSERT INTO deliveries (
      id, practice_id, supplier_id, room_id, staff_id, printed_bill_minor, computed_minor,
      tolerance_minor, absolute_gap_minor, inside_tolerance, created_at, purchase_order_id, kind
    ) VALUES (?, ?, NULL, ?, ?, 0, 0, 0, 0, 1, ?, NULL, 'transfer')`,
    [id, practiceId, roomId, actor.staffId ?? "owner", instant(now)],
  );
  return id;
}

export function lowStockList(
  db: DatabaseSync,
  practiceId: string,
  now: Date,
): PurchaseLine[] {
  return finish(() => {
    const asOfDate = civilDate(now);
    const rooms = listRooms(db, practiceId);
    const lots = listLotRecords(db, practiceId)
      .filter((lot) => !lot.quarantined)
      .map(toStockLot);
    const due: PurchaseLine[] = [];
    for (const item of listCatalog(db, practiceId)) {
      let onHand = 0;
      for (const room of rooms) {
        onHand += inDateClinicalUnits({
          lots,
          material: item.id,
          practiceId,
          roomId: room.id,
          asOfDate,
        });
      }
      if (!needsReorder(onHand, item.reorderLevel)) {
        continue;
      }
      const shortfall = item.reorderLevel - onHand;
      due.push({
        catalogItemId: item.id,
        name: item.name,
        clinicalUnit: item.clinicalUnit,
        packSize: item.packSize,
        taxCategory: item.taxCategory,
        onHandClinicalUnits: onHand,
        reorderLevel: item.reorderLevel,
        shortfallClinicalUnits: shortfall > 0 ? shortfall : 0,
      });
    }
    return due;
  });
}

export function listAudit(db: DatabaseSync, practiceId: string): AuditPublic[] {
  return sqlAll(
    db,
    `SELECT id, at, staff_id, staff_label, role_label, room_id, action, detail_json
     FROM audit_events WHERE practice_id = ? ORDER BY at, id`,
    [practiceId],
  ).map(parseAudit);
}

export function exportPractice(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
): Record<string, unknown> {
  return finish(() =>
    withTransaction(db, () => {
      const practice = requirePractice(db, practiceId);
      audit(db, practiceId, actor, now, null, "practice.exported", {});
      const asOfDate = civilDate(now);
      const draws = drawsByDispense(db, practiceId);
      return {
        exportedAt: instant(now),
        practice: toPublicPractice(practice),
        taxRates: sqlAll(
          db,
          `SELECT id, country, category, label, basis_points, component FROM tax_rates WHERE practice_id = ? ORDER BY id`,
          [practiceId],
        ).map((row) => ({
          id: textOf(row, "id"),
          country: textOf(row, "country"),
          category: textOf(row, "category"),
          label: textOf(row, "label"),
          basisPoints: numberOf(row, "basis_points"),
          component: textOf(row, "component"),
        })),
        roles: sqlAll(
          db,
          `SELECT id, label, capabilities_json FROM roles WHERE practice_id = ? ORDER BY id`,
          [practiceId],
        ).map((row) => ({
          id: textOf(row, "id"),
          label: textOf(row, "label"),
          capabilities: JSON.parse(textOf(row, "capabilities_json")) as unknown,
        })),
        staff: sqlAll(
          db,
          `SELECT staff.id, staff.label, staff.role_id, staff.locked, roles.label AS role_label
           FROM staff JOIN roles ON roles.practice_id = staff.practice_id AND roles.id = staff.role_id
           WHERE staff.practice_id = ? ORDER BY staff.label`,
          [practiceId],
        ).map((row) => ({
          id: textOf(row, "id"),
          label: textOf(row, "label"),
          roleId: textOf(row, "role_id"),
          roleLabel: textOf(row, "role_label"),
          locked: numberOf(row, "locked") === 1,
        })),
        rooms: listRooms(db, practiceId),
        suppliers: listSuppliers(db, practiceId),
        catalog: listCatalog(db, practiceId),
        lots: listLotRecords(db, practiceId).map((lot) =>
          presentLot(lot, isExpired(lot.expiryDate, asOfDate)),
        ),
        deliveries: listDeliveries(db, practiceId),
        dispenses: listDispenseRows(db, practiceId).map((row) =>
          presentDispense(row, draws.get(row.id) ?? []),
        ),
        audit: listAudit(db, practiceId),
      };
    }),
  );
}

interface PreparedLine {
  readonly item: CatalogRecord;
  readonly line: DeliveryInput["lines"][number];
  readonly lotId: string;
  readonly clinicalUnits: number;
  readonly costPerClinicalUnitMinor: number;
  readonly priced: PricedLine;
}

function insertCatalog(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  input: CatalogInput,
  starter: boolean,
  now: Date,
): CatalogRecord {
  const category = assertCategory(input.taxCategory);
  const gtin = canonicalGtin(input.gtin);
  const id = randomUUID();
  sqlRun(
    db,
    `INSERT INTO catalog_items (
      id, practice_id, name, pack_size, clinical_unit, tax_category, material_class, gtin, reorder_level, high_risk, starter, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      practiceId,
      input.name,
      input.packSize,
      input.clinicalUnit,
      category,
      assertMaterialClass(input.materialClass),
      gtin,
      input.reorderLevel,
      input.highRisk ? 1 : 0,
      starter ? 1 : 0,
      instant(now),
    ],
  );
  audit(db, practiceId, actor, now, null, "catalog.created", {
    catalogItemId: id,
    starter,
  });
  return {
    id,
    name: input.name,
    packSize: input.packSize,
    clinicalUnit: input.clinicalUnit,
    taxCategory: category,
    materialClass: assertMaterialClass(input.materialClass),
    gtin,
    reorderLevel: input.reorderLevel,
    highRisk: input.highRisk,
    starter,
  };
}

function priceReceivedLine(
  practice: { country: string; state: string },
  rows: readonly {
    id: string;
    country: string;
    category: MaterialCategory;
    label: string;
    basisPoints: number;
    component: "VAT" | "sales_tax";
  }[],
  category: MaterialCategory,
  line: DeliveryInput["lines"][number],
  supplierState: string | null,
): PricedLine {
  if (practice.country === "IN") {
    if (practice.state.trim() === "" || supplierState === null) {
      throw new HttpError(
        400,
        "state_required",
        "India GST needs the practice state and the supplier state.",
      );
    }
    if (line.slabBasisPoints === null) {
      throw new HttpError(
        400,
        "slab_invalid",
        "India GST needs a slab in basis points.",
      );
    }
    const priced = priceIndiaLine({
      category,
      quantityNumerator: line.buyPacks,
      quantityDenominator: 1,
      unitPriceMinor: line.packCostMinor,
      slabBasisPoints: line.slabBasisPoints,
      supplierState,
      practiceState: practice.state,
    });
    if (!priced.ok) {
      throw failResult(priced.code);
    }
    return priced.value.line;
  }
  const priced = pricePresetLine({
    rows,
    country: practice.country,
    category,
    quantityNumerator: line.buyPacks,
    quantityDenominator: 1,
    unitPriceMinor: line.packCostMinor,
    usStateRateBps: null,
  });
  if (!priced.ok) {
    throw failResult(priced.code);
  }
  return priced.value;
}

function canonicalGtin(value: string | null): string | null {
  if (value === null || value.trim() === "") {
    return null;
  }
  const normalized = normalizeGtin(value);
  if (!normalized.ok) {
    throw failResult(normalized.code);
  }
  return normalized.value;
}

function hashDispense(staffId: string, input: DispenseInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        staffId,
        catalogItemId: input.catalogItemId,
        roomId: input.roomId,
        quantityClinicalUnits: input.quantityClinicalUnits,
        asOfDate: input.asOfDate,
        witnessId: input.witnessId,
      }),
    )
    .digest("hex");
}

function findRoom(
  db: DatabaseSync,
  practiceId: string,
  roomId: string,
): RoomRecord | undefined {
  const row = sqlGet(
    db,
    `SELECT id, name FROM rooms WHERE practice_id = ? AND id = ?`,
    [practiceId, roomId],
  );
  return row === undefined ? undefined : parseRoom(row);
}

function findSupplier(
  db: DatabaseSync,
  practiceId: string,
  supplierId: string,
): SupplierRecord | undefined {
  const row = sqlGet(
    db,
    `SELECT id, name, currency, default_tax_category FROM suppliers WHERE practice_id = ? AND id = ?`,
    [practiceId, supplierId],
  );
  return row === undefined ? undefined : parseSupplier(row);
}

function findCatalog(
  db: DatabaseSync,
  practiceId: string,
  itemId: string,
): CatalogRecord | undefined {
  const row = sqlGet(
    db,
    `SELECT ${CATALOG_COLUMNS} FROM catalog_items WHERE practice_id = ? AND id = ?`,
    [practiceId, itemId],
  );
  return row === undefined ? undefined : parseCatalog(row);
}

function findLot(
  db: DatabaseSync,
  practiceId: string,
  lotId: string,
): LotRecord | undefined {
  const row = sqlGet(
    db,
    `${LOT_SQL} WHERE lots.practice_id = ? AND lots.id = ?`,
    [practiceId, lotId],
  );
  return row === undefined ? undefined : parseLot(row);
}

function listLotRecords(db: DatabaseSync, practiceId: string): LotRecord[] {
  return sqlAll(
    db,
    `${LOT_SQL} WHERE lots.practice_id = ? ORDER BY lots.expiry_date, lots.received_at, lots.id`,
    [practiceId],
  ).map(parseLot);
}

function listDeliveryRows(
  db: DatabaseSync,
  practiceId: string,
): DeliveryRecord[] {
  return sqlAll(
    db,
    `SELECT id, supplier_id, room_id, staff_id, printed_bill_minor, computed_minor, tolerance_minor,
      absolute_gap_minor, inside_tolerance, created_at, purchase_order_id
     FROM deliveries WHERE practice_id = ? AND kind = 'receipt' ORDER BY created_at, id`,
    [practiceId],
  ).map(parseDelivery);
}

function linesByDelivery(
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

function listDispenseRows(db: DatabaseSync, practiceId: string): DispenseRow[] {
  return sqlAll(
    db,
    `${DISPENSE_SQL} WHERE practice_id = ? ORDER BY saved_at, id`,
    [practiceId],
  ).map(parseDispense);
}

function findDispense(
  db: DatabaseSync,
  practiceId: string,
  dispenseId: string,
): DispenseRow | undefined {
  const row = sqlGet(db, `${DISPENSE_SQL} WHERE practice_id = ? AND id = ?`, [
    practiceId,
    dispenseId,
  ]);
  return row === undefined ? undefined : parseDispense(row);
}

function findDispenseByKey(
  db: DatabaseSync,
  practiceId: string,
  key: string,
): DispenseRow | undefined {
  const row = sqlGet(
    db,
    `${DISPENSE_SQL} WHERE practice_id = ? AND idempotency_key = ?`,
    [practiceId, key],
  );
  return row === undefined ? undefined : parseDispense(row);
}

function drawsByDispense(
  db: DatabaseSync,
  practiceId: string,
): Map<string, DrawRow[]> {
  const map = new Map<string, DrawRow[]>();
  const rows = sqlAll(
    db,
    `SELECT dispense_id, position, lot_id, clinical_units FROM dispense_draws WHERE practice_id = ? ORDER BY position`,
    [practiceId],
  );
  for (const row of rows) {
    const dispenseId = textOf(row, "dispense_id");
    const list = map.get(dispenseId) ?? [];
    list.push(parseDraw(row));
    map.set(dispenseId, list);
  }
  return map;
}

function requirePractice(db: DatabaseSync, practiceId: string) {
  const practice = findPractice(db, practiceId);
  if (practice === undefined) {
    throw new HttpError(404, "not_found", "That practice was not found.");
  }
  return practice;
}

function assertMaterialClass(value: string): MaterialClass {
  if (!isMaterialClass(value)) {
    throw new HttpError(
      400,
      "invalid_body",
      "Choose a clinical material class.",
    );
  }
  return value;
}

function parseWriteOff(row: SqlRow): WriteOffPublic {
  return {
    id: text(row, "id"),
    lotId: text(row, "lot_id"),
    catalogItemId: text(row, "catalog_item_id"),
    roomId: text(row, "room_id"),
    lotCode: text(row, "lot_code"),
    quantityClinicalUnits: integer(row, "quantity"),
    valueMinor: integer(row, "value_minor"),
    reason: text(row, "reason"),
    staffLabel: text(row, "staff_label"),
    createdAt: text(row, "created_at"),
    remainingClinicalUnits: integer(row, "clinical_units"),
  };
}

function assertCategory(value: string): MaterialCategory {
  if (!isMaterialCategory(value)) {
    throw new HttpError(
      400,
      "invalid_body",
      "Tax category must be medicine or standard.",
    );
  }
  return value;
}

function assertTaxComponent(value: string): "VAT" | "sales_tax" {
  if (value === "VAT" || value === "sales_tax") {
    return value;
  }
  throw new HttpError(500, "bad_tax", "Stored tax rate is invalid.");
}

function assertOptionalCategory(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  return assertCategory(value);
}

function audit(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
  roomId: string | null,
  action: string,
  detail: Record<string, string | number | boolean | null>,
): void {
  appendAudit(db, {
    practiceId,
    at: instant(now),
    staffId: actor.staffId,
    staffLabel: actor.staffLabel,
    roleLabel: actor.roleLabel,
    roomId,
    action,
    detail,
  });
}

function textOf(row: SqlRow, key: string): string {
  return text(row, key);
}

function numberOf(row: SqlRow, key: string): number {
  return integer(row, key);
}

function isDispenseBody(value: unknown): value is { dispense: DispensePublic } {
  if (value === null || typeof value !== "object" || !("dispense" in value)) {
    return false;
  }
  const dispense = (value as { dispense?: unknown }).dispense;
  return dispense !== null && typeof dispense === "object" && "id" in dispense;
}
