import { DomainError } from "./errors.ts";
import { assertStockLot, requireLabel, type StockLot } from "./lot.ts";

export interface RecallRoomBalance {
  readonly practiceId: string;
  readonly roomId: string;
  readonly clinicalUnits: number;
}

export interface RecallPracticeBalance {
  readonly practiceId: string;
  readonly clinicalUnits: number;
}

export interface RecallReport {
  readonly lotCode: string;
  readonly byRoom: readonly RecallRoomBalance[];
  readonly byPractice: readonly RecallPracticeBalance[];
}

/** Remaining clinical units for one lot code, including expired quantity still on hand. */
export function recallByLotCode(
  lots: readonly StockLot[],
  lotCode: string,
): RecallReport {
  const code = requireLabel(lotCode, "Lot code");
  const byRoom = new Map<
    string,
    { practiceId: string; roomId: string; clinicalUnits: number }
  >();
  for (const lot of lots) {
    assertStockLot(lot);
    if (lot.lotCode !== code) {
      continue;
    }
    const key = `${lot.practiceId}\u0000${lot.roomId}`;
    const current = byRoom.get(key);
    if (current) {
      current.clinicalUnits += lot.clinicalUnits;
      if (!Number.isSafeInteger(current.clinicalUnits)) {
        throw new DomainError(
          "unsafe_integer",
          "Recall total exceeds the safe integer range.",
        );
      }
    } else {
      byRoom.set(key, {
        practiceId: lot.practiceId,
        roomId: lot.roomId,
        clinicalUnits: lot.clinicalUnits,
      });
    }
  }

  const rooms = [...byRoom.values()]
    .filter((row) => row.clinicalUnits > 0)
    .sort(
      (left, right) =>
        compareText(left.practiceId, right.practiceId) ||
        compareText(left.roomId, right.roomId),
    );

  const practiceTotals = new Map<string, number>();
  for (const room of rooms) {
    const next =
      (practiceTotals.get(room.practiceId) ?? 0) + room.clinicalUnits;
    if (!Number.isSafeInteger(next)) {
      throw new DomainError(
        "unsafe_integer",
        "Recall total exceeds the safe integer range.",
      );
    }
    practiceTotals.set(room.practiceId, next);
  }
  const practices = [...practiceTotals.entries()]
    .map(([practiceId, clinicalUnits]) => ({ practiceId, clinicalUnits }))
    .sort((left, right) => compareText(left.practiceId, right.practiceId));

  return { lotCode: code, byRoom: rooms, byPractice: practices };
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}
