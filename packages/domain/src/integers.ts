import { DomainError } from "./errors.ts";

export function requireSafeInteger(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new DomainError("not_integer", "Expected a safe integer.");
  }
}

export function requireNonNegativeInteger(value: number): void {
  requireSafeInteger(value);
  if (value < 0) {
    throw new DomainError("not_integer", "Expected a non-negative integer.");
  }
}

export function requirePositiveInteger(value: number): void {
  requireSafeInteger(value);
  if (value <= 0) {
    throw new DomainError("not_integer", "Expected a positive integer.");
  }
}

export function bigintToSafeNumber(value: bigint): number {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new DomainError(
      "unsafe_integer",
      "Amount exceeds the safe integer range.",
    );
  }
  return Number(value);
}
