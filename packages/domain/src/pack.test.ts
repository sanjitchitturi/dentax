import { describe, expect, it } from "vitest";
import { DomainError } from "./errors.ts";
import {
  clinicalUnitsFromPacks,
  costPerClinicalUnit,
  needsReorder,
  receiveBuyPacks,
} from "./pack.ts";

describe("pack conversion", () => {
  it("increases stock by packs times clinical units in each pack", () => {
    expect(clinicalUnitsFromPacks(2, 10)).toBe(20);
    expect(clinicalUnitsFromPacks(0, 10)).toBe(0);
    const received = receiveBuyPacks({
      buyPacks: 3,
      clinicalUnitsPerPack: 4,
      packCostMinor: 10,
    });
    expect(received.clinicalUnits).toBe(12);
    expect(received.costPerClinicalUnitMinor).toBe(3);
  });

  it("splits the pack cost with half-up away from zero", () => {
    expect(costPerClinicalUnit(5, 2)).toBe(3);
    expect(costPerClinicalUnit(-5, 2)).toBe(-3);
    expect(costPerClinicalUnit(1, 2)).toBe(1);
    expect(costPerClinicalUnit(100, 3)).toBe(33);
    expect(costPerClinicalUnit(100, 3) * 3).toBe(99);
  });

  it("reorders from the clinical-unit balance", () => {
    const onHand = clinicalUnitsFromPacks(3, 4);
    expect(onHand).toBe(12);
    expect(needsReorder(onHand, 12)).toBe(true);
    expect(needsReorder(onHand, 4)).toBe(false);
    expect(needsReorder(onHand - 1, 11)).toBe(true);
    expect(() => clinicalUnitsFromPacks(1, 0)).toThrow(DomainError);
  });
});
