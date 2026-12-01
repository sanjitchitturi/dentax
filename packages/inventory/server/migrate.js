import { inventoryConnection } from "./connection.js";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { recordSchema } from "./records.js";
import { billingSchema } from "./billing.js";
import { emailSchema } from "./verify-email.js";
import { inviteSchema } from "./invitations.js";
import { sealSecret } from "./identity.js";

const schema = `CREATE TABLE IF NOT EXISTS dentax_v2_practices(id text PRIMARY KEY,state jsonb NOT NULL);
 CREATE TABLE IF NOT EXISTS dentax_v2_staff(id text PRIMARY KEY,email text UNIQUE NOT NULL,name text NOT NULL,role text NOT NULL,practice text REFERENCES dentax_v2_practices(id),salt text NOT NULL,password text NOT NULL);
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS alert_kinds text[] DEFAULT ARRAY[]::text[];
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS receive boolean DEFAULT false;
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS transfer boolean DEFAULT false;
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS otp text;
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS recovery text;
 ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS suspended boolean DEFAULT false;
 CREATE TABLE IF NOT EXISTS dentax_v2_docs(id text PRIMARY KEY,practice text NOT NULL,reference text NOT NULL,name text NOT NULL,data bytea NOT NULL);
 CREATE TABLE IF NOT EXISTS dentax_v2_sessions(token text PRIMARY KEY,staff text REFERENCES dentax_v2_staff(id),expires timestamptz NOT NULL);
 CREATE TABLE IF NOT EXISTS dentax_v2_attempts(key text PRIMARY KEY,n integer NOT NULL,started timestamptz NOT NULL); ${billingSchema} ${emailSchema} ${recordSchema} ${inviteSchema}
ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS otp_pending text;
ALTER TABLE dentax_v2_staff ADD COLUMN IF NOT EXISTS allowed_locations text[] NOT NULL DEFAULT ARRAY[]::text[];
CREATE TABLE IF NOT EXISTS dentax_operations(practice text NOT NULL REFERENCES dentax_v2_practices(id), id text NOT NULL, actor text NOT NULL, signature text NOT NULL, result jsonb NOT NULL, PRIMARY KEY(practice,id));
CREATE TABLE IF NOT EXISTS dentax_alert_deliveries(
 staff text NOT NULL REFERENCES dentax_v2_staff(id), day date NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(staff,day));
ALTER TABLE dentax_v2_docs ADD COLUMN IF NOT EXISTS invoice_reference text;
CREATE TABLE IF NOT EXISTS dentax_offline_devices(
 token text PRIMARY KEY, practice text NOT NULL REFERENCES dentax_v2_practices(id),
 approved_by text NOT NULL REFERENCES dentax_v2_staff(id), expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS dentax_document_access(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, practice text NOT NULL, staff text NOT NULL,
 document text NOT NULL, action text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS dentax_migrations(version integer PRIMARY KEY, installed_at timestamptz NOT NULL DEFAULT now());`;

export async function migrate(db) {
  await db.query("BEGIN");
  try {
    await db.query("SELECT pg_advisory_xact_lock(430873901)");
    await db.query(schema);
    const { rows } = await db.query(
      "SELECT id,otp FROM dentax_v2_staff WHERE otp IS NOT NULL AND otp NOT LIKE 'v1.%' FOR UPDATE",
    );
    for (const staff of rows)
      await db.query("UPDATE dentax_v2_staff SET otp=$1 WHERE id=$2", [
        sealSecret(staff.otp),
        staff.id,
      ]);
    await db.query(
      "INSERT INTO dentax_migrations(version) VALUES(1) ON CONFLICT DO NOTHING",
    );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const url = inventoryConnection();
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await migrate(db);
    console.log("Inventory schema ready.");
  } finally {
    await db.end();
  }
}
