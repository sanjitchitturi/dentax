import type { DatabaseSync } from "node:sqlite";
import { sqlGet, sqlRun } from "./db.ts";
import {
  actorFrom,
  createPractice,
  createStaff,
  listStaff,
  loadSession,
  signInWithPin,
  trustDevice,
} from "./practice-service.ts";
import {
  createRoom,
  createSupplier,
  listCatalog,
  listLots,
  listRooms,
  listSuppliers,
  loadStarterMaterials,
  receiveDelivery,
} from "./stock-service.ts";

/** Stable clinic for the hosted app. Codes use A–Z / 2–9 only. */
export const DEMO_PRACTICE_CODE = "DENTAXCLIN";
export const DEMO_PASSPHRASE = "practice-pass";
export const DEMO_PIN = "1234";
export const DEMO_STAFF_LABEL = "Principal Dentist";

const DEMO_SUPPLIERS = [
  "Henry Schein",
  "Dental Directory",
  "Kent Express",
] as const;

export function ensureDemoClinic(db: DatabaseSync, now = new Date()): void {
  const existing = sqlGet(db, `SELECT id FROM practices WHERE code = ?`, [
    DEMO_PRACTICE_CODE,
  ]);
  if (existing === undefined) {
    const created = createPractice(
      db,
      {
        country: "GB",
        passphrase: DEMO_PASSPHRASE,
        legalName: "Dentax Demo Clinic",
        tradingName: "Dentax Demo",
        documentAddress: "",
        state: "",
        currency: undefined,
      },
      now,
    );
    sqlRun(db, `UPDATE practices SET code = ? WHERE id = ?`, [
      DEMO_PRACTICE_CODE,
      created.practice.id,
    ]);
    const session = loadSession(db, created.token, now);
    if (session === null) {
      throw new Error("Demo clinic session failed.");
    }
    createRoom(db, session.practice.id, actorFrom(session), "Surgery 1", now);
    createStaff(
      db,
      session,
      { label: DEMO_STAFF_LABEL, roleId: "principal", pin: DEMO_PIN },
      now,
    );
    loadStarterMaterials(db, session.practice.id, actorFrom(session), now);
    fillOperationalData(db, session.practice.id, now);
    return;
  }

  const practiceId = String(existing.id);
  const trusted = trustDevice(db, DEMO_PRACTICE_CODE, DEMO_PASSPHRASE, now);
  const session = loadSession(db, trusted.token, now);
  if (session === null) return;

  const staff = sqlGet(
    db,
    `SELECT id FROM staff WHERE practice_id = ? LIMIT 1`,
    [practiceId],
  );
  const room = sqlGet(
    db,
    `SELECT id FROM rooms WHERE practice_id = ? LIMIT 1`,
    [practiceId],
  );
  const catalog = sqlGet(
    db,
    `SELECT id FROM catalog_items WHERE practice_id = ? LIMIT 1`,
    [practiceId],
  );

  if (room === undefined)
    createRoom(db, practiceId, actorFrom(session), "Surgery 1", now);
  if (staff === undefined) {
    createStaff(
      db,
      session,
      { label: DEMO_STAFF_LABEL, roleId: "principal", pin: DEMO_PIN },
      now,
    );
  }
  if (catalog === undefined)
    loadStarterMaterials(db, practiceId, actorFrom(session), now);
  fillOperationalData(db, practiceId, now);
}

function fillOperationalData(
  db: DatabaseSync,
  practiceId: string,
  now: Date,
): void {
  const trusted = trustDevice(db, DEMO_PRACTICE_CODE, DEMO_PASSPHRASE, now);
  const ownerSession = loadSession(db, trusted.token, now);
  if (ownerSession === null) return;
  const actor = actorFrom(ownerSession);
  const currency = ownerSession.practice.currency;

  const existingSuppliers = listSuppliers(db, practiceId);
  const have = new Set(existingSuppliers.map((supplier) => supplier.name));
  for (const name of DEMO_SUPPLIERS) {
    if (have.has(name)) continue;
    createSupplier(
      db,
      practiceId,
      actor,
      { name, currency, defaultTaxCategory: null },
      now,
    );
  }

  const lots = listLots(db, practiceId, civilDate(now));
  if (lots.some((lot) => lot.clinicalUnits > 0)) return;

  const staff = listStaff(db, practiceId)[0];
  const room = listRooms(db, practiceId)[0];
  const suppliers = listSuppliers(db, practiceId);
  const catalog = listCatalog(db, practiceId);
  if (
    staff === undefined ||
    room === undefined ||
    suppliers[0] === undefined ||
    catalog.length === 0
  )
    return;

  const signed = signInWithPin(db, ownerSession, staff.id, DEMO_PIN, now);
  const clinic = loadSession(db, signed.token, now);
  if (clinic === null || clinic.staff === null || clinic.role === null) return;

  const expiry = new Date(now);
  expiry.setFullYear(expiry.getFullYear() + 1);
  const lines = catalog.slice(0, 4).map((item, index) => ({
    catalogItemId: item.id,
    buyPacks: item.name.includes("gloves") ? 2 : 1,
    lotCode: `DEMO-${String(index + 1).padStart(2, "0")}`,
    expiryDate: civilDate(expiry),
    packCostMinor: item.packSize * 10,
    slabBasisPoints: null as number | null,
  }));
  const printedBillMinor = lines.reduce(
    (sum, line) => sum + line.packCostMinor * line.buyPacks,
    0,
  );
  receiveDelivery(
    db,
    practiceId,
    clinic.staff,
    clinic.role,
    actorFrom(clinic),
    {
      supplierId: suppliers[0].id,
      roomId: room.id,
      printedBillMinor,
      supplierState: null,
      lines,
    },
    now,
  );
}

function civilDate(value: Date): string {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${String(year)}-${month}-${day}`;
}
