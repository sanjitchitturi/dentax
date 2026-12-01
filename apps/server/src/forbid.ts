import { HttpError } from "./http-error.ts";

const FORBIDDEN_KEYS = new Set([
  "patient",
  "patients",
  "patientid",
  "patientname",
  "nhsnumber",
  "nhsno",
  "appointment",
  "appointments",
  "dateofbirth",
  "dob",
  "clinicalchart",
  "practiceid",
]);

const ALLOWED_QUERY_KEYS = new Set(["lotcode", "asof", "gtin"]);

/** Vercel catch-all routes inject these into the query string. */
const IGNORED_QUERY_KEYS = new Set(["...path", "path"]);

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_-]+/g, "");
}

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(normalizeKey(key));
}

export function rejectForbiddenValue(value: unknown, depth = 0): void {
  if (depth > 30) {
    throw new HttpError(400, "invalid_body", "The request body is too deep.");
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      rejectForbiddenValue(entry, depth + 1);
    }
    return;
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (isForbiddenKey(key)) {
      throw new HttpError(
        400,
        "rejected_field",
        `The field "${key}" is not accepted.`,
      );
    }
    rejectForbiddenValue(child, depth + 1);
  }
}

export function rejectQueryKeys(keys: Iterable<string>): void {
  for (const key of keys) {
    if (IGNORED_QUERY_KEYS.has(key)) continue;
    if (isForbiddenKey(key) || !ALLOWED_QUERY_KEYS.has(normalizeKey(key))) {
      throw new HttpError(
        400,
        "rejected_field",
        `The field "${key}" is not accepted.`,
      );
    }
  }
}
