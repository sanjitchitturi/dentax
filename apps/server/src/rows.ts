import { randomBytes } from "node:crypto";
import type { SQLOutputValue } from "node:sqlite";
import { HttpError } from "./http-error.ts";

export type SqlRow = Record<string, SQLOutputValue>;

export function text(row: SqlRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw new HttpError(500, "bad_row", `Column ${key} is not text.`);
  }
  return value;
}

export function textOrNull(row: SqlRow, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new HttpError(500, "bad_row", `Column ${key} is not text.`);
  }
  return value;
}

export function integer(row: SqlRow, key: string): number {
  const value = row[key];
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (
    typeof value === "bigint" &&
    value <= BigInt(Number.MAX_SAFE_INTEGER) &&
    value >= BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return Number(value);
  }
  throw new HttpError(500, "bad_row", `Column ${key} is not an integer.`);
}

export function flag(row: SqlRow, key: string): boolean {
  return integer(row, key) === 1;
}

export function practiceCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let code = "";
  for (const byte of bytes) {
    code += alphabet.charAt(byte % alphabet.length);
  }
  return code;
}
