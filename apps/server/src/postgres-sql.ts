import { storageSettings } from "@dentax/inventory/server/connection.js";
import type { SQLInputValue } from "node:sqlite";

export interface PostgresQuery {
  readonly text: string;
  readonly values: SQLInputValue[];
}

export function postgresConnectionString(
  env: Record<string, string | undefined> = process.env,
): string | null {
  env = storageSettings(env);
  // On Vercel, prefer Neon's pooled URL. Direct connections are killed while lambdas stay warm.
  if (env.VERCEL === "1") {
    const pooled = firstUrl(env.POSTGRES_URL, env.DATABASE_URL);
    if (pooled !== null) return withSsl(pooled);
    const direct = firstUrl(
      env.POSTGRES_URL_NON_POOLING,
      env.DATABASE_URL_UNPOOLED,
      env.POSTGRES_URL_NO_SSL,
    );
    return direct === null ? null : withSsl(direct);
  }
  const direct = firstUrl(
    env.POSTGRES_URL_NON_POOLING,
    env.DATABASE_URL_UNPOOLED,
    env.POSTGRES_URL_NO_SSL,
  );
  if (direct !== null) return withSsl(direct);
  const pooled = firstUrl(env.POSTGRES_URL, env.DATABASE_URL);
  if (pooled === null) return null;
  return withSsl(directHost(pooled));
}

function withSsl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has("sslmode")) {
      parsed.searchParams.set("sslmode", "require");
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function toPostgresQuery(
  sql: string,
  params: readonly SQLInputValue[] = [],
): PostgresQuery {
  let text = "";
  let index = 0;
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (char === "'") {
      const end = endOfString(sql, cursor);
      text += sql.slice(cursor, end);
      cursor = end - 1;
      continue;
    }
    if (char === "?") {
      index += 1;
      text += `$${String(index)}`;
      continue;
    }
    text += char;
  }
  if (index !== params.length) {
    throw new Error("The SQL placeholder count does not match the parameters.");
  }
  return { text, values: [...params] };
}

export function normalizeExec(sql: string): string {
  const compact = sql.trim().replace(/\s+/g, " ");
  if (/^begin immediate$/i.test(compact) || /^begin$/i.test(compact))
    return "BEGIN";
  if (/^commit$/i.test(compact)) return "COMMIT";
  if (/^rollback$/i.test(compact)) return "ROLLBACK";
  return sql;
}

export function postgresErrorMessage(error: {
  code?: string;
  constraint?: string;
  message?: string;
}): string {
  const code = error.code ?? "";
  const constraint = error.constraint ?? "";
  if (code === "23505") {
    return `UNIQUE constraint failed: ${constraintName(constraint)}`;
  }
  if (code === "23503") return "FOREIGN KEY constraint failed";
  if (code === "23514") return "CHECK constraint failed";
  const message = error.message ?? "The database request failed.";
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, "postgres://redacted");
}

function constraintName(constraint: string): string {
  if (constraint === "practices_code_key") return "practices.code";
  if (constraint === "practice_groups_code_key") return "practice_groups.code";
  return constraint === "" ? "value" : constraint;
}

function firstUrl(...values: Array<string | undefined>): string | null {
  for (const value of values) {
    if (value !== undefined && value.trim() !== "") return value;
  }
  return null;
}

function directHost(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hostname = parsed.hostname.replace("-pooler", "");
    return parsed.toString();
  } catch {
    return url;
  }
}

function endOfString(sql: string, start: number): number {
  for (let cursor = start + 1; cursor < sql.length; cursor += 1) {
    if (sql[cursor] !== "'") continue;
    if (sql[cursor + 1] === "'") {
      cursor += 1;
      continue;
    }
    return cursor + 1;
  }
  return sql.length;
}

export const POSTGRES_SCHEMA = `
CREATE TABLE IF NOT EXISTS practices (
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

CREATE TABLE IF NOT EXISTS tax_rates (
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

CREATE TABLE IF NOT EXISTS roles (
  practice_id TEXT NOT NULL,
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  PRIMARY KEY (practice_id, id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS sessions (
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

CREATE TABLE IF NOT EXISTS staff (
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

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  default_tax_category TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pack_size INTEGER NOT NULL CHECK (pack_size > 0),
  clinical_unit TEXT NOT NULL,
  tax_category TEXT NOT NULL,
  material_class TEXT NOT NULL DEFAULT 'restorative',
  gtin TEXT,
  reorder_level INTEGER NOT NULL CHECK (reorder_level >= 0),
  high_risk INTEGER NOT NULL CHECK (high_risk IN (0, 1)),
  starter INTEGER NOT NULL DEFAULT 0 CHECK (starter IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (practice_id, name),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS deliveries (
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
  purchase_order_id TEXT,
  kind TEXT NOT NULL DEFAULT 'receipt',
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE TABLE IF NOT EXISTS lots (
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

CREATE TABLE IF NOT EXISTS delivery_lines (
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

CREATE TABLE IF NOT EXISTS dispenses (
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

CREATE TABLE IF NOT EXISTS dispense_draws (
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

CREATE TABLE IF NOT EXISTS audit_events (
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

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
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

CREATE TABLE IF NOT EXISTS supplier_invoices (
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

CREATE TABLE IF NOT EXISTS practice_groups (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_group_members (
  group_id TEXT NOT NULL,
  practice_id TEXT NOT NULL UNIQUE,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, practice_id),
  FOREIGN KEY (group_id) REFERENCES practice_groups(id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX IF NOT EXISTS sessions_practice ON sessions(practice_id);
CREATE INDEX IF NOT EXISTS staff_practice ON staff(practice_id);
CREATE INDEX IF NOT EXISTS lots_practice_item ON lots(practice_id, catalog_item_id);
CREATE INDEX IF NOT EXISTS lots_practice_code ON lots(practice_id, lot_code);
CREATE INDEX IF NOT EXISTS audit_practice ON audit_events(practice_id, at);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_gtin ON catalog_items(practice_id, gtin) WHERE gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS purchase_orders_practice ON purchase_orders(practice_id);
CREATE INDEX IF NOT EXISTS purchase_order_lines_order ON purchase_order_lines(purchase_order_id);
CREATE INDEX IF NOT EXISTS supplier_invoices_practice ON supplier_invoices(practice_id);
CREATE INDEX IF NOT EXISTS practice_group_members_group ON practice_group_members(group_id);

ALTER TABLE catalog_items ADD COLUMN IF NOT EXISTS material_class TEXT NOT NULL DEFAULT 'restorative';

CREATE TABLE IF NOT EXISTS write_offs (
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

CREATE INDEX IF NOT EXISTS write_offs_practice ON write_offs(practice_id, created_at);

CREATE OR REPLACE FUNCTION dentax_reject_audit_change() RETURNS trigger
LANGUAGE plpgsql AS $dentax$
BEGIN
  RAISE EXCEPTION 'audit rows are append-only';
END;
$dentax$;

DROP TRIGGER IF EXISTS audit_events_no_update ON audit_events;
CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
FOR EACH ROW EXECUTE FUNCTION dentax_reject_audit_change();

DROP TRIGGER IF EXISTS audit_events_no_delete ON audit_events;
CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION dentax_reject_audit_change();
`;
