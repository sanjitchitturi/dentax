import {
  requireNonNegativeInteger,
  requirePositiveInteger,
} from "./integers.ts";
import { parseInstantMs, parseIsoDate, requireLabel } from "./lot.ts";
import { err, ok, type Result } from "./result.ts";

export interface MovableLot {
  readonly id: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly lotCode: string;
  readonly clinicalUnits: number;
  readonly expiryDate: string;
  readonly receivedAt: string;
  readonly costPerClinicalUnitMinor: number;
  readonly quarantined: boolean;
}

export interface ClinicalMove {
  readonly sourceLotId: string;
  readonly quantityClinicalUnits: number;
  readonly remainingClinicalUnits: number;
  readonly lotCode: string;
  readonly expiryDate: string;
  readonly receivedAt: string;
  readonly costPerClinicalUnitMinor: number;
  readonly quarantined: boolean;
  readonly destinationPracticeId: string;
  readonly destinationRoomId: string;
}

export type ClinicalMoveFailure =
  "bad_quantity" | "insufficient" | "same_location";

/**
 * Plan a move of clinical units. The lot code, expiry, receipt time, unit cost,
 * and quarantine flag travel with the units. The caller applies the plan.
 */
export function planClinicalMove(input: {
  source: MovableLot;
  quantityClinicalUnits: number;
  destinationPracticeId: string;
  destinationRoomId: string;
}): Result<ClinicalMove, ClinicalMoveFailure> {
  const source = input.source;
  requireLabel(source.id, "Lot id");
  const practiceId = requireLabel(source.practiceId, "Practice id");
  const roomId = requireLabel(source.roomId, "Room id");
  const lotCode = requireLabel(source.lotCode, "Lot code");
  requireNonNegativeInteger(source.clinicalUnits);
  requireNonNegativeInteger(source.costPerClinicalUnitMinor);
  if (typeof source.quarantined !== "boolean") {
    return err("bad_quantity");
  }
  const expiryDate = parseIsoDate(source.expiryDate);
  const receivedAt = source.receivedAt;
  parseInstantMs(receivedAt);
  const destinationPracticeId = requireLabel(
    input.destinationPracticeId,
    "Destination practice id",
  );
  const destinationRoomId = requireLabel(
    input.destinationRoomId,
    "Destination room id",
  );
  if (
    !Number.isSafeInteger(input.quantityClinicalUnits) ||
    input.quantityClinicalUnits <= 0
  ) {
    return err("bad_quantity");
  }
  requirePositiveInteger(input.quantityClinicalUnits);
  if (input.quantityClinicalUnits > source.clinicalUnits) {
    return err("insufficient");
  }
  if (practiceId === destinationPracticeId && roomId === destinationRoomId) {
    return err("same_location");
  }
  return ok({
    sourceLotId: source.id,
    quantityClinicalUnits: input.quantityClinicalUnits,
    remainingClinicalUnits: source.clinicalUnits - input.quantityClinicalUnits,
    lotCode,
    expiryDate,
    receivedAt,
    costPerClinicalUnitMinor: source.costPerClinicalUnitMinor,
    quarantined: source.quarantined,
    destinationPracticeId,
    destinationRoomId,
  });
}
