import { DomainError } from "./errors.ts";
import { err, ok, type Result } from "./result.ts";

export type BarcodeFailure =
  "invalid_characters" | "invalid_length" | "check_digit";

/**
 * EAN-13 check digit. From the left, odd positions (1-based) have weight 1
 * and even positions have weight 3.
 */
export function ean13CheckDigit(firstTwelveDigits: string): number {
  if (!/^\d{12}$/.test(firstTwelveDigits)) {
    throw new DomainError("bad_gtin_body", "Expected 12 digits.");
  }
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const digit = firstTwelveDigits.charCodeAt(index) - 48;
    const weight = index % 2 === 0 ? 1 : 3;
    sum += digit * weight;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * A GTIN-14 that starts with 0 is the same item as the GTIN-13 formed by dropping that 0.
 * The EAN-13 check digit is then verified. A wrong check digit is rejected.
 */
export function normalizeGtin(raw: string): Result<string, BarcodeFailure> {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || !/^\d+$/.test(trimmed)) {
    return err("invalid_characters");
  }
  let digits = trimmed;
  if (digits.length === 14) {
    if (!digits.startsWith("0")) {
      return err("invalid_length");
    }
    digits = digits.slice(1);
  }
  if (digits.length !== 13) {
    return err("invalid_length");
  }
  const expected = ean13CheckDigit(digits.slice(0, 12));
  const actual = digits.charCodeAt(12) - 48;
  if (actual !== expected) {
    return err("check_digit");
  }
  return ok(digits);
}
