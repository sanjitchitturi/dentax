import { randomUUID } from "node:crypto";

export const ledgerSchema = `
CREATE TABLE IF NOT EXISTS dentax_ledger_starts(
  practice text PRIMARY KEY REFERENCES dentax_v2_practices(id)
);
CREATE TABLE IF NOT EXISTS dentax_stock_ledger(
  practice text NOT NULL REFERENCES dentax_v2_practices(id),
  source text NOT NULL CHECK(source IN ('opening','legacy','movement')),
  entry text NOT NULL, lot text NOT NULL, material text NOT NULL,
  location text NOT NULL, batch text NOT NULL, kind text NOT NULL,
  delta numeric(24,3) NOT NULL, actor text, posted_at timestamptz NOT NULL,
  PRIMARY KEY(practice,source,entry,lot)
);
CREATE INDEX IF NOT EXISTS dentax_ledger_lot ON dentax_stock_ledger(practice,lot);
CREATE OR REPLACE FUNCTION dentax_preserve_stock_movement() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Posted stock movements are immutable'; END; $$;
DROP TRIGGER IF EXISTS dentax_preserve_stock_history ON dentax_stock_ledger;
CREATE TRIGGER dentax_preserve_stock_history BEFORE UPDATE OR DELETE ON dentax_stock_ledger
FOR EACH ROW EXECUTE FUNCTION dentax_preserve_stock_movement();`;

const milli = (value) => Math.round(value * 1000);

async function append(db, practice, source, entries) {
  if (!entries.length) return;
  await db.query(
    `INSERT INTO dentax_stock_ledger(practice,source,entry,lot,material,location,batch,kind,delta,actor,posted_at)
     SELECT $1,$2,x.entry,x.lot,x.material,x.location,x.batch,x.kind,x.delta,x.actor,x.time
     FROM jsonb_to_recordset($3::jsonb) AS x(entry text,lot text,material text,location text,batch text,kind text,delta numeric,actor text,time timestamptz)`,
    [practice, source, JSON.stringify(entries)],
  );
}

export async function ledgerBalances(db, practice) {
  const { rows } = await db.query(
    "SELECT lot,material,location,batch,sum(delta) AS qty FROM dentax_stock_ledger WHERE practice=$1 GROUP BY lot,material,location,batch",
    [practice],
  );
  return new Map(
    rows.map((row) => [row.lot, { ...row, qty: Number(row.qty) }]),
  );
}

// Existing deployment snapshots supply an explicitly labelled opening balance. Subsequent writes
// from that version are retained as reconciliation movements during rollback or migration.
export async function importSnapshotBalances(
  db,
  practice,
  lots,
  balances,
  first,
) {
  const current = new Map(lots.map((lot) => [lot.id, lot]));
  const entry = randomUUID();
  const time = new Date().toISOString();
  const entries = [];
  for (const lot of new Set([...current.keys(), ...balances.keys()])) {
    const target = current.get(lot);
    const previous = balances.get(lot);
    const metadata = target || previous;
    if (
      target &&
      previous &&
      (target.material !== previous.material ||
        target.batch !== previous.batch ||
        target.location !== previous.location)
    )
      throw Error(
        "The legacy snapshot reuses a batch identifier for different stock.",
      );
    const delta = (milli(target?.qty || 0) - milli(previous?.qty || 0)) / 1000;
    if (delta)
      entries.push({
        entry,
        lot,
        material: metadata.material,
        batch: metadata.batch,
        location: metadata.location,
        delta,
        kind: first ? "Migrated opening balance" : "Legacy reconciliation",
        time,
      });
  }
  await append(db, practice, first ? "opening" : "legacy", entries);
}

export async function postLedger(db, practice, previous, next) {
  const lots = new Map(next.lots.map((l) => [l.id, l]));
  const projected = new Map(previous.lots.map((l) => [l.id, milli(l.qty)]));
  const entries = [];
  const newEvents = next.events
    .slice(0, next.events.length - previous.events.length)
    .reverse();
  function record(event, id, delta) {
    const lot = lots.get(id);
    if (!lot) throw Error("A stock movement has no matching batch.");
    const result = (projected.get(id) || 0) + milli(delta);
    if (result < 0) throw Error("Stock movement would overdraw its batch.");
    projected.set(id, result);
    entries.push({
      entry: event.id,
      kind: event.type,
      actor: event.actorId,
      time: event.time,
      lot: id,
      material: lot.material,
      batch: lot.batch,
      location: lot.location,
      delta,
    });
  }
  for (const event of newEvents) {
    switch (event.type) {
      case "Opening balance":
      case "Receive":
      case "Correction":
      case "Approve count":
        record(event, event.lot, event.qty);
        break;
      case "Usage":
      case "Wastage":
      case "Supplier credit":
        record(event, event.lot, -event.qty);
        break;
      case "Transfer":
        record(event, event.lot, -event.qty);
        record(event, event.after, event.qty);
        break;
    }
  }
  if (next.lots.some((l) => milli(l.qty) !== (projected.get(l.id) || 0)))
    throw Error(
      "The movement quantities do not reconcile to the batch balances.",
    );
  await append(db, practice, "movement", entries);
  return [...new Set(entries.map((e) => e.lot))].map((id) => ({
    lot: id,
    balance: lots.get(id).qty,
  }));
}
