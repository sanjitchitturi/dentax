import {
  bigintToSafeNumber,
  requireNonNegativeInteger,
  requirePositiveInteger,
} from "./integers.ts";
import { err, ok, type Result } from "./result.ts";

export const writeOffReasons = [
  "expired",
  "damaged",
  "opened_unused",
  "other",
] as const;

export type WriteOffReason = (typeof writeOffReasons)[number];

export type WriteOffFailure = "quantity_exceeds_lot" | "reason_invalid";

export interface PlannedWriteOff {
  readonly quantityClinicalUnits: number;
  readonly remainingClinicalUnits: number;
  readonly valueMinor: number;
  readonly reason: WriteOffReason;
}

export function isWriteOffReason(value: string): value is WriteOffReason {
  return (writeOffReasons as readonly string[]).includes(value);
}

/**
 * Value of thrown-away units. The unit cost is already rounded.
 * The product of two integers is exact.
 */
export function writeOffValueMinor(
  quantityClinicalUnits: number,
  costPerClinicalUnitMinor: number,
): number {
  requirePositiveInteger(quantityClinicalUnits);
  requireNonNegativeInteger(costPerClinicalUnitMinor);
  return bigintToSafeNumber(
    BigInt(quantityClinicalUnits) * BigInt(costPerClinicalUnitMinor),
  );
}

export function planWriteOff(input: {
  onHandClinicalUnits: number;
  quantityClinicalUnits: number;
  costPerClinicalUnitMinor: number;
  reason: string;
}): Result<PlannedWriteOff, WriteOffFailure> {
  if (!isWriteOffReason(input.reason)) {
    return err("reason_invalid");
  }
  requireNonNegativeInteger(input.onHandClinicalUnits);
  requirePositiveInteger(input.quantityClinicalUnits);
  if (input.quantityClinicalUnits > input.onHandClinicalUnits) {
    return err("quantity_exceeds_lot");
  }
  return ok({
    quantityClinicalUnits: input.quantityClinicalUnits,
    remainingClinicalUnits:
      input.onHandClinicalUnits - input.quantityClinicalUnits,
    valueMinor: writeOffValueMinor(
      input.quantityClinicalUnits,
      input.costPerClinicalUnitMinor,
    ),
    reason: input.reason,
  });
}
