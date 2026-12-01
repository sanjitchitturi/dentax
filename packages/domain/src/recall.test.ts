import { describe, expect, it } from "vitest";
import type { StockLot } from "./lot.ts";
import { recallByLotCode } from "./recall.ts";

function lot(id: string, overrides: Partial<StockLot> = {}): StockLot {
  return {
    id,
    material: overrides.material ?? "articaine cartridge",
    lotCode: overrides.lotCode ?? "SYN-RECALL-1",
    practiceId: overrides.practiceId ?? "practice-1",
    roomId: overrides.roomId ?? "room-1",
    clinicalUnits: overrides.clinicalUnits ?? 1,
    expiryDate: overrides.expiryDate ?? "2026-12-31",
    receivedAt: overrides.receivedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("recall", () => {
  it("sums remaining clinical units by room and by practice", () => {
    const report = recallByLotCode(
      [
        lot("late", {
          practiceId: "practice-2",
          roomId: "room-1",
          clinicalUnits: 2,
        }),
        lot("empty", { roomId: "room-3", clinicalUnits: 0 }),
        lot("other", {
          lotCode: "SYN-OTHER",
          material: "composite syringe",
          clinicalUnits: 9,
        }),
        lot("expired", {
          roomId: "room-2",
          clinicalUnits: 3,
          expiryDate: "2020-01-01",
        }),
        lot("again", { clinicalUnits: 1 }),
        lot("first", { clinicalUnits: 4 }),
      ],
      " SYN-RECALL-1 ",
    );

    expect(report.lotCode).toBe("SYN-RECALL-1");
    expect(report.byRoom).toEqual([
      { practiceId: "practice-1", roomId: "room-1", clinicalUnits: 5 },
      { practiceId: "practice-1", roomId: "room-2", clinicalUnits: 3 },
      { practiceId: "practice-2", roomId: "room-1", clinicalUnits: 2 },
    ]);
    expect(report.byPractice).toEqual([
      { practiceId: "practice-1", clinicalUnits: 8 },
      { practiceId: "practice-2", clinicalUnits: 2 },
    ]);
  });

  it("returns empty balances for an unknown lot code", () => {
    const report = recallByLotCode([lot("a")], "SYN-NONE");
    expect(report.byRoom).toEqual([]);
    expect(report.byPractice).toEqual([]);
  });
});
