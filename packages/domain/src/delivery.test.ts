import { describe, expect, it } from "vitest";
import { postDelivery } from "./delivery.ts";
import { roles, type Role } from "./permissions.ts";

const draft = {
  id: "delivery-1",
  material: "composite syringe",
  lotCode: "SYN-DELIVERY-1",
  practiceId: "practice-1",
  roomId: "room-1",
  expiryDate: "2027-01-31",
  receivedAt: "2026-04-01T08:30:00.000Z",
};

describe("delivery", () => {
  it("posts clinical units from buy-packs for a role that can receive", () => {
    const posted = postDelivery({
      role: roles.practiceManager,
      buyPacks: 4,
      clinicalUnitsPerPack: 2,
      packCostMinor: 5,
      lot: draft,
    });
    expect(posted.ok).toBe(true);
    if (!posted.ok) {
      return;
    }
    expect(posted.value.lot.clinicalUnits).toBe(8);
    expect(posted.value.costPerClinicalUnitMinor).toBe(3);
    expect(posted.value.lot.material).toBe("composite syringe");
    expect(posted.value.lot.lotCode).toBe("SYN-DELIVERY-1");
  });

  it("refuses a role without receipt capability before it accepts the delivery", () => {
    const viewOnly: Role = {
      id: "custom-view",
      label: "Custom",
      capabilities: ["stock.view"],
    };
    const receiving: Role = {
      id: "custom-receive",
      label: "Custom",
      capabilities: ["receipt.post"],
    };
    expect(
      postDelivery({
        role: roles.dentalNurse,
        buyPacks: -1,
        clinicalUnitsPerPack: 0,
        packCostMinor: 5,
        lot: draft,
      }),
    ).toEqual({
      ok: false,
      code: "receipt_forbidden",
    });
    expect(
      postDelivery({
        role: roles.associate,
        buyPacks: 1,
        clinicalUnitsPerPack: 1,
        packCostMinor: 1,
        lot: draft,
      }),
    ).toEqual({
      ok: false,
      code: "receipt_forbidden",
    });
    expect(
      postDelivery({
        role: viewOnly,
        buyPacks: 1,
        clinicalUnitsPerPack: 1,
        packCostMinor: 1,
        lot: draft,
      }),
    ).toEqual({
      ok: false,
      code: "receipt_forbidden",
    });
    const custom = postDelivery({
      role: receiving,
      buyPacks: 2,
      clinicalUnitsPerPack: 3,
      packCostMinor: 10,
      lot: draft,
    });
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      expect(custom.value.lot.clinicalUnits).toBe(6);
    }
    const principal = postDelivery({
      role: roles.principal,
      buyPacks: 1,
      clinicalUnitsPerPack: 1,
      packCostMinor: 0,
      lot: draft,
    });
    expect(principal.ok).toBe(true);
  });
});
