import { DomainError } from "./errors.ts";
import {
  assertStockLot,
  parseIsoDate,
  parseInstantMs,
  requireLabel,
  type StockLot,
} from "./lot.ts";
import { err, ok, type Result } from "./result.ts";

export type { StockLot } from "./lot.ts";

export interface FifoDraw {
  readonly lotId: string;
  readonly clinicalUnits: number;
}

export interface FifoSelection {
  readonly draws: readonly FifoDraw[];
  readonly lots: readonly StockLot[];
}

export type FifoFailure =
  "quantity_not_positive" | "none_in_date" | "insufficient_in_date";

/** A lot remains in date on its expiry date. The next civil date is expired. */
export function isExpired(expiryDate: string, asOfDate: string): boolean {
  parseIsoDate(expiryDate);
  parseIsoDate(asOfDate);
  return expiryDate < asOfDate;
}

export function quarantinedClinicalUnits(input: {
  lots: readonly StockLot[];
  material: string;
  practiceId: string;
  roomId: string;
  asOfDate: string;
}): number {
  return sumMatching(input, true);
}

export function inDateClinicalUnits(input: {
  lots: readonly StockLot[];
  material: string;
  practiceId: string;
  roomId: string;
  asOfDate: string;
}): number {
  return sumMatching(input, false);
}

/**
 * Stock selection only. commitDispense applies the role and witness rules.
 * Among in-date lots in the room, the earliest expiry is taken, then the earliest receipt.
 * Expired quantity stays on the lot and is not drawn. A draw that would go below zero is refused.
 */
export function drawFifo(input: {
  lots: readonly StockLot[];
  material: string;
  quantityClinicalUnits: number;
  asOfDate: string;
  practiceId: string;
  roomId: string;
}): Result<FifoSelection, FifoFailure> {
  const material = requireLabel(input.material, "Material");
  const practiceId = requireLabel(input.practiceId, "Practice id");
  const roomId = requireLabel(input.roomId, "Room id");
  parseIsoDate(input.asOfDate);
  if (
    !Number.isSafeInteger(input.quantityClinicalUnits) ||
    input.quantityClinicalUnits <= 0
  ) {
    return err("quantity_not_positive");
  }

  const lots = input.lots.map((lot) => {
    assertStockLot(lot);
    return { ...lot };
  });
  assertUniqueIds(lots);

  const ranked = lots
    .map((lot, index) => ({ lot, index }))
    .filter(
      ({ lot }) =>
        lot.material === material &&
        lot.practiceId === practiceId &&
        lot.roomId === roomId &&
        lot.clinicalUnits > 0 &&
        lot.expiryDate >= input.asOfDate,
    )
    .sort((left, right) => compareFifo(left.lot, right.lot));

  let available = 0;
  for (const candidate of ranked) {
    available += candidate.lot.clinicalUnits;
    if (!Number.isSafeInteger(available)) {
      throw new DomainError(
        "unsafe_integer",
        "In-date stock exceeds the safe integer range.",
      );
    }
  }
  if (available < input.quantityClinicalUnits) {
    return err(available === 0 ? "none_in_date" : "insufficient_in_date");
  }

  let remaining = input.quantityClinicalUnits;
  const draws: FifoDraw[] = [];
  for (const candidate of ranked) {
    if (remaining === 0) {
      break;
    }
    const take = Math.min(candidate.lot.clinicalUnits, remaining);
    remaining -= take;
    draws.push({ lotId: candidate.lot.id, clinicalUnits: take });
    lots[candidate.index] = {
      ...candidate.lot,
      clinicalUnits: candidate.lot.clinicalUnits - take,
    };
  }
  if (remaining !== 0) {
    return err("insufficient_in_date");
  }
  return ok({ draws, lots });
}

function sumMatching(
  input: {
    lots: readonly StockLot[];
    material: string;
    practiceId: string;
    roomId: string;
    asOfDate: string;
  },
  expired: boolean,
): number {
  const material = requireLabel(input.material, "Material");
  const practiceId = requireLabel(input.practiceId, "Practice id");
  const roomId = requireLabel(input.roomId, "Room id");
  parseIsoDate(input.asOfDate);
  let total = 0;
  for (const lot of input.lots) {
    assertStockLot(lot);
    if (
      lot.material !== material ||
      lot.practiceId !== practiceId ||
      lot.roomId !== roomId
    ) {
      continue;
    }
    const lotExpired = lot.expiryDate < input.asOfDate;
    if (lotExpired !== expired) {
      continue;
    }
    total += lot.clinicalUnits;
  }
  return total;
}

function compareFifo(left: StockLot, right: StockLot): number {
  if (left.expiryDate !== right.expiryDate) {
    return left.expiryDate < right.expiryDate ? -1 : 1;
  }
  const received =
    parseInstantMs(left.receivedAt) - parseInstantMs(right.receivedAt);
  if (received !== 0) {
    return received < 0 ? -1 : 1;
  }
  if (left.id === right.id) {
    return 0;
  }
  return left.id < right.id ? -1 : 1;
}

function assertUniqueIds(lots: readonly StockLot[]): void {
  const seen = new Set<string>();
  for (const lot of lots) {
    if (seen.has(lot.id)) {
      throw new DomainError("duplicate_lot", "Lot ids must be unique.");
    }
    seen.add(lot.id);
  }
}
