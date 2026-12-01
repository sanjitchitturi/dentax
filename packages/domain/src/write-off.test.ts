import { describe, expect, it } from "vitest";
import { planWriteOff, writeOffValueMinor } from "./write-off.ts";

describe("write-off", () => {
  it("reduces part of a lot and prices the thrown units from the unit cost", () => {
    const planned = planWriteOff({
      onHandClinicalUnits: 10,
      quantityClinicalUnits: 4,
      costPerClinicalUnitMinor: 125,
      reason: "damaged",
    });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.value.remainingClinicalUnits).toBe(6);
    expect(planned.value.valueMinor).toBe(writeOffValueMinor(4, 125));
    expect(planned.value.valueMinor).toBe(500);
  });

  it("refuses a quantity above the lot and an unknown reason", () => {
    expect(
      planWriteOff({
        onHandClinicalUnits: 2,
        quantityClinicalUnits: 3,
        costPerClinicalUnitMinor: 10,
        reason: "expired",
      }).ok,
    ).toBe(false);
    expect(
      planWriteOff({
        onHandClinicalUnits: 2,
        quantityClinicalUnits: 1,
        costPerClinicalUnitMinor: 10,
        reason: "lost",
      }).ok,
    ).toBe(false);
  });
});
