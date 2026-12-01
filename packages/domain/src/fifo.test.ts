import { describe, expect, it } from "vitest";
import {
  drawFifo,
  inDateClinicalUnits,
  isExpired,
  quarantinedClinicalUnits,
} from "./fifo.ts";
import type { StockLot } from "./lot.ts";

function cartridge(id: string, overrides: Partial<StockLot> = {}): StockLot {
  return {
    id,
    material: overrides.material ?? "articaine cartridge",
    lotCode: overrides.lotCode ?? "SYN-FIFO-1",
    practiceId: overrides.practiceId ?? "practice-1",
    roomId: overrides.roomId ?? "room-1",
    clinicalUnits: overrides.clinicalUnits ?? 10,
    expiryDate: overrides.expiryDate ?? "2026-12-31",
    receivedAt: overrides.receivedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

function units(lots: readonly StockLot[]): number[] {
  return lots.map((lot) => lot.clinicalUnits);
}

describe("fifo", () => {
  it("takes the earliest in-date expiry, then the earliest receipt", () => {
    const lots = [
      cartridge("later-expiry", {
        expiryDate: "2026-08-01",
        receivedAt: "2026-01-01T00:00:00.000Z",
        clinicalUnits: 5,
      }),
      cartridge("sooner-expiry", {
        expiryDate: "2026-04-01",
        receivedAt: "2026-03-01T00:00:00.000Z",
        clinicalUnits: 2,
      }),
    ];
    const drawn = drawFifo({
      lots,
      material: "articaine cartridge",
      quantityClinicalUnits: 3,
      asOfDate: "2026-03-15",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) {
      return;
    }
    expect(drawn.value.draws).toEqual([
      { lotId: "sooner-expiry", clinicalUnits: 2 },
      { lotId: "later-expiry", clinicalUnits: 1 },
    ]);
    expect(units(drawn.value.lots)).toEqual([4, 0]);
    expect(units(lots)).toEqual([5, 2]);

    const tied = [
      cartridge("received-later", {
        expiryDate: "2026-06-01",
        receivedAt: "2026-02-01T00:00:00.000Z",
        clinicalUnits: 2,
      }),
      cartridge("received-earlier", {
        expiryDate: "2026-06-01",
        receivedAt: "2026-01-15T00:00:00.000Z",
        clinicalUnits: 2,
      }),
    ];
    const sameExpiry = drawFifo({
      lots: tied,
      material: "articaine cartridge",
      quantityClinicalUnits: 3,
      asOfDate: "2026-03-01",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(sameExpiry.ok).toBe(true);
    if (!sameExpiry.ok) {
      return;
    }
    expect(sameExpiry.value.draws.map((draw) => draw.lotId)).toEqual([
      "received-earlier",
      "received-later",
    ]);
    expect(units(sameExpiry.value.lots)).toEqual([1, 0]);
  });

  it("keeps expired quantity quarantined and will not take stock below zero", () => {
    const lots = [
      cartridge("expired", {
        expiryDate: "2026-05-31",
        clinicalUnits: 9,
        lotCode: "SYN-EXPIRED",
      }),
      cartridge("last-day", {
        expiryDate: "2026-06-01",
        clinicalUnits: 2,
        lotCode: "SYN-IN-DATE",
      }),
      cartridge("other-room", {
        roomId: "room-2",
        expiryDate: "2026-04-01",
        clinicalUnits: 8,
      }),
      cartridge("composite", {
        material: "composite syringe",
        expiryDate: "2026-04-01",
        clinicalUnits: 8,
      }),
    ];
    expect(isExpired("2026-05-31", "2026-06-01")).toBe(true);
    expect(isExpired("2026-06-01", "2026-06-01")).toBe(false);
    expect(
      quarantinedClinicalUnits({
        lots,
        material: "articaine cartridge",
        practiceId: "practice-1",
        roomId: "room-1",
        asOfDate: "2026-06-01",
      }),
    ).toBe(9);
    expect(
      inDateClinicalUnits({
        lots,
        material: "articaine cartridge",
        practiceId: "practice-1",
        roomId: "room-1",
        asOfDate: "2026-06-01",
      }),
    ).toBe(2);

    const drawn = drawFifo({
      lots,
      material: "articaine cartridge",
      quantityClinicalUnits: 2,
      asOfDate: "2026-06-01",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) {
      return;
    }
    expect(drawn.value.draws).toEqual([
      { lotId: "last-day", clinicalUnits: 2 },
    ]);
    expect(units(drawn.value.lots)).toEqual([9, 0, 8, 8]);
    expect(units(lots)).toEqual([9, 2, 8, 8]);

    const refused = drawFifo({
      lots,
      material: "articaine cartridge",
      quantityClinicalUnits: 3,
      asOfDate: "2026-06-01",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(refused).toEqual({ ok: false, code: "insufficient_in_date" });
    expect(units(lots)).toEqual([9, 2, 8, 8]);

    const expiredOnly = drawFifo({
      lots: [
        cartridge("expired", {
          expiryDate: "2026-05-31",
          clinicalUnits: 9,
          lotCode: "SYN-EXPIRED",
        }),
      ],
      material: "articaine cartridge",
      quantityClinicalUnits: 1,
      asOfDate: "2026-06-01",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(expiredOnly).toEqual({ ok: false, code: "none_in_date" });
    expect(
      drawFifo({
        lots,
        material: "articaine cartridge",
        quantityClinicalUnits: 0,
        asOfDate: "2026-06-01",
        practiceId: "practice-1",
        roomId: "room-1",
      }),
    ).toEqual({ ok: false, code: "quantity_not_positive" });
  });

  it("breaks a remaining tie by lot id", () => {
    const lots = [
      cartridge("b", {
        expiryDate: "2026-06-01",
        receivedAt: "2026-01-01T00:00:00.000Z",
        clinicalUnits: 1,
      }),
      cartridge("a", {
        expiryDate: "2026-06-01",
        receivedAt: "2026-01-01T00:00:00.000Z",
        clinicalUnits: 1,
      }),
    ];
    const drawn = drawFifo({
      lots,
      material: "articaine cartridge",
      quantityClinicalUnits: 1,
      asOfDate: "2026-02-01",
      practiceId: "practice-1",
      roomId: "room-1",
    });
    expect(drawn.ok).toBe(true);
    if (drawn.ok) {
      expect(drawn.value.draws).toEqual([{ lotId: "a", clinicalUnits: 1 }]);
    }
  });
});
