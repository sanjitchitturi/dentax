import test from "node:test";
import assert from "node:assert/strict";
import { sample, sampleWorkspace, dateAfter, apply } from "../src/model.js";
import { report } from "../src/reports.js";
import { alerts } from "../src/alerts.js";
import { periodMetrics } from "../src/operations.js";
import alertHandler from "../api/alerts.js";
test("alerts identify low stock, near expiry, location, and expired stock", () => {
  const s = sample();
  let a = alerts(s);
  assert.equal(a.filter((x) => x.kind === "Low stock").length, 2);
  assert.equal(a.filter((x) => x.kind === "Near expiry").length, 3);
  assert.ok(a.some((x) => x.text.includes("AH-2410 · Main stockroom")));
  s.lots[0].expiry = dateAfter(-1);
  assert.ok(alerts(s).some((x) => x.kind === "Expired"));
  assert.ok(alerts(s).some((x) => x.kind === "Out of stock"));
});
test("multi-material order retains a single number, per-line VAT and distinct prices", () => {
  const s = apply(
    sample(),
    {
      type: "Order",
      id: "x",
      supplier: "kent",
      expected: dateAfter(3),
      lines: [
        { material: "m0", qty: 2, price: 10, vat: 20 },
        { material: "m1", qty: 3, price: 8, vat: 0 },
      ],
      shipping: 2,
    },
    { id: "o", name: "Owner", role: "Owner" },
  );
  const rows = report(s, "Purchases", dateAfter(0), dateAfter(0), "").rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0][1], rows[1][1]);
  assert.equal(rows[0].at(-1), 26);
  assert.equal(rows[1].at(-1), 24);
});

test("financial and consumption reports break down supplier spend, product usage, surgery consumption, wastage and treatment categories", () => {
  let s = sampleWorkspace();
  const owner = { id: "o", name: "Owner", role: "Owner" };
  const dentist = { id: "d", name: "Dentist", role: "Dentist" };
  const today = dateAfter(0);
  s = apply(
    s,
    {
      id: "move-s1",
      type: "Transfer",
      lot: "l0",
      qty: 1,
      destination: "Surgery 1",
      reason: "Top up surgery",
    },
    owner,
  );
  s = apply(
    s,
    {
      id: "proc-1",
      type: "Procedure",
      source: "Surgery 1",
      reason: "Root canal",
      lines: [{ lot: "sample-transfer-lot", qty: 0.2 }],
    },
    dentist,
  );
  s = apply(
    s,
    {
      id: "waste-spill",
      type: "Wastage",
      lot: "l1",
      qty: 2,
      reason: "Accidental spillage",
    },
    owner,
  );
  const supplierSpend = report(
    s,
    "Spending by supplier",
    today,
    today,
    "",
  ).rows;
  assert.equal(supplierSpend.length, 2);
  const henry = supplierSpend.find((r) => r[0] === "Henry Schein Dental");
  assert.equal(henry[2], 207);
  assert.equal(henry[5], 207);

  const productUsage = report(s, "Product usage", today, today, "").rows;
  assert.equal(productUsage.length, s.materials.length);
  assert.equal(productUsage[0][1], "Composite resin A2");
  assert.equal(productUsage[0][4], 4);
  assert.equal(productUsage[0][6], 0.2);

  const surgeryUsage = report(s, "Surgery usage", today, today, "").rows;
  const s1 = surgeryUsage.find((r) => r[0] === "Surgery 1");
  assert.equal(s1[1], 2);
  assert.equal(s1[3], 2);

  const wastageSummary = report(s, "Wastage summary", today, today, "").rows;
  assert.ok(wastageSummary.some((r) => r[0] === "Unused portion"));
  assert.ok(wastageSummary.some((r) => r[0] === "Accidental spillage"));

  const categoryCost = report(
    s,
    "Cost per treatment category",
    today,
    today,
    "",
  ).rows;
  assert.ok(categoryCost.some((r) => r[0] === "Restoration" && r[1] === 1));
  assert.ok(categoryCost.some((r) => r[0] === "Root canal" && r[1] === 1));

  const metrics = periodMetrics(s, today.slice(0, 7));
  assert.equal(metrics.invoiced, 207);
  assert.equal(metrics.awaitingInvoice, 0);
  assert.equal(metrics.credits, 0);

  for (const [groupBy, prefix] of [
    ["Daily", today],
    ["Weekly", ""],
    ["Monthly", today.slice(0, 7)],
  ]) {
    const summary = report(s, "Usage summary", today, today, "", groupBy);
    assert.ok(summary.rows.length >= 1);
    if (prefix) assert.equal(summary.rows[0][0], prefix);
  }
});

test("alerts cron endpoint rejects unauthorized calls and skips cleanly when email sender is unconfigured", async () => {
  const prevCron = process.env.CRON_SECRET;
  const prevOrigin = process.env.DENTAX_ORIGIN;
  const prevResend = process.env.RESEND_API_KEY;
  const prevFrom = process.env.ALERT_FROM;
  const mockRes = () => {
    const r = { statusCode: 200, body: null, ended: false };
    r.status = (c) => {
      r.statusCode = c;
      return r;
    };
    r.json = (d) => {
      r.body = d;
      return r;
    };
    r.end = () => {
      r.ended = true;
      return r;
    };
    return r;
  };
  try {
    process.env.CRON_SECRET = "test-cron-secret";
    process.env.DENTAX_ORIGIN = "https://dentax.example";
    delete process.env.RESEND_API_KEY;
    delete process.env.ALERT_FROM;

    const unauth = mockRes();
    await alertHandler({ headers: {} }, unauth);
    assert.equal(unauth.statusCode, 401);

    const skipped = mockRes();
    await alertHandler(
      { headers: { authorization: "Bearer test-cron-secret" } },
      skipped,
    );
    assert.equal(skipped.statusCode, 200);
    assert.deepEqual(skipped.body, { sent: 0, failed: 0, skipped: true });
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
    if (prevOrigin === undefined) delete process.env.DENTAX_ORIGIN;
    else process.env.DENTAX_ORIGIN = prevOrigin;
    if (prevResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResend;
    if (prevFrom === undefined) delete process.env.ALERT_FROM;
    else process.env.ALERT_FROM = prevFrom;
  }
});
