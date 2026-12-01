import test from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  apply,
  balance,
  dateAfter,
  defaultCategories,
} from "../src/model.js";
import { parseBarcodeInput } from "../src/gs1.js";
import { parseCatalogue } from "../src/catalogue.js";
import { purchaseAmounts } from "../src/quantities.js";
const owner = { id: "o", name: "Owner", role: "Owner" },
  dentist = { id: "d", name: "Dentist", role: "Dentist" },
  nurse = { id: "n", name: "Nurse", role: "Dental nurse" };
test("order, partial receipt, separate batches, transfer, usage, waste and replay", () => {
  let s = sample(),
    n = balance(s, "m0");
  const act = (a, u = owner) => (s = apply(s, a, u));
  act({
    type: "Order",
    id: "order",
    material: "m0",
    qty: 10,
    supplier: "henry",
    price: 35,
    vat: 20,
    expected: dateAfter(5),
  });
  assert.equal(balance(s, "m0"), n);
  for (const [batch, qty] of [
    ["a", 5],
    ["b", 3],
  ])
    act({
      type: "Receive",
      id: batch,
      order: "order",
      qty,
      batch,
      expiry: dateAfter(batch === "a" ? 12 : 40),
      location: "Main stockroom",
    });
  assert.equal(s.orders.find((o) => o.id === "order").received, 8);
  assert.equal(balance(s, "m0"), n + 8);
  act({
    type: "Transfer",
    id: "t",
    lot: "a-lot",
    destination: "Surgery 1",
    qty: 2,
    reason: "Chair stock",
  });
  assert.equal(balance(s, "m0"), n + 8);
  const usage = {
    type: "Usage",
    id: "u",
    lot: "t-lot",
    qty: 1,
    reason: "Restoration",
  };
  act(usage, dentist);
  act(usage, dentist);
  assert.equal(s.events.filter((e) => e.id === "u").length, 1);
  act(
    {
      type: "Wastage",
      id: "w",
      lot: "t-lot",
      qty: 0.2,
      reason: "Unused portion",
    },
    nurse,
  );
  assert.equal(s.lots.find((l) => l.id === "t-lot").qty, 0.8);
  assert.equal(balance(s, "m0"), n + 6.8);
});
test("stock count requires approval, retains history and detects later movement", () => {
  let s = sample();
  const count = {
    type: "Stock count",
    id: "c",
    lot: "l0",
    qty: 9,
    reason: "Shelf count",
  };
  s = apply(s, count, nurse);
  assert.equal(s.lots[0].qty, 12);
  assert.throws(() =>
    apply(s, { type: "Approve count", id: "a", count: "c" }, nurse),
  );
  const changed = apply(
    s,
    { type: "Usage", id: "u", lot: "l0", qty: 0.1, reason: "Restoration" },
    dentist,
  );
  assert.throws(
    () => apply(changed, { type: "Approve count", id: "a", count: "c" }, owner),
    /moved/,
  );
  const corrected = apply(
    changed,
    {
      type: "Correction",
      id: "reverse-use",
      event: "u",
      reason: "Entered in error",
    },
    owner,
  );
  assert.equal(corrected.lots[0].qty, 12);
  assert.throws(
    () =>
      apply(
        corrected,
        { type: "Approve count", id: "approve-stale", count: "c" },
        owner,
      ),
    /moved/,
  );
  s = apply(s, { type: "Approve count", id: "a", count: "c" }, owner);
  assert.equal(s.lots[0].qty, 9);
  assert.equal(s.counts[0].expected, 12);
  assert.equal(s.events.filter((e) => e.type !== "Opening balance").length, 2);
});
test("price permission, expired batch and overdraft", () => {
  let s = sample();
  assert.throws(
    () => apply(s, { type: "Material", id: "m" }, dentist),
    /access/,
  );
  s.lots[0].expiry = dateAfter(-1);
  assert.equal(balance(s, "m0"), 0);
  assert.throws(
    () => apply(s, { type: "Usage", lot: "l0", qty: 0.1, id: "u" }, dentist),
    /expired/,
  );
  assert.throws(
    () => apply(s, { type: "Wastage", lot: "l0", qty: 13, id: "w" }, nurse),
    /exceeds/,
  );
});
test("pack conversion, discount, quarantine and traceable reversal", () => {
  let s = sample();
  s.materials[0].packSize = 100;
  const act = (a) => (s = apply(s, a, owner));
  act({
    type: "Order",
    id: "o",
    material: "m0",
    qty: 2,
    supplier: "henry",
    price: 50,
    discount: 10,
    vat: 20,
    expected: dateAfter(1),
  });
  act({
    type: "Receive",
    id: "r",
    order: "o",
    qty: 1,
    batch: "pack",
    expiry: dateAfter(30),
    location: "Main stockroom",
  });
  const lot = "r-lot";
  assert.equal(s.lots.at(-1).qty, 100);
  assert.equal(s.lots.at(-1).cost, 0.45);
  act({ type: "Usage", id: "u", lot, qty: 0.25, reason: "Restoration" });
  act({ type: "Correction", id: "c", event: "u", reason: "Wrong batch" });
  assert.equal(s.lots.at(-1).qty, 100);
  assert.throws(() =>
    act({ type: "Correction", id: "cc", event: "u", reason: "Again" }),
  );
  act({ type: "Quarantine", id: "q", lot, reason: "Supplier recall" });
  assert.throws(
    () => act({ type: "Usage", id: "x", lot, qty: 1, reason: "Restoration" }),
    /quarantined/,
  );
});

test("a delegated manager approves the complete order only within the owner's limit", () => {
  let state = sample();
  const manager = { id: "mgr", name: "Manager", role: "Practice manager" };
  const order = {
    id: "delegated-order",
    type: "Order",
    status: "Draft",
    supplier: "henry",
    expected: dateAfter(3),
    shipping: 2,
    lines: [
      { material: "m0", qty: 2, price: 10, discount: 10, vat: 20 },
      { material: "m1", qty: 1, price: 8, vat: 0 },
    ],
  };
  assert.throws(
    () => apply(state, { ...order, status: "Sent" }, manager),
    /draft/,
  );
  state = apply(state, order, manager);
  state = apply(
    state,
    {
      id: "submit",
      type: "Order status",
      order: order.id,
      status: "Awaiting approval",
    },
    manager,
  );
  const approve = {
    id: "approve",
    type: "Order status",
    order: order.id,
    status: "Approved",
  };
  assert.throws(() => apply(state, approve, manager), /Owner approval/);
  const limit = { id: "limit", type: "Approval limit", limit: "31.59" };
  assert.throws(() => apply(state, limit, manager), /owner/);
  state = apply(state, limit, owner);
  assert.throws(() => apply(state, approve, manager), /Owner approval/);
  state = apply(state, { ...limit, id: "limit-raised", limit: "31.60" }, owner);
  state = apply(state, approve, manager);
  assert.ok(
    state.orders
      .filter(
        (o) => o.number === state.orders.find((o) => o.id === order.id).number,
      )
      .every((o) => o.status === "Approved"),
  );
  assert.equal(state.events[0].actorId, manager.id);
});

test("material master assigns IDs, validates default location, supports custom categories and rejects patient data", () => {
  let state = sample();
  assert.ok(defaultCategories.includes("Bonding agents and etchants"));
  assert.throws(
    () =>
      apply(
        state,
        {
          id: "bad-gdpr",
          type: "Usage",
          lot: "l0",
          qty: 0.1,
          patientName: "Jane Doe",
        },
        dentist,
      ),
    /Patient details/,
  );
  assert.throws(
    () =>
      apply(
        state,
        {
          id: "bad-loc",
          type: "Material",
          name: "Composite flow",
          category: "Restorative materials",
          unit: "syringe",
          minimum: 2,
          price: 18,
          supplier: "henry",
          defaultLocation: "Unknown room",
        },
        owner,
      ),
    /default location/,
  );
  state = apply(
    state,
    {
      id: "cat-add",
      type: "Category",
      name: "Implantology",
    },
    owner,
  );
  assert.ok(state.categories.includes("Implantology"));
  state = apply(
    state,
    {
      id: "mat-new",
      type: "Material",
      name: "Titanium abutment",
      category: "Implantology",
      unit: "piece",
      minimum: 2,
      price: 65,
      supplier: "henry",
      defaultLocation: "Surgery 1",
    },
    owner,
  );
  assert.equal(state.materials.at(-1).code, "MAT007");
  assert.equal(state.materials.at(-1).defaultLocation, "Surgery 1");
});

test("partially received purchase orders can be closed when remaining backorders are resolved", () => {
  let state = sample();
  state = apply(
    state,
    {
      id: "part-order",
      type: "Order",
      material: "m0",
      supplier: "henry",
      qty: 5,
      price: 34.5,
      vat: 20,
      expected: dateAfter(4),
    },
    owner,
  );
  state = apply(
    state,
    {
      id: "part-recv",
      type: "Receive",
      order: "part-order",
      qty: 3,
      batch: "P1",
      expiry: dateAfter(120),
      location: "Main stockroom",
    },
    owner,
  );
  assert.equal(state.orders.at(-1).status, "Part received");
  state = apply(
    state,
    {
      id: "close-short",
      type: "Order status",
      order: "part-order",
      status: "Closed",
    },
    owner,
  );
  assert.equal(state.orders.at(-1).status, "Closed");
});

test("GS1 barcode parser extracts GTIN, expiry (including day 00), batch and serial number", () => {
  const parenthesized = parseBarcodeInput(
    "(01)05012345678900(17)270200(10)LOT-A9(21)SN44",
  );
  assert.equal(parenthesized.gtin, "5012345678900");
  assert.equal(parenthesized.expiry, "2027-02-28");
  assert.equal(parenthesized.batch, "LOT-A9");
  assert.equal(parenthesized.serialNumber, "SN44");

  const fnc1 = parseBarcodeInput(
    "]C101050123456789001728061510BATCH22\x1d21SER99",
  );
  assert.equal(fnc1.gtin, "5012345678900");
  assert.equal(fnc1.expiry, "2028-06-15");
  assert.equal(fnc1.batch, "BATCH22");
  assert.equal(fnc1.serialNumber, "SER99");
});

test("purchaseAmounts uses exact fixed-point integer rounding for discounts, VAT, delivery and minimum spend", () => {
  const result = purchaseAmounts(3, 19.99, 10, 20, 4.5, 53.973);
  assert.equal(result.netPence, 5847);
  assert.equal(result.grossPence, 6927);
  assert.equal(result.meetsMinimum, true);
  assert.equal(
    purchaseAmounts(3, 19.99, 10, 20, 4.5, 53.974).meetsMinimum,
    false,
  );
});

test("catalogue CSV import preserves optional fields and delivery discrepancies retain structured kind", () => {
  const rows = parseCatalogue(
    "name,category,unit,packSize,price,minimum,supplier,code,brand,gtin,defaultLocation\n" +
      "Septodont Lignospan,Anaesthetics,cartridge,50,36.50,100,Henry Schein Dental,MAT901,Septodont,5012345678900,Surgery 1\n",
  );
  assert.equal(rows[0].code, "MAT901");
  assert.equal(rows[0].brand, "Septodont");
  assert.equal(rows[0].gtin, "5012345678900");
  assert.equal(rows[0].defaultLocation, "Surgery 1");

  let state = sample();
  state = apply(state, { id: "imp-1", type: "Catalogue import", rows }, owner);
  const imported = state.materials.find((m) => m.code === "MAT901");
  assert.equal(imported.brand, "Septodont");
  assert.equal(imported.gtin, "5012345678900");
  assert.equal(imported.defaultLocation, "Surgery 1");

  state = apply(
    state,
    {
      id: "ord-disc",
      type: "Order",
      material: "m0",
      supplier: "henry",
      qty: 2,
      price: 35,
      vat: 20,
      expected: dateAfter(4),
    },
    owner,
  );
  state = apply(
    state,
    {
      id: "disc-kind",
      type: "Delivery discrepancy",
      order: "ord-disc",
      kind: "Short delivery",
      qty: 1,
      reason: "1 box missing from outer carton",
    },
    owner,
  );
  assert.equal(state.discrepancies.at(-1).kind, "Short delivery");
});
