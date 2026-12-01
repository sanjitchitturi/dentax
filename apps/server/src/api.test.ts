import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import {
  assessBill,
  assessSupplierInvoice,
  clinicalUnitsFromPacks,
  costPerClinicalUnit,
  ean13CheckDigit,
  listTaxPresetRows,
  priceIndiaLine,
  pricePresetLine,
  replaceBasisPoints,
} from "@dentax/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import { defaultDatabasePath } from "./paths.ts";
import type { DatabaseSync } from "node:sqlite";

const PASSPHRASE = "practice-passphrase";

interface ApiResult {
  readonly status: number;
  readonly json: unknown;
  readonly setCookie: string;
}

class Jar {
  cookie = "";
  setCookie = "";

  async send(
    base: string,
    path: string,
    init: {
      method?: string;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<ApiResult> {
    const headers = new Headers(init.headers);
    if (this.cookie !== "") {
      headers.set("cookie", this.cookie);
    }
    if (init.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    const request: RequestInit = {
      method: init.method ?? "GET",
      headers,
    };
    if (init.body !== undefined) {
      request.body = JSON.stringify(init.body);
    }
    const response = await fetch(`${base}${path}`, request);
    const lines = cookieLines(response.headers);
    let setCookie = "";
    for (const line of lines) {
      setCookie = line;
      const pair = line.split(";")[0] ?? "";
      this.cookie = pair.endsWith("=") ? "" : pair;
      this.setCookie = line;
    }
    const text = await response.text();
    return {
      status: response.status,
      json: text === "" ? null : (JSON.parse(text) as unknown),
      setCookie,
    };
  }
}

interface Harness {
  readonly base: string;
  readonly db: DatabaseSync;
  readonly dbPath: string;
  close: () => Promise<void>;
}

describe("practice API", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await start();
  });

  afterEach(async () => {
    await harness.close();
  });

  it("keeps the sqlite file under the server package and out of git", () => {
    const gitignore = readFileSync(
      new URL("../../../.gitignore", import.meta.url),
      "utf8",
    );
    expect(defaultDatabasePath.split(sep).slice(-4)).toEqual([
      "apps",
      "server",
      "data",
      "dentax.sqlite",
    ]);
    expect(gitignore).toContain("apps/server/data/");
    expect(gitignore).toContain("*.sqlite");
  });

  it("isolates practice A from practice B", async () => {
    const jarA = new Jar();
    const jarB = new Jar();
    const practiceA = await createPractice(jarA, harness.base);
    const practiceB = await createPractice(jarB, harness.base);
    expect(practiceA.id).not.toBe(practiceB.id);

    const roomA = await addRoom(jarA, harness.base, "Surgery");
    const itemA = await addItem(jarA, harness.base, {
      name: "Shelf cartridge",
      packSize: 2,
      clinicalUnit: "cartridge",
      taxCategory: "medicine",
    });
    const nurseA = await addStaff(
      jarA,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    const principalA = await addStaff(
      jarA,
      harness.base,
      "Principal",
      "principal",
      "3333",
    );
    await signIn(jarA, harness.base, principalA, "3333");
    const delivery = await deliver(jarA, harness.base, {
      roomId: roomA,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(itemA.id),
          buyPacks: 4,
          lotCode: "SHARED-LOT",
          expiryDate: "2027-06-01",
          packCostMinor: 0,
        },
      ],
    });
    expect(lineUnits(delivery)).toBe(clinicalUnitsFromPacks(4, 2));

    const catalogB = await jarB.send(harness.base, "/api/catalog");
    expect(names(expectStatus(catalogB, 200).items)).not.toContain(
      "Shelf cartridge",
    );
    const missing = await jarB.send(
      harness.base,
      `/api/catalog/${String(itemA.id)}`,
    );
    expect(errorCode(missing)).toBe("not_found");
    expect(missing.status).toBe(404);

    const lotsB = await jarB.send(harness.base, "/api/lots");
    expect(names(expectStatus(lotsB, 200).lots, "lotCode")).not.toContain(
      "SHARED-LOT",
    );

    const roomB = await addRoom(jarB, harness.base, "Surgery");
    const itemB = await addItem(jarB, harness.base, {
      name: "Shelf composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const principalB = await addStaff(
      jarB,
      harness.base,
      "Principal",
      "principal",
      "4444",
    );
    await signIn(jarB, harness.base, principalB, "4444");
    await deliver(jarB, harness.base, {
      roomId: roomB,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(itemB.id),
          buyPacks: 3,
          lotCode: "SHARED-LOT",
          expiryDate: "2027-06-01",
          packCostMinor: 0,
        },
      ],
    });

    const recallA = await jarA.send(
      harness.base,
      "/api/recalls?lotCode=SHARED-LOT",
    );
    const recallB = await jarB.send(
      harness.base,
      "/api/recalls?lotCode=SHARED-LOT",
    );
    expect(recallUnits(expectStatus(recallA, 200).recall)).toBe(8);
    expect(recallUnits(expectStatus(recallB, 200).recall)).toBe(3);
    expect(JSON.stringify(recallA.json)).not.toContain(practiceB.id);
    expect(JSON.stringify(recallB.json)).not.toContain(practiceA.id);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const stolen = await jarB.send(harness.base, "/api/session/pin", {
        method: "POST",
        body: { staffId: nurseA, pin: "0000" },
      });
      expect(stolen.status).toBe(401);
    }
    await jarA.send(harness.base, "/api/session/lock", { method: "POST" });
    const stillOpen = await jarA.send(harness.base, "/api/session/pin", {
      method: "POST",
      body: { staffId: nurseA, pin: "1111" },
    });
    expect(stillOpen.status).toBe(200);

    const rejected = await jarA.send(harness.base, "/api/catalog", {
      method: "POST",
      body: {
        practiceId: practiceB.id,
        name: "Other",
        packSize: 1,
        clinicalUnit: "each",
        taxCategory: "standard",
      },
    });
    expect(rejected.status).toBe(400);
    expect(errorCode(rejected)).toBe("rejected_field");
  });

  it("does not deduct twice when an idempotency key is replayed", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const principal = await addStaff(
      jar,
      harness.base,
      "Principal",
      "principal",
      "1111",
    );
    await signIn(jar, harness.base, principal, "1111");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 10,
          lotCode: "LOT-ONCE",
          expiryDate: "2027-01-01",
          packCostMinor: 0,
        },
      ],
    });
    const body = {
      catalogItemId: String(item.id),
      roomId,
      quantityClinicalUnits: 4,
      asOfDate: "2026-11-11",
    };
    const key = "dispense-key-once";
    const first = await dispense(jar, harness.base, body, key);
    expect(first.status).toBe(201);
    expect(await onHand(jar, harness.base)).toBe(6);
    const second = await dispense(jar, harness.base, body, key);
    expect(second.status).toBe(201);
    expect(second.json).toEqual(first.json);
    expect(await onHand(jar, harness.base)).toBe(6);
    const changed = await dispense(
      jar,
      harness.base,
      { ...body, quantityClinicalUnits: 1 },
      key,
    );
    expect(changed.status).toBe(409);
    expect(errorCode(changed)).toBe("idempotency_mismatch");
    expect(await onHand(jar, harness.base)).toBe(6);
    const missing = await jar.send(harness.base, "/api/dispenses", {
      method: "POST",
      body,
    });
    expect(missing.status).toBe(400);
    expect(await onHand(jar, harness.base)).toBe(6);
  });

  it("refuses a delivery from a role without receipt capability", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Bonding agent",
      packSize: 1,
      clinicalUnit: "bottle",
      taxCategory: "standard",
    });
    const createdRole = await jar.send(harness.base, "/api/roles", {
      method: "POST",
      body: { label: "View only", capabilities: ["stock.view"] },
    });
    const roleId = String(asRecord(expectStatus(createdRole, 201).role).id);
    const viewer = await addStaff(jar, harness.base, "Viewer", roleId, "3333");
    const nurse = await addStaff(
      jar,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    const manager = await addStaff(
      jar,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    const payload = {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 2,
          lotCode: "LOT-ROLE",
          expiryDate: "2027-01-01",
          packCostMinor: 0,
        },
      ],
    };

    await signIn(jar, harness.base, viewer, "3333");
    const viewerDelivery = await jar.send(harness.base, "/api/deliveries", {
      method: "POST",
      body: payload,
    });
    expect(viewerDelivery.status).toBe(403);
    expect(errorCode(viewerDelivery)).toBe("receipt_forbidden");

    await jar.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jar, harness.base, nurse, "1111");
    const nurseDelivery = await jar.send(harness.base, "/api/deliveries", {
      method: "POST",
      body: payload,
    });
    expect(nurseDelivery.status).toBe(403);
    expect(errorCode(nurseDelivery)).toBe("receipt_forbidden");
    expect(await onHand(jar, harness.base)).toBe(0);

    await jar.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jar, harness.base, manager, "2222");
    const posted = await deliver(jar, harness.base, payload);
    expect(lineUnits(posted)).toBe(2);
  });

  it("requires a different staff id for a high-risk dispense", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Articaine cartridges",
      packSize: 1,
      clinicalUnit: "cartridge",
      taxCategory: "medicine",
      highRisk: true,
    });
    const nurse = await addStaff(
      jar,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    const principal = await addStaff(
      jar,
      harness.base,
      "Principal",
      "principal",
      "2222",
    );
    await signIn(jar, harness.base, principal, "2222");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 5,
          lotCode: "LOT-RISK",
          expiryDate: "2027-01-01",
          packCostMinor: 0,
        },
      ],
    });
    await jar.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jar, harness.base, nurse, "1111");
    const base = {
      catalogItemId: String(item.id),
      roomId,
      quantityClinicalUnits: 1,
      asOfDate: "2026-11-11",
    };
    const missingWitness = await dispense(
      jar,
      harness.base,
      base,
      "risk-missing",
    );
    expect(missingWitness.status).toBe(422);
    expect(errorCode(missingWitness)).toBe("witness_required");
    const sameStaff = await dispense(
      jar,
      harness.base,
      { ...base, witnessId: nurse },
      "risk-same",
    );
    expect(sameStaff.status).toBe(422);
    expect(errorCode(sameStaff)).toBe("witness_same_as_dispenser");
    expect(await onHand(jar, harness.base)).toBe(5);
    const witnessed = await dispense(
      jar,
      harness.base,
      { ...base, witnessId: principal },
      "risk-witness",
    );
    expect(witnessed.status).toBe(201);
    expect(asRecord(asRecord(witnessed.json).dispense).witnessId).toBe(
      principal,
    );
    expect(await onHand(jar, harness.base)).toBe(4);
  });

  it("does not dispense an expired lot", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Lidocaine cartridges",
      packSize: 1,
      clinicalUnit: "cartridge",
      taxCategory: "medicine",
    });
    const principal = await addStaff(
      jar,
      harness.base,
      "Principal",
      "principal",
      "1111",
    );
    await signIn(jar, harness.base, principal, "1111");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 4,
          lotCode: "LOT-OLD",
          expiryDate: "2020-01-01",
          packCostMinor: 0,
        },
      ],
    });
    const expired = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(item.id),
        roomId,
        quantityClinicalUnits: 1,
        asOfDate: "2026-11-11",
      },
      "expired-once",
    );
    expect(expired.status).toBe(409);
    expect(errorCode(expired)).toBe("none_in_date");
    expect(await onHand(jar, harness.base, "LOT-OLD")).toBe(4);

    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 3,
          lotCode: "LOT-TODAY",
          expiryDate: "2026-11-11",
          packCostMinor: 0,
        },
      ],
    });
    const inDate = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(item.id),
        roomId,
        quantityClinicalUnits: 1,
        asOfDate: "2026-11-11",
      },
      "expired-today",
    );
    expect(inDate.status).toBe(201);
    expect(await onHand(jar, harness.base, "LOT-OLD")).toBe(4);
    expect(await onHand(jar, harness.base, "LOT-TODAY")).toBe(2);
  });

  it("converts a received pack into clinical units", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Composite",
      packSize: 2,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const manager = await addStaff(
      jar,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    await signIn(jar, harness.base, manager, "2222");
    const rows = listTaxPresetRows();
    const priced = pricePresetLine({
      rows,
      country: "GB",
      category: "standard",
      quantityNumerator: 4,
      quantityDenominator: 1,
      unitPriceMinor: 5,
      usStateRateBps: null,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) {
      return;
    }
    const bill = assessBill({
      lineTotalsMinor: [priced.value.totalMinor],
      printedMinor: priced.value.totalMinor,
      toleranceMinor: 5,
    });
    const delivery = await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: priced.value.totalMinor,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 4,
          lotCode: "LOT-PACK",
          expiryDate: "2027-04-01",
          packCostMinor: 5,
        },
      ],
    });
    const line = asRecord(asArray(delivery.lines)[0]);
    expect(line.clinicalUnits).toBe(clinicalUnitsFromPacks(4, 2));
    expect(line.costPerClinicalUnitMinor).toBe(costPerClinicalUnit(5, 2));
    expect(line.totalMinor).toBe(priced.value.totalMinor);
    expect(delivery.insideTolerance).toBe(bill.insideTolerance);
    expect(await onHand(jar, harness.base)).toBe(8);

    const outside = await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: priced.value.totalMinor + 6,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 4,
          lotCode: "LOT-PACK-2",
          expiryDate: "2027-05-01",
          packCostMinor: 5,
        },
      ],
    });
    expect(outside.insideTolerance).toBe(false);
    expect(outside.absoluteGapMinor).toBe(6);
  });

  it("stores the selected country rates and uses an edited rate", async () => {
    const jar = new Jar();
    const created = await createPractice(jar, harness.base);
    const rates = await jar.send(harness.base, "/api/tax-rates");
    const stored = asArray(expectStatus(rates, 200).taxRates);
    const expected = listTaxPresetRows().filter((row) => row.country === "GB");
    expect(stored).toEqual(expected.map((row) => ({ ...row })));

    const edited = replaceBasisPoints(expected, "GB-standard", 1000);
    const patched = await jar.send(harness.base, "/api/tax-rates/GB-standard", {
      method: "PATCH",
      body: { basisPoints: 1000 },
    });
    expect(expectStatus(patched, 200).taxRates).toEqual(edited);

    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Nitrile gloves",
      packSize: 1,
      clinicalUnit: "glove",
      taxCategory: "standard",
    });
    const manager = await addStaff(
      jar,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    await signIn(jar, harness.base, manager, "2222");
    const priced = pricePresetLine({
      rows: edited,
      country: "GB",
      category: "standard",
      quantityNumerator: 1,
      quantityDenominator: 1,
      unitPriceMinor: 1000,
      usStateRateBps: null,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) {
      return;
    }
    const delivery = await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: priced.value.totalMinor,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 1,
          lotCode: "LOT-TAX",
          expiryDate: "2027-01-01",
          packCostMinor: 1000,
        },
      ],
    });
    expect(asRecord(asArray(delivery.lines)[0]).taxMinor).toBe(
      priced.value.taxMinor,
    );
    expect(created.country).toBe("GB");
  });

  it("prices India GST and a United States state rate with the domain", async () => {
    const india = new Jar();
    await createPractice(india, harness.base, "IN", { state: "Karnataka" });
    const roomId = await addRoom(india, harness.base, "Surgery");
    const item = await addItem(india, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const manager = await addStaff(
      india,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    await signIn(india, harness.base, manager, "2222");
    const priced = priceIndiaLine({
      category: "standard",
      quantityNumerator: 1,
      quantityDenominator: 1,
      unitPriceMinor: 1000,
      slabBasisPoints: 1200,
      supplierState: "Karnataka",
      practiceState: "Karnataka",
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) {
      return;
    }
    const delivery = await deliver(india, harness.base, {
      roomId,
      printedBillMinor: priced.value.line.totalMinor,
      supplierState: "Karnataka",
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 1,
          lotCode: "LOT-IN",
          expiryDate: "2027-01-01",
          packCostMinor: 1000,
          slabBasisPoints: 1200,
        },
      ],
    });
    const line = asRecord(asArray(delivery.lines)[0]);
    expect(line.totalMinor).toBe(priced.value.line.totalMinor);
    expect(line.components).toEqual(priced.value.line.components);

    const unitedStates = new Jar();
    await createPractice(unitedStates, harness.base, "US");
    const stateRates = await unitedStates.send(
      harness.base,
      "/api/tax-rates/us-state",
      {
        method: "POST",
        body: { basisPoints: 800 },
      },
    );
    const rows = asArray(expectStatus(stateRates, 200).taxRates);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(asRecord(row).basisPoints).toBe(800);
    }
  });

  it("loads starter materials only when the practice asks", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const before = await jar.send(harness.base, "/api/catalog");
    expect(expectStatus(before, 200).items).toEqual([]);
    const first = await jar.send(harness.base, "/api/catalog/starter", {
      method: "POST",
    });
    const items = asArray(expectStatus(first, 200).items).map(asRecord);
    expect(items.map((item) => item.name)).toEqual([
      "Articaine cartridges",
      "Lidocaine cartridges",
      "Mepivacaine cartridges",
      "Composite",
      "Bonding agent",
      "Endodontic files",
      "Nitrile gloves",
    ]);
    const packs = new Map(items.map((item) => [item.name, item]));
    expect(packs.get("Articaine cartridges")).toMatchObject({
      packSize: 50,
      clinicalUnit: "cartridge",
      taxCategory: "medicine",
      materialClass: "anaesthetics",
      gtin: null,
      highRisk: false,
    });
    expect(packs.get("Composite")?.materialClass).toBe("restorative");
    expect(packs.get("Bonding agent")?.materialClass).toBe("bonding");
    expect(packs.get("Endodontic files")?.materialClass).toBe("endodontic");
    expect(packs.get("Nitrile gloves")?.materialClass).toBe("disposables");
    expect(packs.get("Nitrile gloves")).toMatchObject({
      packSize: 100,
      clinicalUnit: "glove",
      taxCategory: "standard",
      gtin: null,
    });
    expect(packs.get("Endodontic files")).toMatchObject({
      packSize: 6,
      clinicalUnit: "file",
      taxCategory: "standard",
    });
    for (const item of items) {
      expect(Object.keys(item)).not.toContain("price");
      expect(Object.keys(item)).not.toContain("packCostMinor");
      expect(JSON.stringify(item)).not.toContain("depot");
    }
    const second = await jar.send(harness.base, "/api/catalog/starter", {
      method: "POST",
    });
    expect(asArray(expectStatus(second, 200).items)).toHaveLength(7);
  });

  it("rejects a catalog item that has no clinical class", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const missing = await jar.send(harness.base, "/api/catalog", {
      method: "POST",
      body: {
        name: "Alginate",
        packSize: 1,
        clinicalUnit: "tub",
        taxCategory: "standard",
      },
    });
    expect(missing.status).toBe(400);
  });

  it("writes off part of a lot and keeps that record inside the practice", async () => {
    const jarA = new Jar();
    const jarB = new Jar();
    await createPractice(jarA, harness.base);
    await createPractice(jarB, harness.base);
    const roomId = await addRoom(jarA, harness.base, "Surgery");
    const item = await addItem(jarA, harness.base, {
      name: "Composite",
      packSize: 2,
      clinicalUnit: "syringe",
      taxCategory: "standard",
      materialClass: "restorative",
    });
    const principal = await addStaff(
      jarA,
      harness.base,
      "Principal",
      "principal",
      "1111",
    );
    await signIn(jarA, harness.base, principal, "1111");
    await deliver(jarA, harness.base, {
      roomId,
      printedBillMinor: 250,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 1,
          lotCode: "LOT-W",
          expiryDate: "2027-06-01",
          packCostMinor: 250,
        },
      ],
    });
    const lots = asArray(
      expectStatus(await jarA.send(harness.base, "/api/lots"), 200).lots,
    ).map(asRecord);
    const lot = lots.find((row) => row.lotCode === "LOT-W");
    if (lot === undefined) throw new Error("missing lot");
    expect(lot.clinicalUnits).toBe(2);
    const written = await jarA.send(
      harness.base,
      `/api/lots/${String(lot.id)}/write-off`,
      {
        method: "POST",
        body: { quantityClinicalUnits: 1, reason: "damaged" },
      },
    );
    const writeOff = asRecord(expectStatus(written, 201).writeOff);
    expect(writeOff.valueMinor).toBe(125);
    expect(writeOff.remainingClinicalUnits).toBe(1);
    expect(writeOff.staffLabel).toBe("Principal");
    const after = asArray(
      expectStatus(await jarA.send(harness.base, "/api/lots"), 200).lots,
    ).map(asRecord);
    expect(after.find((row) => row.id === lot.id)?.clinicalUnits).toBe(1);
    const other = await jarB.send(harness.base, "/api/write-offs");
    expect(asArray(expectStatus(other, 200).writeOffs)).toEqual([]);
    const stolen = await jarB.send(
      harness.base,
      `/api/lots/${String(lot.id)}/write-off`,
      {
        method: "POST",
        body: { quantityClinicalUnits: 1, reason: "damaged" },
      },
    );
    expect(stolen.status).toBe(404);
  });

  it("lists low stock from clinical units and quarantines a recalled lot", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    await jar.send(harness.base, "/api/catalog/starter", { method: "POST" });
    const low = await jar.send(harness.base, "/api/purchases/low-stock");
    expect(names(expectStatus(low, 200).items)).toEqual([
      "Articaine cartridges",
      "Bonding agent",
      "Composite",
      "Endodontic files",
      "Lidocaine cartridges",
      "Mepivacaine cartridges",
      "Nitrile gloves",
    ]);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const gloves = asArray(
      expectStatus(await jar.send(harness.base, "/api/catalog"), 200).items,
    )
      .map(asRecord)
      .find((item) => item.name === "Nitrile gloves");
    if (gloves === undefined) {
      throw new Error("missing gloves");
    }
    const manager = await addStaff(
      jar,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    const nurse = await addStaff(
      jar,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    await signIn(jar, harness.base, manager, "2222");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(gloves.id),
          buyPacks: 1,
          lotCode: "GLOVE-1",
          expiryDate: "2027-01-01",
          packCostMinor: 0,
        },
      ],
    });
    const atReorder = names(
      expectStatus(
        await jar.send(harness.base, "/api/purchases/low-stock"),
        200,
      ).items,
    );
    expect(atReorder).toContain("Nitrile gloves");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(gloves.id),
          buyPacks: 1,
          lotCode: "GLOVE-2",
          expiryDate: "2027-02-01",
          packCostMinor: 0,
        },
      ],
    });
    const stocked = names(
      expectStatus(
        await jar.send(harness.base, "/api/purchases/low-stock"),
        200,
      ).items,
    );
    expect(stocked).not.toContain("Nitrile gloves");

    const quarantined = await jar.send(harness.base, "/api/lots/quarantine", {
      method: "POST",
      body: { lotCode: "GLOVE-1" },
    });
    const quarantineBody = expectStatus(quarantined, 200);
    expect(quarantineBody.quarantinedLotCount).toBe(1);
    expect(recallUnits(quarantineBody.recall)).toBe(100);
    await jar.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jar, harness.base, nurse, "1111");
    const blocked = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(gloves.id),
        roomId,
        quantityClinicalUnits: 100,
        asOfDate: "2026-11-11",
      },
      "glove-quarantine",
    );
    expect(blocked.status).toBe(201);
    expect(
      asRecord(asArray(asRecord(asRecord(blocked.json).dispense).draws)[0]),
    ).toMatchObject({ clinicalUnits: 100 });
    const draws = asArray(asRecord(asRecord(blocked.json).dispense).draws).map(
      asRecord,
    );
    const lots = asArray(
      expectStatus(await jar.send(harness.base, "/api/lots"), 200).lots,
    ).map(asRecord);
    const glove1 = lots.find((lot) => lot.lotCode === "GLOVE-1");
    expect(glove1?.clinicalUnits).toBe(100);
    expect(glove1?.quarantined).toBe(true);
    expect(draws.every((draw) => draw.lotId !== glove1?.id)).toBe(true);
  });

  it("locks a staff chip after five failed PINs until the owner clears it", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const nurse = await addStaff(
      jar,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const failed = await jar.send(harness.base, "/api/session/pin", {
        method: "POST",
        body: { staffId: nurse, pin: "9999" },
      });
      expect(failed.status).toBe(401);
      expect(asRecord(asRecord(failed.json).error).attemptsRemaining).toBe(
        5 - attempt,
      );
    }
    const locked = await jar.send(harness.base, "/api/session/pin", {
      method: "POST",
      body: { staffId: nurse, pin: "9999" },
    });
    expect(locked.status).toBe(423);
    expect(errorCode(locked)).toBe("pin_locked");
    const correctWhileLocked = await jar.send(
      harness.base,
      "/api/session/pin",
      {
        method: "POST",
        body: { staffId: nurse, pin: "1111" },
      },
    );
    expect(correctWhileLocked.status).toBe(423);
    const cleared = await jar.send(
      harness.base,
      `/api/staff/${nurse}/clear-lock`,
      { method: "POST" },
    );
    expect(asRecord(expectStatus(cleared, 200).staff).locked).toBe(false);
    const signedIn = await jar.send(harness.base, "/api/session/pin", {
      method: "POST",
      body: { staffId: nurse, pin: "1111" },
    });
    expect(signedIn.status).toBe(200);
  });

  it("trusts a device with the passphrase and asks for it again before export", async () => {
    const owner = new Jar();
    const practice = await createPractice(owner, harness.base);
    expect(owner.setCookie).toContain("HttpOnly");
    expect(owner.setCookie).toContain("dentax_session=");
    const nurse = await addStaff(
      owner,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    await signIn(owner, harness.base, nurse, "1111");
    const refused = await owner.send(harness.base, "/api/export");
    expect(refused.status).toBe(403);
    expect(errorCode(refused)).toBe("owner_required");
    const elevated = await owner.send(harness.base, "/api/session/owner", {
      method: "POST",
      body: { passphrase: PASSPHRASE },
    });
    expect(asRecord(expectStatus(elevated, 200).session).owner).toBe(true);
    const exported = await owner.send(harness.base, "/api/export");
    const file = JSON.stringify(expectStatus(exported, 200));
    expect(file).toContain(practice.code);
    expect(file).not.toContain(PASSPHRASE);
    expect(file).not.toContain("pinHash");
    expect(file).not.toContain("passphraseHash");
    expect(file).not.toContain("$2a$");
    expect(file).not.toContain("$2b$");

    const browser = new Jar();
    const anonymous = await browser.send(harness.base, "/api/staff");
    expect(anonymous.status).toBe(401);
    const wrong = await browser.send(harness.base, "/api/devices/trust", {
      method: "POST",
      body: { code: practice.code, passphrase: "wrong-passphrase" },
    });
    expect(wrong.status).toBe(401);
    expect(errorCode(wrong)).toBe("bad_passphrase");
    const lower = await browser.send(harness.base, "/api/devices/trust", {
      method: "POST",
      body: { code: practice.code.toLowerCase(), passphrase: PASSPHRASE },
    });
    expect(asRecord(expectStatus(lower, 200).session).owner).toBe(false);
    await browser.send(harness.base, "/api/session", { method: "DELETE" });
    const trusted = await browser.send(harness.base, "/api/devices/trust", {
      method: "POST",
      body: { code: practice.code, passphrase: PASSPHRASE },
    });
    expect(asRecord(expectStatus(trusted, 200).session).owner).toBe(false);
    const chips = asArray(
      expectStatus(await browser.send(harness.base, "/api/staff"), 200).staff,
    );
    expect(chips.map((chip) => asRecord(chip).label)).toContain("Nurse");
    const settings = await browser.send(harness.base, "/api/practice", {
      method: "PATCH",
      body: { legalName: "Recorded practice" },
    });
    expect(settings.status).toBe(403);
  });

  it("rejects patient-shaped fields and keeps the audit log append-only", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const patient = await jar.send(harness.base, "/api/rooms", {
      method: "POST",
      body: { name: "Surgery", patient: "hidden" },
    });
    expect(patient.status).toBe(400);
    expect(errorCode(patient)).toBe("rejected_field");
    const nhs = await jar.send(harness.base, "/api/rooms", {
      method: "POST",
      body: { name: "Surgery", "NHS Number": "000" },
    });
    expect(errorCode(nhs)).toBe("rejected_field");
    const nested = await jar.send(harness.base, "/api/suppliers", {
      method: "POST",
      body: { name: "Depot", notes: { clinical_chart: true } },
    });
    expect(errorCode(nested)).toBe("rejected_field");
    const query = await jar.send(harness.base, "/api/lots?practiceId=other");
    expect(query.status).toBe(400);
    const room = await addRoom(jar, harness.base, "Surgery");
    expect(room).not.toBe("");
    const removed = await jar.send(harness.base, "/api/audit/event-1", {
      method: "DELETE",
    });
    expect(removed.status).toBe(405);
    expect(errorCode(removed)).toBe("audit_append_only");
    const edited = await jar.send(harness.base, "/api/audit", {
      method: "PATCH",
      body: { action: "tamper" },
    });
    expect(edited.status).toBe(405);
    expect(() => harness.db.exec("DELETE FROM audit_events")).toThrow();
    expect(() =>
      harness.db.exec("UPDATE audit_events SET action = 'tamper'"),
    ).toThrow();
    const events = asArray(
      expectStatus(await jar.send(harness.base, "/api/audit"), 200).events,
    );
    expect(events.length).toBeGreaterThan(0);
  });

  it("normalizes a GTIN and fills Bahrain currency from the country", async () => {
    const jar = new Jar();
    const bahrain = await createPractice(jar, harness.base, "BH");
    expect(bahrain.practice).toMatchObject({
      currency: "BHD",
      minorUnitExponent: 3,
      billToleranceMinor: 50,
    });
    const body = "000000000000";
    const gtin13 = `${body}${String(ean13CheckDigit(body))}`;
    const created = await addItem(jar, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
      gtin: `0${gtin13}`,
    });
    expect(created.gtin).toBe(gtin13);
    const bad = await jar.send(harness.base, "/api/catalog", {
      method: "POST",
      body: {
        name: "Bonding agent",
        packSize: 1,
        clinicalUnit: "bottle",
        taxCategory: "standard",
        materialClass: "bonding",
        gtin: "0000000000001",
      },
    });
    expect(bad.status).toBe(400);
    expect(errorCode(bad)).toBe("check_digit");
  });

  it("reports the in-date quantity that remained when a dispense is short", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const item = await addItem(jar, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const principal = await addStaff(
      jar,
      harness.base,
      "Principal",
      "principal",
      "1111",
    );
    await signIn(jar, harness.base, principal, "1111");
    await deliver(jar, harness.base, {
      roomId,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(item.id),
          buyPacks: 2,
          lotCode: "LOT-SHORT",
          expiryDate: "2027-01-01",
          packCostMinor: 0,
        },
      ],
    });
    const short = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(item.id),
        roomId,
        quantityClinicalUnits: 5,
        asOfDate: "2026-11-11",
      },
      "short-once",
    );
    expect(short.status).toBe(409);
    expect(errorCode(short)).toBe("insufficient_in_date");
    expect(asRecord(asRecord(short.json).error).remainingClinicalUnits).toBe(2);
    expect(await onHand(jar, harness.base, "LOT-SHORT")).toBe(2);
    const again = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(item.id),
        roomId,
        quantityClinicalUnits: 5,
        asOfDate: "2026-11-11",
      },
      "short-once",
    );
    expect(again.status).toBe(409);
    expect(await onHand(jar, harness.base, "LOT-SHORT")).toBe(2);
  });

  it("receives part of a purchase order and accepts the supplier invoice", async () => {
    const jar = new Jar();
    await createPractice(jar, harness.base);
    const version = harness.db.prepare("PRAGMA user_version").get() as {
      user_version: number | bigint;
    };
    expect(Number(version.user_version)).toBe(4);
    const roomId = await addRoom(jar, harness.base, "Surgery");
    const supplierId = await addSupplier(jar, harness.base, "Depot");
    const item = await addItem(jar, harness.base, {
      name: "Composite",
      packSize: 2,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const nurse = await addStaff(
      jar,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    const manager = await addStaff(
      jar,
      harness.base,
      "Manager",
      "practice-manager",
      "2222",
    );
    await signIn(jar, harness.base, nurse, "1111");
    const refused = await jar.send(harness.base, "/api/purchase-orders", {
      method: "POST",
      body: {
        supplierId,
        lines: [{ catalogItemId: String(item.id), orderedPacks: 4 }],
      },
    });
    expect(refused.status).toBe(403);
    expect(errorCode(refused)).toBe("forbidden");

    await jar.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jar, harness.base, manager, "2222");
    const created = await jar.send(harness.base, "/api/purchase-orders", {
      method: "POST",
      body: {
        supplierId,
        lines: [{ catalogItemId: String(item.id), orderedPacks: 4 }],
      },
    });
    const order = asRecord(expectStatus(created, 201).purchaseOrder);
    const lineId = String(asRecord(asArray(order.lines)[0]).id);
    expect(order.open).toBe(true);
    const priced = pricePresetLine({
      rows: listTaxPresetRows(),
      country: "GB",
      category: "standard",
      quantityNumerator: 1,
      quantityDenominator: 1,
      unitPriceMinor: 5,
      usStateRateBps: null,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) {
      return;
    }
    const over = await jar.send(
      harness.base,
      `/api/purchase-orders/${String(order.id)}/receive`,
      {
        method: "POST",
        body: {
          roomId,
          printedBillMinor: priced.value.totalMinor,
          lines: [
            {
              lineId,
              buyPacks: 5,
              lotCode: "LOT-OVER",
              expiryDate: "2027-04-01",
              packCostMinor: 5,
            },
          ],
        },
      },
    );
    expect(over.status).toBe(409);
    expect(errorCode(over)).toBe("over_receipt");
    expect(await onHand(jar, harness.base)).toBe(0);

    const partial = await jar.send(
      harness.base,
      `/api/purchase-orders/${String(order.id)}/receive`,
      {
        method: "POST",
        body: {
          roomId,
          printedBillMinor: priced.value.totalMinor + 6,
          lines: [
            {
              lineId,
              buyPacks: 1,
              lotCode: "LOT-PART",
              expiryDate: "2027-04-01",
              packCostMinor: 5,
            },
          ],
        },
      },
    );
    const received = expectStatus(partial, 201);
    const delivery = asRecord(received.delivery);
    const updated = asRecord(received.purchaseOrder);
    expect(delivery.purchaseOrderId).toBe(order.id);
    expect(asRecord(asArray(delivery.lines)[0]).clinicalUnits).toBe(
      clinicalUnitsFromPacks(1, 2),
    );
    expect(asRecord(asArray(updated.lines)[0]).receivedPacks).toBe(1);
    expect(updated.open).toBe(true);
    expect(await onHand(jar, harness.base, "LOT-PART")).toBe(2);

    const outside = assessSupplierInvoice({
      deliveryTotalsMinor: [priced.value.totalMinor],
      printedMinor: priced.value.totalMinor + 6,
      toleranceMinor: 5,
    });
    const invoice = await jar.send(harness.base, "/api/invoices", {
      method: "POST",
      body: {
        supplierId,
        deliveryId: String(delivery.id),
        reference: "BILL-1",
        printedMinor: priced.value.totalMinor + 6,
      },
    });
    const recorded = asRecord(expectStatus(invoice, 201).invoice);
    expect(recorded.insideTolerance).toBe(outside.insideTolerance);
    expect(recorded.absoluteGapMinor).toBe(outside.absoluteGapMinor);
    expect(recorded.computedMinor).toBe(delivery.computedMinor);
    const accepted = await jar.send(
      harness.base,
      `/api/invoices/${String(recorded.id)}/accept`,
      { method: "POST" },
    );
    expect(asRecord(expectStatus(accepted, 200).invoice).accepted).toBe(true);
    const twice = await jar.send(
      harness.base,
      `/api/invoices/${String(recorded.id)}/accept`,
      { method: "POST" },
    );
    expect(twice.status).toBe(409);
    expect(errorCode(twice)).toBe("already_accepted");
    const duplicate = await jar.send(harness.base, "/api/invoices", {
      method: "POST",
      body: {
        supplierId,
        deliveryId: String(delivery.id),
        reference: "BILL-2",
        printedMinor: priced.value.totalMinor,
      },
    });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate)).toBe("invoice_exists");

    const removed = await jar.send(
      harness.base,
      `/api/purchase-orders/${String(order.id)}`,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(409);
    expect(errorCode(removed)).toBe("order_received");
    const managerUse = await dispense(
      jar,
      harness.base,
      {
        catalogItemId: String(item.id),
        roomId,
        quantityClinicalUnits: 1,
        asOfDate: "2026-11-11",
      },
      "manager-still-cannot",
    );
    expect(errorCode(managerUse)).toBe("forbidden");
    expect(await onHand(jar, harness.base, "LOT-PART")).toBe(2);
  });

  it("moves clinical units inside a practice and inside a group", async () => {
    const jarA = new Jar();
    const jarB = new Jar();
    const practiceA = await createPractice(jarA, harness.base);
    const practiceB = await createPractice(jarB, harness.base);
    const roomA1 = await addRoom(jarA, harness.base, "Surgery");
    const roomA2 = await addRoom(jarA, harness.base, "Store");
    const roomB = await addRoom(jarB, harness.base, "Surgery");
    const itemA = await addItem(jarA, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    await addItem(jarB, harness.base, {
      name: "Composite",
      packSize: 1,
      clinicalUnit: "syringe",
      taxCategory: "standard",
    });
    const principal = await addStaff(
      jarA,
      harness.base,
      "Principal",
      "principal",
      "3333",
    );
    const nurse = await addStaff(
      jarA,
      harness.base,
      "Nurse",
      "dental-nurse",
      "1111",
    );
    await signIn(jarA, harness.base, principal, "3333");
    await deliver(jarA, harness.base, {
      roomId: roomA1,
      printedBillMinor: 0,
      lines: [
        {
          catalogItemId: String(itemA.id),
          buyPacks: 10,
          lotCode: "MOVE-1",
          expiryDate: "2027-08-01",
          packCostMinor: 250,
        },
      ],
    });
    const source = asArray(
      expectStatus(await jarA.send(harness.base, "/api/lots"), 200).lots,
    )
      .map(asRecord)
      .find((lot) => lot.lotCode === "MOVE-1");
    if (source === undefined) throw new Error("missing lot");
    expect(source.costPerClinicalUnitMinor).toBe(costPerClinicalUnit(250, 1));

    const blocked = await jarA.send(harness.base, "/api/transfers", {
      method: "POST",
      body: {
        lotId: String(source.id),
        quantityClinicalUnits: 2,
        destinationRoomId: roomB,
        destinationPracticeId: practiceB.id,
      },
    });
    expect(blocked.status).toBe(404);
    expect(errorCode(blocked)).toBe("outside_group");
    expect(await onHand(jarB, harness.base)).toBe(0);
    expect(await onHand(jarA, harness.base, "MOVE-1")).toBe(10);

    await jarA.send(harness.base, "/api/session/lock", { method: "POST" });
    await jarA.send(harness.base, "/api/session/owner", {
      method: "POST",
      body: { passphrase: PASSPHRASE },
    });
    const created = expectStatus(
      await jarA.send(harness.base, "/api/groups", {
        method: "POST",
        body: { name: "Shared" },
      }),
      201,
    );
    const code = String(asRecord(created.group).code);
    expect(code.length).toBeGreaterThan(0);
    const joined = expectStatus(
      await jarB.send(harness.base, "/api/groups/join", {
        method: "POST",
        body: { code },
      }),
      200,
    );
    expect(
      asArray(asRecord(joined.group).members)
        .map((member) => asRecord(member).practiceId)
        .sort(),
    ).toEqual([practiceA.id, practiceB.id].sort());

    await signIn(jarA, harness.base, principal, "3333");
    const sameRoom = await jarA.send(harness.base, "/api/transfers", {
      method: "POST",
      body: {
        lotId: String(source.id),
        quantityClinicalUnits: 1,
        destinationRoomId: roomA1,
      },
    });
    expect(errorCode(sameRoom)).toBe("same_location");

    const moved = expectStatus(
      await jarA.send(harness.base, "/api/transfers", {
        method: "POST",
        body: {
          lotId: String(source.id),
          quantityClinicalUnits: 4,
          destinationRoomId: roomA2,
        },
      }),
      201,
    );
    expect(asRecord(moved.transfer)).toMatchObject({
      lotCode: "MOVE-1",
      expiryDate: "2027-08-01",
      costPerClinicalUnitMinor: 250,
      quantityClinicalUnits: 4,
      destinationRoomId: roomA2,
    });
    const afterRoom = asArray(
      expectStatus(await jarA.send(harness.base, "/api/lots"), 200).lots,
    ).map(asRecord);
    expect(
      afterRoom.find((lot) => lot.roomId === roomA1 && lot.lotCode === "MOVE-1")
        ?.clinicalUnits,
    ).toBe(6);
    expect(
      afterRoom.find(
        (lot) => lot.roomId === roomA2 && lot.lotCode === "MOVE-1",
      ),
    ).toMatchObject({
      clinicalUnits: 4,
      expiryDate: "2027-08-01",
      costPerClinicalUnitMinor: 250,
    });

    const sourceAfter = afterRoom.find(
      (lot) => lot.roomId === roomA1 && lot.lotCode === "MOVE-1",
    );
    const sent = expectStatus(
      await jarA.send(harness.base, "/api/transfers", {
        method: "POST",
        body: {
          lotId: String(sourceAfter?.id),
          quantityClinicalUnits: 2,
          destinationRoomId: roomB,
          destinationPracticeId: practiceB.id,
        },
      }),
      201,
    );
    expect(asRecord(sent.transfer).destinationPracticeId).toBe(practiceB.id);
    expect(await onHand(jarA, harness.base, "MOVE-1")).toBe(8);
    const arrived = asArray(
      expectStatus(await jarB.send(harness.base, "/api/lots"), 200).lots,
    ).map(asRecord);
    expect(arrived).toHaveLength(1);
    expect(arrived[0]).toMatchObject({
      lotCode: "MOVE-1",
      clinicalUnits: 2,
      expiryDate: "2027-08-01",
      costPerClinicalUnitMinor: 250,
      roomId: roomB,
    });
    expect(
      asArray(
        expectStatus(await jarB.send(harness.base, "/api/deliveries"), 200)
          .deliveries,
      ),
    ).toHaveLength(0);

    const recall = asRecord(
      expectStatus(
        await jarA.send(harness.base, "/api/recalls?lotCode=MOVE-1"),
        200,
      ).recall,
    );
    expect(recall.inGroup).toBe(true);
    expect(recallUnits(recall)).toBe(10);
    const practiceIds = asArray(recall.byPractice).map((row) =>
      String(asRecord(row).practiceId),
    );
    expect(practiceIds).toContain(practiceA.id);
    expect(practiceIds).toContain(practiceB.id);
    expect(
      asArray(recall.byRoom)
        .map((row) => String(asRecord(row).roomName))
        .sort(),
    ).toEqual(["Store", "Surgery", "Surgery"].sort());

    const events = asArray(
      expectStatus(await jarA.send(harness.base, "/api/audit"), 200).events,
    ).map(asRecord);
    expect(events.some((event) => event.action === "transfer.moved")).toBe(
      true,
    );
    expect(events.some((event) => event.action === "transfer.sent")).toBe(true);
    const received = asArray(
      expectStatus(await jarB.send(harness.base, "/api/audit"), 200).events,
    ).map(asRecord);
    expect(received.some((event) => event.action === "transfer.received")).toBe(
      true,
    );

    await jarA.send(harness.base, "/api/session/lock", { method: "POST" });
    await signIn(jarA, harness.base, nurse, "1111");
    const refused = await jarA.send(harness.base, "/api/transfers", {
      method: "POST",
      body: {
        lotId: String(source.id),
        quantityClinicalUnits: 1,
        destinationRoomId: roomA2,
      },
    });
    expect(refused.status).toBe(403);
    expect(await onHand(jarA, harness.base, "MOVE-1")).toBe(8);
  });
});

describe("undo window", () => {
  it("restores the lot inside five minutes and refuses the next instant", async () => {
    let current = new Date("2026-06-01T09:00:00.000Z");
    const harness = await start(() => current);
    try {
      const jar = new Jar();
      await createPractice(jar, harness.base);
      const roomId = await addRoom(jar, harness.base, "Surgery");
      const item = await addItem(jar, harness.base, {
        name: "Mepivacaine cartridges",
        packSize: 1,
        clinicalUnit: "cartridge",
        taxCategory: "medicine",
      });
      const manager = await addStaff(
        jar,
        harness.base,
        "Manager",
        "practice-manager",
        "2222",
      );
      const nurse = await addStaff(
        jar,
        harness.base,
        "Nurse",
        "dental-nurse",
        "1111",
      );
      await signIn(jar, harness.base, manager, "2222");
      await deliver(jar, harness.base, {
        roomId,
        printedBillMinor: 0,
        lines: [
          {
            catalogItemId: String(item.id),
            buyPacks: 10,
            lotCode: "LOT-UNDO",
            expiryDate: "2026-12-31",
            packCostMinor: 0,
          },
        ],
      });
      await jar.send(harness.base, "/api/session/lock", { method: "POST" });
      await signIn(jar, harness.base, nurse, "1111");
      const first = await dispense(
        jar,
        harness.base,
        {
          catalogItemId: String(item.id),
          roomId,
          quantityClinicalUnits: 1,
          asOfDate: "2026-06-01",
        },
        "undo-first",
      );
      expect(first.status).toBe(201);
      const savedAt = String(asRecord(asRecord(first.json).dispense).savedAt);
      expect(await onHand(jar, harness.base)).toBe(9);
      current = new Date(Date.parse(savedAt) + 5 * 60 * 1000);
      const undone = await jar.send(
        harness.base,
        `/api/dispenses/${String(asRecord(asRecord(first.json).dispense).id)}/undo`,
        { method: "POST" },
      );
      expectStatus(undone, 200);
      expect(await onHand(jar, harness.base)).toBe(10);

      current = new Date("2026-06-01T10:00:00.000Z");
      const second = await dispense(
        jar,
        harness.base,
        {
          catalogItemId: String(item.id),
          roomId,
          quantityClinicalUnits: 1,
          asOfDate: "2026-06-01",
        },
        "undo-second",
      );
      const secondSaved = String(
        asRecord(asRecord(second.json).dispense).savedAt,
      );
      current = new Date(Date.parse(secondSaved) + 5 * 60 * 1000 + 1);
      const late = await jar.send(
        harness.base,
        `/api/dispenses/${String(asRecord(asRecord(second.json).dispense).id)}/undo`,
        { method: "POST" },
      );
      expect(late.status).toBe(409);
      expect(errorCode(late)).toBe("window_closed");
      expect(await onHand(jar, harness.base)).toBe(9);
    } finally {
      await harness.close();
    }
  });
});

async function start(now?: () => Date): Promise<Harness> {
  const directory = mkdtempSync(join(tmpdir(), "dentax-"));
  const dbPath = join(directory, "dentax.sqlite");
  const db = openDatabase(dbPath);
  const app = now === undefined ? createApp({ db }) : createApp({ db, now });
  const server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The test server did not bind a port.");
  }
  return {
    base: `http://127.0.0.1:${String(address.port)}`,
    db,
    dbPath,
    async close() {
      await closeServer(server);
      db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
    server.closeAllConnections();
  });
}

async function createPractice(
  jar: Jar,
  base: string,
  country = "GB",
  extra: Record<string, string> = {},
): Promise<{
  id: string;
  code: string;
  country: string;
  practice: Record<string, unknown>;
}> {
  const response = await jar.send(base, "/api/practices", {
    method: "POST",
    body: { country, passphrase: PASSPHRASE, ...extra },
  });
  const practice = asRecord(expectStatus(response, 201).practice);
  return {
    id: String(practice.id),
    code: String(practice.code),
    country: String(practice.country),
    practice,
  };
}

async function addSupplier(
  jar: Jar,
  base: string,
  name: string,
): Promise<string> {
  const response = await jar.send(base, "/api/suppliers", {
    method: "POST",
    body: { name },
  });
  return String(asRecord(expectStatus(response, 201).supplier).id);
}

async function addRoom(jar: Jar, base: string, name: string): Promise<string> {
  const response = await jar.send(base, "/api/rooms", {
    method: "POST",
    body: { name },
  });
  return String(asRecord(expectStatus(response, 201).room).id);
}

async function addStaff(
  jar: Jar,
  base: string,
  label: string,
  roleId: string,
  pin: string,
): Promise<string> {
  const response = await jar.send(base, "/api/staff", {
    method: "POST",
    body: { label, roleId, pin },
  });
  return String(asRecord(expectStatus(response, 201).staff).id);
}

async function addItem(
  jar: Jar,
  base: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await jar.send(base, "/api/catalog", {
    method: "POST",
    body: { materialClass: "restorative", ...body },
  });
  return asRecord(expectStatus(response, 201).item);
}

async function signIn(
  jar: Jar,
  base: string,
  staffId: string,
  pin: string,
): Promise<void> {
  const response = await jar.send(base, "/api/session/pin", {
    method: "POST",
    body: { staffId, pin },
  });
  expectStatus(response, 200);
}

async function deliver(
  jar: Jar,
  base: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const response = await jar.send(base, "/api/deliveries", {
    method: "POST",
    body,
  });
  return asRecord(expectStatus(response, 201).delivery);
}

async function dispense(
  jar: Jar,
  base: string,
  body: unknown,
  key: string,
): Promise<ApiResult> {
  return jar.send(base, "/api/dispenses", {
    method: "POST",
    body,
    headers: { "idempotency-key": key },
  });
}

async function onHand(
  jar: Jar,
  base: string,
  lotCode?: string,
): Promise<number> {
  const response = await jar.send(base, "/api/lots");
  return asArray(expectStatus(response, 200).lots)
    .map(asRecord)
    .filter((lot) => lotCode === undefined || lot.lotCode === lotCode)
    .reduce((sum, lot) => sum + Number(lot.clinicalUnits), 0);
}

function lineUnits(delivery: Record<string, unknown>): number {
  return asArray(delivery.lines)
    .map(asRecord)
    .reduce((sum, line) => sum + Number(line.clinicalUnits), 0);
}

function recallUnits(value: unknown): number {
  const report = asRecord(value);
  return asArray(report.byPractice)
    .map(asRecord)
    .reduce((sum, row) => sum + Number(row.clinicalUnits), 0);
}

function names(value: unknown, key = "name"): string[] {
  return asArray(value)
    .map((entry) => String(asRecord(entry)[key]))
    .sort();
}

function expectStatus(
  response: ApiResult,
  status: number,
): Record<string, unknown> {
  expect(response.status, JSON.stringify(response.json)).toBe(status);
  return asRecord(response.json);
}

function errorCode(response: ApiResult): string {
  return String(asRecord(asRecord(response.json).error).code);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`expected object, received ${JSON.stringify(value)}`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`expected array, received ${JSON.stringify(value)}`);
  }
  return value;
}

function cookieLines(headers: Headers): string[] {
  const extended = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof extended.getSetCookie === "function") {
    return extended.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single === null ? [] : [single];
}
