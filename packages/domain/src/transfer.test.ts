import { describe, expect, it } from "vitest";
import { planClinicalMove, type MovableLot } from "./transfer.ts";

function source(overrides: Partial<MovableLot> = {}): MovableLot {
  return {
    id: "lot-1",
    practiceId: "practice-1",
    roomId: "room-1",
    lotCode: "LOT-1",
    clinicalUnits: 10,
    expiryDate: "2027-08-01",
    receivedAt: "2026-04-01T00:00:00.000Z",
    costPerClinicalUnitMinor: 125,
    quarantined: false,
    ...overrides,
  };
}

describe("planClinicalMove", () => {
  it("moves clinical units and keeps lot code, expiry, cost, and receipt time", () => {
    const planned = planClinicalMove({
      source: source({ quarantined: true }),
      quantityClinicalUnits: 4,
      destinationPracticeId: "practice-2",
      destinationRoomId: "room-9",
    });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.value).toEqual({
      sourceLotId: "lot-1",
      quantityClinicalUnits: 4,
      remainingClinicalUnits: 6,
      lotCode: "LOT-1",
      expiryDate: "2027-08-01",
      receivedAt: "2026-04-01T00:00:00.000Z",
      costPerClinicalUnitMinor: 125,
      quarantined: true,
      destinationPracticeId: "practice-2",
      destinationRoomId: "room-9",
    });
  });

  it("rejects the same room, a short lot, and a zero quantity", () => {
    expect(
      planClinicalMove({
        source: source(),
        quantityClinicalUnits: 1,
        destinationPracticeId: "practice-1",
        destinationRoomId: "room-1",
      }).ok,
    ).toBe(false);
    const short = planClinicalMove({
      source: source(),
      quantityClinicalUnits: 11,
      destinationPracticeId: "practice-1",
      destinationRoomId: "room-2",
    });
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.code).toBe("insufficient");
    const zero = planClinicalMove({
      source: source(),
      quantityClinicalUnits: 0,
      destinationPracticeId: "practice-1",
      destinationRoomId: "room-2",
    });
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.code).toBe("bad_quantity");
  });
});
