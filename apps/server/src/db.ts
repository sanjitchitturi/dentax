import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  DatabaseSync,
  constants,
  type SQLInputValue,
  type SQLOutputValue,
  type StatementResultingChanges,
} from "node:sqlite";
import { randomUUID } from "node:crypto";
import { defaultDatabasePath } from "./paths.ts";
import { openPostgresDatabase } from "./postgres-sync.ts";
import { postgresConnectionString } from "./postgres-sql.ts";

export type { SQLInputValue };

const SCHEMA = `
CREATE TABLE practices (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  country TEXT NOT NULL,
  currency TEXT NOT NULL,
  minor_unit_exponent INTEGER NOT NULL,
  bill_tolerance_minor INTEGER NOT NULL,
  legal_name TEXT NOT NULL,
  trading_name TEXT NOT NULL,
  document_address TEXT NOT NULL,
  region_state TEXT NOT NULL,
  passphrase_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE tax_rates (
  practice_id TEXT NOT NULL,
  id TEXT NOT NULL,
  country TEXT NOT NULL,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  basis_points INTEGER NOT NULL CHECK (basis_points >= 0),
  component TEXT NOT NULL,
  PRIMARY KEY (practice_id, id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE roles (
  practice_id TEXT NOT NULL,
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  PRIMARY KEY (practice_id, id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  staff_id TEXT,
  owner_until TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (device_id) REFERENCES devices(id)
);

CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  label TEXT NOT NULL,
  role_id TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (practice_id, label),
  FOREIGN KEY (practice_id, role_id) REFERENCES roles(practice_id, id)
);

CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  default_tax_category TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE catalog_items (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pack_size INTEGER NOT NULL CHECK (pack_size > 0),
  clinical_unit TEXT NOT NULL,
  tax_category TEXT NOT NULL,
  gtin TEXT,
  reorder_level INTEGER NOT NULL CHECK (reorder_level >= 0),
  high_risk INTEGER NOT NULL CHECK (high_risk IN (0, 1)),
  starter INTEGER NOT NULL DEFAULT 0 CHECK (starter IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (practice_id, name),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE deliveries (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  supplier_id TEXT,
  room_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  printed_bill_minor INTEGER NOT NULL,
  computed_minor INTEGER NOT NULL,
  tolerance_minor INTEGER NOT NULL,
  absolute_gap_minor INTEGER NOT NULL,
  inside_tolerance INTEGER NOT NULL CHECK (inside_tolerance IN (0, 1)),
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE TABLE lots (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  catalog_item_id TEXT NOT NULL,
  material TEXT NOT NULL,
  lot_code TEXT NOT NULL,
  clinical_units INTEGER NOT NULL CHECK (clinical_units >= 0),
  expiry_date TEXT NOT NULL,
  received_at TEXT NOT NULL,
  cost_per_clinical_unit_minor INTEGER NOT NULL,
  quarantined INTEGER NOT NULL DEFAULT 0 CHECK (quarantined IN (0, 1)),
  delivery_id TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (room_id) REFERENCES rooms(id),
  FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id),
  FOREIGN KEY (delivery_id) REFERENCES deliveries(id)
);

CREATE TABLE delivery_lines (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  catalog_item_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  buy_packs INTEGER NOT NULL,
  clinical_units INTEGER NOT NULL,
  pack_cost_minor INTEGER NOT NULL,
  cost_per_clinical_unit_minor INTEGER NOT NULL,
  net_minor INTEGER NOT NULL,
  tax_minor INTEGER NOT NULL,
  total_minor INTEGER NOT NULL,
  components_json TEXT NOT NULL,
  UNIQUE (delivery_id, position),
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (delivery_id) REFERENCES deliveries(id),
  FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id),
  FOREIGN KEY (lot_id) REFERENCES lots(id)
);

CREATE TABLE dispenses (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  catalog_item_id TEXT NOT NULL,
  material TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  saved_at TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  dispenser_id TEXT NOT NULL,
  high_risk INTEGER NOT NULL CHECK (high_risk IN (0, 1)),
  witness_id TEXT,
  undone INTEGER NOT NULL DEFAULT 0 CHECK (undone IN (0, 1)),
  undone_at TEXT,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  UNIQUE (practice_id, idempotency_key),
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (room_id) REFERENCES rooms(id),
  FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id)
);

CREATE TABLE dispense_draws (
  practice_id TEXT NOT NULL,
  dispense_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  lot_id TEXT NOT NULL,
  clinical_units INTEGER NOT NULL,
  PRIMARY KEY (dispense_id, position),
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (dispense_id) REFERENCES dispenses(id),
  FOREIGN KEY (lot_id) REFERENCES lots(id)
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  at TEXT NOT NULL,
  staff_id TEXT,
  staff_label TEXT NOT NULL,
  role_label TEXT NOT NULL,
  room_id TEXT,
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX sessions_practice ON sessions(practice_id);
CREATE INDEX staff_practice ON staff(practice_id);
CREATE INDEX lots_practice_item ON lots(practice_id, catalog_item_id);
CREATE INDEX lots_practice_code ON lots(practice_id, lot_code);
CREATE INDEX audit_practice ON audit_events(practice_id, at);
CREATE UNIQUE INDEX catalog_gtin ON catalog_items(practice_id, gtin) WHERE gtin IS NOT NULL;

CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit rows are append-only');
END;

CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit rows are append-only');
END;
`;

export function openDatabase(
  path = process.env.DENTAX_DB ?? defaultDatabasePath,
): DatabaseSync {
  if (process.env.VERCEL === "1") {
    const url = postgresConnectionString();
    if (url === null) {
      throw new Error(
        "Production requires a Postgres connection string. Practice data is not written to the serverless disk.",
      );
    }
    return openPostgresDatabase(url) as unknown as DatabaseSync;
  }
  return openSqlite(path);
}

export function openSqlite(path: string): DatabaseSync {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.enableDefensive(true);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA journal_mode = WAL");
  migrate(db);
  installAuditAuthorizer(db);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already be closed.
    }
    throw error;
  }
}

export function sqlGet(
  db: DatabaseSync,
  sql: string,
  params: readonly SQLInputValue[] = [],
): Record<string, SQLOutputValue> | undefined {
  return db.prepare(sql).get(...params);
}

export function sqlAll(
  db: DatabaseSync,
  sql: string,
  params: readonly SQLInputValue[] = [],
): Record<string, SQLOutputValue>[] {
  return db.prepare(sql).all(...params);
}

export function sqlRun(
  db: DatabaseSync,
  sql: string,
  params: readonly SQLInputValue[] = [],
): number {
  return changeCount(db.prepare(sql).run(...params));
}

export function appendAudit(
  db: DatabaseSync,
  input: {
    practiceId: string;
    at: string;
    staffId: string | null;
    staffLabel: string;
    roleLabel: string;
    roomId: string | null;
    action: string;
    detail: Record<string, string | number | boolean | null>;
  },
): void {
  sqlRun(
    db,
    `INSERT INTO audit_events (
      id, practice_id, at, staff_id, staff_label, role_label, room_id, action, detail_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      input.practiceId,
      input.at,
      input.staffId,
      input.staffLabel,
      input.roleLabel,
      input.roomId,
      input.action,
      JSON.stringify(input.detail),
    ],
  );
}

const PURCHASING_SCHEMA = `
ALTER TABLE deliveries ADD COLUMN purchase_order_id TEXT;

CREATE TABLE purchase_orders (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE purchase_order_lines (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  purchase_order_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  catalog_item_id TEXT NOT NULL,
  ordered_packs INTEGER NOT NULL CHECK (ordered_packs > 0),
  received_packs INTEGER NOT NULL CHECK (received_packs >= 0),
  UNIQUE (purchase_order_id, position),
  CHECK (received_packs <= ordered_packs),
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id),
  FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id)
);

CREATE TABLE supplier_invoices (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  reference_text TEXT NOT NULL,
  printed_minor INTEGER NOT NULL CHECK (printed_minor >= 0),
  computed_minor INTEGER NOT NULL,
  tolerance_minor INTEGER NOT NULL CHECK (tolerance_minor >= 0),
  absolute_gap_minor INTEGER NOT NULL CHECK (absolute_gap_minor >= 0),
  inside_tolerance INTEGER NOT NULL CHECK (inside_tolerance IN (0, 1)),
  accepted INTEGER NOT NULL CHECK (accepted IN (0, 1)),
  accepted_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (practice_id, delivery_id),
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (delivery_id) REFERENCES deliveries(id)
);

CREATE INDEX purchase_orders_practice ON purchase_orders(practice_id);
CREATE INDEX purchase_order_lines_order ON purchase_order_lines(purchase_order_id);
CREATE INDEX supplier_invoices_practice ON supplier_invoices(practice_id);
`;

function migrate(db: DatabaseSync): void {
  let version = userVersion(db);
  if (version < 1) {
    db.exec(SCHEMA);
    db.exec("PRAGMA user_version = 1");
    version = 1;
  }
  if (version < 2) {
    db.exec(PURCHASING_SCHEMA);
    db.exec("PRAGMA user_version = 2");
    version = 2;
  }
  if (version < 3) {
    db.exec(GROUP_SCHEMA);
    db.exec("PRAGMA user_version = 3");
    version = 3;
  }
  if (version < 4) {
    db.exec(MATERIAL_SCHEMA);
    db.exec("PRAGMA user_version = 4");
  }
}

const GROUP_SCHEMA = `
ALTER TABLE deliveries ADD COLUMN kind TEXT NOT NULL DEFAULT 'receipt';

CREATE TABLE practice_groups (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE practice_group_members (
  group_id TEXT NOT NULL,
  practice_id TEXT NOT NULL UNIQUE,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, practice_id),
  FOREIGN KEY (group_id) REFERENCES practice_groups(id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX practice_group_members_group ON practice_group_members(group_id);
`;

const MATERIAL_SCHEMA = `
ALTER TABLE catalog_items ADD COLUMN material_class TEXT NOT NULL DEFAULT 'restorative';

UPDATE catalog_items SET material_class = 'bonding' WHERE name = 'Bonding agent';
UPDATE catalog_items SET material_class = 'endodontic' WHERE name = 'Endodontic files';
UPDATE catalog_items SET material_class = 'anaesthetics'
  WHERE name IN ('Articaine cartridges', 'Lidocaine cartridges', 'Mepivacaine cartridges');
UPDATE catalog_items SET material_class = 'disposables' WHERE name = 'Nitrile gloves';

CREATE TABLE write_offs (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  catalog_item_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  staff_label TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (lot_id) REFERENCES lots(id),
  FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id),
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE INDEX write_offs_practice ON write_offs(practice_id, created_at);
`;

function userVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get();
  return row === undefined ? 0 : numberFrom(row.user_version);
}

function installAuditAuthorizer(db: DatabaseSync): void {
  db.setAuthorizer((actionCode, arg1) => {
    const table = arg1 ?? "";
    const deniesAudit =
      table === "audit_events" &&
      (actionCode === constants.SQLITE_UPDATE ||
        actionCode === constants.SQLITE_DELETE ||
        actionCode === constants.SQLITE_DROP_TABLE);
    return deniesAudit ? constants.SQLITE_DENY : constants.SQLITE_OK;
  });
}

function changeCount(result: StatementResultingChanges): number {
  return typeof result.changes === "bigint"
    ? Number(result.changes)
    : result.changes;
}

function numberFrom(value: SQLOutputValue | undefined): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "bigint" && value <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(value);
  }
  return 0;
}
