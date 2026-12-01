import {
  ledgerSchema,
  ledgerBalances,
  importSnapshotBalances,
  postLedger,
} from "./ledger.js";
// Compare snapshot signatures to detect writes made by the previous deployment.
const collections = [
  "materials",
  "suppliers",
  "locations",
  "orders",
  "lots",
  "events",
  "counts",
  "discrepancies",
  "offers",
];
const table = (k) => "dentax_records_" + k;
export const recordSchema =
  ledgerSchema +
  collections
    .map(
      (k) =>
        "CREATE TABLE IF NOT EXISTS " +
        table(k) +
        "(practice text REFERENCES dentax_v2_practices(id),id text,position bigint NOT NULL,data jsonb NOT NULL,PRIMARY KEY(practice,id));",
    )
    .join("\n") +
  `
CREATE TABLE IF NOT EXISTS dentax_record_versions(practice text PRIMARY KEY REFERENCES dentax_v2_practices(id),version text NOT NULL);
CREATE INDEX IF NOT EXISTS dentax_movement_material ON dentax_records_events(practice,(data->>'material'),(data->>'time'));
CREATE INDEX IF NOT EXISTS dentax_batch_location ON dentax_records_lots(practice,(data->>'location'),(data->>'material'));`;
const idOf = (row) => (typeof row === "string" ? row : row.id);
export async function project(db, practice, previous, next) {
  const balances = previous
    ? await postLedger(db, practice, previous, next)
    : [];
  for (const k of collections) {
    const old = previous?.[k] || [],
      rows = next[k] || [],
      index = new Map(old.map((r, i) => [idOf(r), [r, i]]));
    const changed = rows.flatMap((r, i) => {
      const last = index.get(idOf(r));
      const position = k === "events" ? -rows.length + i : i;
      const oldPosition = last
        ? k === "events"
          ? -old.length + last[1]
          : last[1]
        : null;
      return last &&
        oldPosition === position &&
        JSON.stringify(last[0]) === JSON.stringify(r)
        ? []
        : [{ id: idOf(r), position, data: r }];
    });
    if (changed.length)
      await db.query(
        "INSERT INTO " +
          table(k) +
          " SELECT $1,x.id,x.position,x.data FROM jsonb_to_recordset($2::jsonb) x(id text,position bigint,data jsonb) ON CONFLICT(practice,id) DO UPDATE SET position=EXCLUDED.position,data=EXCLUDED.data",
        [practice, JSON.stringify(changed)],
      );
  }
  return balances;
}
export async function readRecords(db, practice) {
  const {
    rows: [record],
  } = await db.query(
    "SELECT p.state,md5(p.state::text) AS signature,v.version FROM dentax_v2_practices p LEFT JOIN dentax_record_versions v ON p.id=v.practice WHERE p.id=$1 FOR UPDATE OF p",
    [practice],
  );
  const started = await db.query(
    "INSERT INTO dentax_ledger_starts(practice) VALUES($1) ON CONFLICT DO NOTHING RETURNING practice",
    [practice],
  );
  const first = started.rows.length > 0;
  const balances = await ledgerBalances(db, practice);
  if (first || record.version !== record.signature) {
    await importSnapshotBalances(
      db,
      practice,
      record.state.lots,
      balances,
      first,
    );
    for (const k of collections)
      await db.query("DELETE FROM " + table(k) + " WHERE practice=$1", [
        practice,
      ]);
    await project(db, practice, null, record.state);
    await mark(db, practice);
    return record.state;
  }
  const parts = await db.query(
    collections
      .map(
        (k) =>
          "SELECT '" +
          k +
          "' AS kind,coalesce(jsonb_agg(data ORDER BY position),'[]'::jsonb) AS entries FROM " +
          table(k) +
          " WHERE practice=$1",
      )
      .join(" UNION ALL "),
    [practice],
  );
  const state = {
    ...record.state,
    ...Object.fromEntries(parts.rows.map((x) => [x.kind, x.entries])),
  };
  const present = new Set(state.lots.map((l) => l.id));
  for (const balance of balances.values()) {
    if (balance.qty !== 0 && !present.has(balance.lot))
      throw Error("Stock ledger references a missing batch.");
  }
  for (const lot of state.lots) lot.qty = balances.get(lot.id)?.qty ?? 0;
  return state;
}
export async function mark(db, practice) {
  await db.query(
    "INSERT INTO dentax_record_versions SELECT id,md5(state::text) FROM dentax_v2_practices WHERE id=$1 ON CONFLICT(practice) DO UPDATE SET version=EXCLUDED.version",
    [practice],
  );
}
