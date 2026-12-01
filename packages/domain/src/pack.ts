import { divideRoundHalfAwayFromZero } from "./money.ts";
import {
  bigintToSafeNumber,
  requireNonNegativeInteger,
  requirePositiveInteger,
  requireSafeInteger,
} from "./integers.ts";

export interface BuyPackReceipt {
  readonly buyPacks: number;
  readonly clinicalUnitsPerPack: number;
  readonly clinicalUnits: number;
  readonly packCostMinor: number;
  readonly costPerClinicalUnitMinor: number;
}

/** Stock increase for N buy-packs that each contain U clinical units. */
export function clinicalUnitsFromPacks(
  buyPacks: number,
  clinicalUnitsPerPack: number,
): number {
  requireNonNegativeInteger(buyPacks);
  requirePositiveInteger(clinicalUnitsPerPack);
  return bigintToSafeNumber(BigInt(buyPacks) * BigInt(clinicalUnitsPerPack));
}

/**
 * Cost of one clinical unit is the buy-pack cost split across the units in that pack.
 * An exact half minor unit rounds away from zero.
 */
export function costPerClinicalUnit(
  packCostMinor: number,
  clinicalUnitsPerPack: number,
): number {
  requireSafeInteger(packCostMinor);
  requirePositiveInteger(clinicalUnitsPerPack);
  return divideRoundHalfAwayFromZero(packCostMinor, clinicalUnitsPerPack);
}

export function receiveBuyPacks(input: {
  buyPacks: number;
  clinicalUnitsPerPack: number;
  packCostMinor: number;
}): BuyPackReceipt {
  const clinicalUnits = clinicalUnitsFromPacks(
    input.buyPacks,
    input.clinicalUnitsPerPack,
  );
  const cost = costPerClinicalUnit(
    input.packCostMinor,
    input.clinicalUnitsPerPack,
  );
  return {
    buyPacks: input.buyPacks,
    clinicalUnitsPerPack: input.clinicalUnitsPerPack,
    clinicalUnits,
    packCostMinor: input.packCostMinor,
    costPerClinicalUnitMinor: cost,
  };
}

/** Reorder points and on-hand balances are clinical units. At the point, reorder is due. */
export function needsReorder(
  clinicalUnitsOnHand: number,
  reorderPointClinicalUnits: number,
): boolean {
  requireNonNegativeInteger(clinicalUnitsOnHand);
  requireNonNegativeInteger(reorderPointClinicalUnits);
  return clinicalUnitsOnHand <= reorderPointClinicalUnits;
}
