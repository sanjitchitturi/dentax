import pg from "pg";
import { storageSettings } from "../packages/inventory/server/connection.js";

const configured = (keys) =>
  keys.every((key) => Boolean(process.env[key]?.trim()));
const settings = storageSettings();
const url = settings.POSTGRES_URL || settings.DATABASE_URL;
const readiness = {
  database: Boolean(url),
  transactionalEmail: configured([
    "RESEND_API_KEY",
    "ALERT_FROM",
    "EMAIL_PROOF_KEY",
    "DENTAX_ORIGIN",
  ]),
  authenticatorEncryption:
    Buffer.from(process.env.DENTAX_MFA_KEY || "", "base64").length === 32,
  alertScheduler: configured([
    "CRON_SECRET",
    "RESEND_API_KEY",
    "ALERT_FROM",
    "DENTAX_ORIGIN",
  ]),
  publicBilling: configured([
    "STRIPE_SECRET_KEY",
    "STRIPE_PRICE_ID",
    "STRIPE_WEBHOOK_SECRET",
  ]),
  operatorAndSupport: configured([
    "VITE_DENTAX_OPERATOR",
    "VITE_DENTAX_SUPPORT",
  ]),
  publicSignupEnabled: process.env.DENTAX_PUBLIC_ENROLMENT !== "false",
};
if (url) {
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 6000,
  });
  try {
    const host = new URL(url).hostname;
    readiness.endpointRegion =
      host.match(
        /(?:^|\.)([a-z]{2}-(?:south|north|east|west|central)(?:east|west)?-\d)\./,
      )?.[1] || "unspecified";
    await client.connect();
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout='4s'");
    const exists = async (name) =>
      (
        await client.query("SELECT to_regclass($1) IS NOT NULL AS present", [
          name,
        ])
      ).rows[0].present;
    readiness.legacyPractices = (await exists("public.practices"))
      ? Number(
          (
            await client.query(
              "SELECT count(*) AS n FROM public.practices WHERE code<>$1",
              ["DENTAXCLIN"],
            )
          ).rows[0].n,
        )
      : 0;
    readiness.namedPractices = (await exists("public.dentax_v2_practices"))
      ? Number(
          (
            await client.query(
              "SELECT count(*) AS n FROM public.dentax_v2_practices",
            )
          ).rows[0].n,
        )
      : 0;
    readiness.movementLedgerInstalled = await exists(
      "public.dentax_stock_ledger",
    );
    await client.query("ROLLBACK");
  } catch {
    readiness.databaseInspection = "unavailable";
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}
console.log(JSON.stringify(readiness, null, 2));
