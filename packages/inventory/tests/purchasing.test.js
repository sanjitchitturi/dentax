import { decisions, deferredUntil } from "../src/decisions.js";
import { sampleWorkspace } from "../src/model.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sample, apply, dateAfter } from "../src/model.js";
import { review, quotes, savings } from "../src/purchasing.js";
import { parseCatalogue } from "../src/catalogue.js";
const now = new Date().toISOString(),
  today = now.slice(0, 10),
  owner = { id: "owner", name: "Owner", role: "Owner" };
const act = (s, type, fields) =>
  apply(s, { type, id: crypto.randomUUID(), ...fields }, owner, now);
function fixture() {
  const s = sample(),
    m = s.materials[0];
  m.target = 34;
  m.packSize = 5;
  m.price = 25;
  s.orders[0].packSize = 1;
  return s;
}
test("reorder includes only usable stock and inbound quantities due in time", () => {
  const s = fixture(),
    m = s.materials[0];
  let r = review(s, m, today);
  assert.deepEqual(
    [r.need, r.usable, r.inbound, r.short, r.packs, r.surplus],
    [34, 12, 10, 12, 3, 3],
  );
  s.lots[0].quarantined = true;
  s.orders[0].expected = dateAfter(20);
  r = review(s, m, today);
  assert.equal(r.usable, 0);
  assert.equal(r.late, 10);
  assert.equal(r.inbound, 0);
});
test("four reconciled weeks enable demand forecasting and cap expiring stock", () => {
  const s = fixture(),
    m = s.materials[0];
  s.lots[0].expiry = today;
  for (let i = 0; i < 4; i++)
    s.events.push({
      type: "Approve count",
      material: m.id,
      location: "Main stockroom",
      time: dateAfter(-7 * i - 1),
    });
  s.events.push({
    id: "u",
    type: "Usage",
    material: m.id,
    qty: 28,
    time: dateAfter(-2),
  });
  const r = review(s, m, today);
  assert.equal(r.complete, true);
  assert.equal(r.rate, 1);
  assert.equal(r.usable, 1);
  assert.equal(r.risk, 11);
});
test("approved-material quotes, comparable savings and returns trace back to evidence", () => {
  let s = fixture();
  const material = "m0";
  s = act(s, "Supplier quote", {
    material,
    supplier: "kent",
    reference: "Q1",
    pack: 5,
    price: 20,
    vat: 20,
    shipping: 2,
    minimum: 0,
    discount: 0,
    validUntil: dateAfter(10),
  });
  const offer = s.offers[0].id;
  assert.equal(
    quotes(s, s.materials[0], review(s, s.materials[0], today), today)[0].id,
    offer,
  );
  s = act(s, "Buying decision", {
    material,
    offer,
    action: "Draft order",
    reason: "Lower comparable cost",
  });
  const o = s.orders.at(-1);
  assert.equal(o.status, "Draft");
  assert.equal(savings(s)[0].estimated, 13);
  assert.equal(savings(s)[0].actual, null);
  assert.throws(
    () =>
      act(s, "Buying decision", {
        material,
        offer,
        action: "Draft order",
        reason: "Again",
      }),
    /existing/,
  );
  for (const status of ["Awaiting approval", "Approved", "Sent"])
    s = act(s, "Order status", { order: o.id, status });
  s = act(s, "Receive", {
    order: o.id,
    qty: 3,
    batch: "B",
    expiry: dateAfter(50),
    location: "Main stockroom",
    invoice: "INV1",
    invoiceNet: 63,
  });
  assert.equal(savings(s)[0].recorded, 12);
  assert.equal(savings(s)[0].actual, null);
  s.docs = [{ id: "invoice-pdf", reference: o.id, invoice_reference: "INV1" }];
  assert.equal(savings(s)[0].actual, 12);
  s = act(s, "Supplier credit", {
    receipt: s.events[0].id,
    qty: 5,
    credit: 20,
    reference: "C1",
  });
  assert.equal(savings(s)[0].actual, null);
  assert.deepEqual(savings(s)[0].missing, ["C1"]);
  s.docs.push({ id: "credit-note", reference: o.id, invoice_reference: "C1" });
  assert.equal(savings(s)[0].actual, 7);
  assert.equal(savings(s)[0].references, "INV1, C1");
});
test("procedure is atomic, replay-safe and room scoped", () => {
  const s = sample(),
    a = {
      id: "proc",
      type: "Procedure",
      source: "Main stockroom",
      reason: "Restoration",
      lines: [
        { lot: "l0", qty: 0.2 },
        { lot: "l3", qty: 0.1 },
      ],
    };
  const d = { id: "d", name: "Clinician", role: "Dentist" };
  const out = apply(s, a, d);
  assert.equal(out.lots[0].qty, 11.8);
  assert.deepEqual(apply(out, a, d), out);
  assert.throws(() =>
    apply(s, { ...a, lines: [...a.lines, { lot: "l1", qty: 1 }] }, d),
  );
  assert.equal(s.lots[0].qty, 12);
});
test("catalogue import previews quoted CSV and rejects duplicate materials atomically", () => {
  const rows = parseCatalogue(
    'name,category,unit,packSize,price,minimum,supplier\n"Resin, blue",Restorative,syringe,5,25,2,Example',
  );
  let s = act(sample(), "Catalogue import", { rows });
  assert.equal(s.materials.at(-1).packSize, 5);
  assert.throws(() => act(s, "Catalogue import", { rows }), /Duplicate/);
});

test("the manager can move the earliest usable batch, wait for a delivery and reuse an existing draft", () => {
  const s = sampleWorkspace();
  const rows = decisions(s);
  const moves = rows.filter((r) => r.form === "Transfer");
  assert.equal(moves.length, 1);
  assert.equal(moves[0].record, "l0");
  assert.equal(moves[0].destination, "Surgery 1");
  assert.equal(moves[0].qty, 1);
  const waiting = rows.find((r) => r.kind === "Delivery due");
  assert.equal(waiting.record, "sample-alginate");
  assert.equal(waiting.form, "Order detail");
  assert.equal(
    rows.find((r) => r.kind === "Essential shortage").record,
    "sample-gloves",
  );
});

test("deferred buying decisions return on their due date or when coverage deteriorates", () => {
  let s = fixture();
  const m = s.materials[0];
  s = act(s, "Buying decision", {
    action: "Defer",
    material: m.id,
    reason: "Check next delivery",
    reviewOn: dateAfter(2),
  });
  const calc = review(s, m, today);
  assert.equal(deferredUntil(s, m.id, calc, today), dateAfter(2));
  assert.equal(deferredUntil(s, m.id, calc, dateAfter(2)), null);
  assert.equal(
    deferredUntil(s, m.id, { ...calc, usable: calc.usable - 1 }, today),
    null,
  );
});
