import { inventoryConnection } from "@dentax/inventory/server/connection.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./db.ts";
import {
  normalizeExec,
  postgresConnectionString,
  postgresErrorMessage,
  toPostgresQuery,
} from "./postgres-sql.ts";

describe("postgres sql", () => {
  it("numbers placeholders outside quoted text", () => {
    const query = toPostgresQuery("SELECT '?' WHERE id = ? AND name = ?", [
      "room",
      "North",
    ]);
    expect(query.text).toBe("SELECT '?' WHERE id = $1 AND name = $2");
    expect(query.values).toEqual(["room", "North"]);
  });

  it("maps sqlite transaction statements", () => {
    expect(normalizeExec("BEGIN IMMEDIATE")).toBe("BEGIN");
    expect(normalizeExec("COMMIT")).toBe("COMMIT");
    expect(normalizeExec("ROLLBACK")).toBe("ROLLBACK");
  });

  it("maps postgres constraint errors onto the sqlite messages", () => {
    expect(
      postgresErrorMessage({
        code: "23505",
        constraint: "practices_code_key",
        message: "duplicate",
      }),
    ).toBe("UNIQUE constraint failed: practices.code");
    expect(
      postgresErrorMessage({
        code: "23505",
        constraint: "practice_groups_code_key",
        message: "duplicate",
      }),
    ).toBe("UNIQUE constraint failed: practice_groups.code");
    expect(postgresErrorMessage({ code: "23503", message: "fk" })).toBe(
      "FOREIGN KEY constraint failed",
    );
    expect(postgresErrorMessage({ code: "23514", message: "check" })).toBe(
      "CHECK constraint failed",
    );
  });

  it("prefers the pooled Neon URL on Vercel and keeps sslmode", () => {
    const pooled = postgresConnectionString({
      VERCEL: "1",
      POSTGRES_URL:
        "postgres://app:secret@ep-db-pooler.eu-central-1.aws.neon.tech/dentax",
      POSTGRES_URL_NON_POOLING:
        "postgres://app:secret@ep-db.eu-central-1.aws.neon.tech/dentax",
    });
    expect(new URL(pooled ?? "").hostname).toBe(
      "ep-db-pooler.eu-central-1.aws.neon.tech",
    );
    expect(pooled).toContain("sslmode=require");
    const local = postgresConnectionString({
      POSTGRES_URL:
        "postgres://app:secret@ep-db-pooler.eu-central-1.aws.neon.tech/dentax",
      POSTGRES_URL_NON_POOLING:
        "postgres://app:secret@ep-db.eu-central-1.aws.neon.tech/dentax",
    });
    expect(new URL(local ?? "").hostname).toBe(
      "ep-db.eu-central-1.aws.neon.tech",
    );
  });

  it("isolates both workspace databases in every hosted preview", () => {
    const primary = "postgres://primary.example/dentax";
    const london = "postgres://london-preview.example/dentax";
    const env = {
      VERCEL: "1",
      VERCEL_ENV: "preview",
      POSTGRES_URL: primary,
      DATABASE_URL_UNPOOLED: primary,
    };
    expect(postgresConnectionString(env)).toBeNull();
    expect(() => inventoryConnection(env)).toThrow(/unavailable/);
    for (const credentials of [
      { DENTAX_PREVIEW_DATABASE_URL: london },
      { DENTAX_UK_POSTGRES_URL: london },
    ]) {
      expect(
        new URL(postgresConnectionString({ ...env, ...credentials })!).hostname,
      ).toBe("london-preview.example");
      expect(inventoryConnection({ ...env, ...credentials })).toBe(london);
    }
    expect(
      inventoryConnection({
        ...env,
        VERCEL_ENV: "production",
        DENTAX_UK_POSTGRES_URL: london,
      }),
    ).toBe(primary);
  });

  it("does not open sqlite on Vercel when Postgres is not configured", () => {
    const previous = {
      VERCEL: process.env.VERCEL,
      POSTGRES_URL: process.env.POSTGRES_URL,
      POSTGRES_URL_NON_POOLING: process.env.POSTGRES_URL_NON_POOLING,
      DATABASE_URL: process.env.DATABASE_URL,
      DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
    };
    process.env.VERCEL = "1";
    delete process.env.POSTGRES_URL;
    delete process.env.POSTGRES_URL_NON_POOLING;
    delete process.env.DATABASE_URL;
    delete process.env.DATABASE_URL_UNPOOLED;
    const path = join(
      mkdtempSync(join(tmpdir(), "dentax-no-disk-")),
      "dentax.sqlite",
    );
    try {
      expect(() => openDatabase(path)).toThrow(/Postgres connection string/);
    } finally {
      restore("VERCEL", previous.VERCEL);
      restore("POSTGRES_URL", previous.POSTGRES_URL);
      restore("POSTGRES_URL_NON_POOLING", previous.POSTGRES_URL_NON_POOLING);
      restore("DATABASE_URL", previous.DATABASE_URL);
      restore("DATABASE_URL_UNPOOLED", previous.DATABASE_URL_UNPOOLED);
    }
  });
});

function restore(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
