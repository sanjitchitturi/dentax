import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { POSTGRES_SCHEMA } from "../apps/server/src/postgres-sql.ts";

const tables = [
  "practices",
  "practice_groups",
  "practice_group_members",
  "tax_rates",
  "roles",
  "staff",
  "devices",
  "rooms",
  "suppliers",
  "catalog_items",
  "purchase_orders",
  "purchase_order_lines",
  "deliveries",
  "lots",
  "delivery_lines",
  "supplier_invoices",
  "dispenses",
  "dispense_draws",
  "write_offs",
  "audit_events",
];

function digest(rows, columns) {
  const hash = createHash("sha256");
  const ordered = rows
    .map((row) => JSON.stringify(columns.map((key) => row[key])))
    .sort();
  for (const row of ordered) hash.update(row).update("\n");
  return hash.digest("hex");
}

// This runs against an isolated PostgreSQL fixture and always rolls back its shadow schema.
export async function rehearseLegacy(db, source) {
  const schema = "rehearsal_" + randomUUID().replaceAll("-", "");
  const counts = {};
  source.exec("BEGIN");
  try {
    const actual = source
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map((row) => row.name);
    for (const required of [
      "practices",
      "staff",
      "rooms",
      "catalog_items",
      "lots",
      "deliveries",
      "audit_events",
    ])
      if (!actual.includes(required))
        throw Error("Incomplete legacy snapshot: missing " + required);
    const unknown = actual.filter(
      (name) => !tables.includes(name) && name !== "sessions",
    );
    if (unknown.length)
      throw Error("Unmapped legacy tables: " + unknown.join(", "));
    await db.query("BEGIN");
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET LOCAL search_path TO "${schema}"`);
    await db.query(POSTGRES_SCHEMA);
    for (const table of tables) {
      if (!actual.includes(table)) continue;
      const columns = source
        .prepare(`PRAGMA table_info("${table}")`)
        .all()
        .map((row) => row.name);
      if (!columns.every((key) => /^[a-z_][a-z_0-9]*$/.test(key)))
        throw Error("Unexpected legacy column name");
      const fields = columns.map((key) => `"${key}"`).join(",");
      const params = columns.map((_, index) => "$" + (index + 1)).join(",");
      const rows = source.prepare(`SELECT ${fields} FROM "${table}"`).all();
      for (const row of rows) {
        await db.query(
          `INSERT INTO "${table}" (${fields}) VALUES (${params})`,
          columns.map((key) => row[key]),
        );
      }
      const result = await db.query(`SELECT ${fields} FROM "${table}"`);
      if (
        result.rowCount !== rows.length ||
        digest(result.rows, columns) !== digest(rows, columns)
      )
        throw Error("Legacy reconciliation failed for " + table);
      counts[table] = rows.length;
    }
    const sessions = await db.query("SELECT count(*) AS count FROM sessions");
    if (sessions.rows[0].count !== "0")
      throw Error("Restored staff sessions must be empty");
  } finally {
    try {
      await db.query("ROLLBACK");
    } finally {
      source.exec("ROLLBACK");
    }
  }
  const removed = await db.query("SELECT to_regnamespace($1) AS schema", [
    schema,
  ]);
  if (removed.rows[0].schema !== null) throw Error("Rehearsal rollback failed");
  return counts;
}

export function openLegacyCopy(path) {
  return new DatabaseSync(path, { readOnly: true });
}
