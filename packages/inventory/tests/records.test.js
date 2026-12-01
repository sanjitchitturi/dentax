import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordSchema, readRecords, project, mark } from "../server/records.js";
import { billingSchema, billing, access } from "../server/billing.js";
import { sample, apply } from "../src/model.js";
test("existing snapshot migrates transactionally, writes replay and legacy rollback is detected", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE TABLE dentax_v2_practices(id text PRIMARY KEY,state jsonb);" +
        recordSchema +
        billingSchema,
    );
    let s = sample();
    await db.query("INSERT INTO dentax_v2_practices VALUES($1,$2)", [
      "p",
      JSON.stringify(s),
    ]);
    const a = await readRecords(db, "p");
    assert.deepEqual(a, s);
    const next = apply(
      a,
      { type: "Usage", id: "x", lot: "l0", qty: 0.2, reason: "Test" },
      { role: "Dentist", id: "d", name: "D" },
    );
    await project(db, "p", a, next);
    await db.query("UPDATE dentax_v2_practices SET state=$1 WHERE id=$2", [
      JSON.stringify(next),
      "p",
    ]);
    await mark(db, "p");
    let stored = await readRecords(db, "p");
    assert.equal(stored.events[0].id, "x");
    assert.equal(stored.lots[0].qty, 11.8);
    const ledger = await db.query(
      "SELECT delta FROM dentax_stock_ledger WHERE practice='p' AND entry='x'",
    );
    assert.equal(Number(ledger.rows[0].delta), -0.2);
    await assert.rejects(
      db.query(
        "UPDATE dentax_stock_ledger SET delta=0 WHERE practice='p' AND entry='x'",
      ),
      /immutable/,
    );
    await db.query(
      `UPDATE dentax_records_lots SET data=jsonb_set(data,'{qty}', '300'::jsonb) WHERE practice='p' AND id='l0'`,
    );
    assert.equal((await readRecords(db, "p")).lots[0].qty, 11.8);
    await db.query("UPDATE dentax_v2_practices SET state=$1 WHERE id=$2", [
      JSON.stringify(s),
      "p",
    ]);
    assert.deepEqual(await readRecords(db, "p"), s);
    const subscription = await billing(db, { practice: "p" }, "state");
    assert.equal(subscription.writable, true);
    assert.equal(
      access(
        { status: "past_due", delinquent_since: "2025-01-01" },
        Date.parse("2025-01-09"),
      ),
      false,
    );
  } finally {
    await db.close();
  }
});
