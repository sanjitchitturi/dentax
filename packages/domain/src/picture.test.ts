import { describe, expect, it } from "vitest";
import { stockPicture } from "./picture.ts";

describe("stock picture", () => {
  it("shows a receipt, the staff label, and the units still in stock", () => {
    const picture = stockPicture({
      period: { from: "2026-11-01", to: "2026-11-30" },
      warningUntil: "2027-02-28",
      items: [
        {
          id: "composite",
          name: "Composite",
          materialClass: "restorative",
          clinicalUnit: "syringe",
          reorderLevel: 1,
        },
      ],
      orders: [],
      receipts: [
        {
          deliveryId: "delivery-1",
          createdAt: "2026-11-11T09:00:00.000Z",
          catalogItemId: "composite",
          supplierId: null,
          roomId: "surgery",
          lotCode: "LOT-1",
          expiryDate: "2027-06-01",
          clinicalUnits: 10,
          totalMinor: 1000,
        },
      ],
      lots: [
        {
          id: "lot-1",
          catalogItemId: "composite",
          roomId: "surgery",
          lotCode: "LOT-1",
          clinicalUnits: 8,
          expiryDate: "2027-06-01",
          expired: false,
          quarantined: false,
          costPerClinicalUnitMinor: 100,
        },
      ],
      dispenses: [
        {
          id: "dispense-1",
          catalogItemId: "composite",
          roomId: "surgery",
          quantityClinicalUnits: 2,
          asOfDate: "2026-11-11",
          staffLabel: "Chair nurse",
          undone: false,
          lotCodes: ["LOT-1"],
        },
      ],
      writeOffs: [],
    });

    expect(picture.received).toEqual([
      expect.objectContaining({
        deliveryId: "delivery-1",
        clinicalUnits: 10,
        lotCode: "LOT-1",
      }),
    ]);
    expect(picture.used).toEqual([
      {
        staffLabel: "Chair nurse",
        lines: [
          expect.objectContaining({
            quantityClinicalUnits: 2,
            lotCodes: ["LOT-1"],
          }),
        ],
      },
    ]);
    expect(picture.inStock[0]?.inDateClinicalUnits).toBe(8);
    expect(picture.spendTotalMinor).toBe(1000);
  });

  it("keeps open packs separate from received packs", () => {
    const picture = stockPicture({
      period: { from: "2026-11-01", to: "2026-11-30" },
      warningUntil: "2027-02-28",
      items: [
        {
          id: "gloves",
          name: "Nitrile gloves",
          materialClass: "disposables",
          clinicalUnit: "glove",
          reorderLevel: 0,
        },
      ],
      orders: [
        {
          orderId: "po-1",
          createdAt: "2026-11-02T00:00:00.000Z",
          catalogItemId: "gloves",
          orderedPacks: 4,
          receivedPacks: 1,
        },
      ],
      receipts: [],
      lots: [],
      dispenses: [],
      writeOffs: [],
    });
    expect(picture.ordered).toEqual([
      expect.objectContaining({
        orderedPacks: 4,
        receivedPacks: 1,
        openPacks: 3,
      }),
    ]);
  });
});
