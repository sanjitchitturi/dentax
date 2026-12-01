import { describe, expect, it } from "vitest";
import { postDelivery } from "./delivery.ts";
import {
  UNDO_WINDOW_MS,
  commitDispense,
  undoDispense,
  withinUndoWindow,
} from "./dispense.ts";
import type { StockLot } from "./lot.ts";
import { needsReorder } from "./pack.ts";
import { roles, type Role } from "./permissions.ts";

function cartridge(id: string, overrides: Partial<StockLot> = {}): StockLot {
  return {
    id,
    material: overrides.material ?? "articaine cartridge",
    lotCode: overrides.lotCode ?? "SYN-DISP-1",
    practiceId: overrides.practiceId ?? "practice-1",
    roomId: overrides.roomId ?? "room-1",
    clinicalUnits: overrides.clinicalUnits ?? 4,
    expiryDate: overrides.expiryDate ?? "2026-12-31",
    receivedAt: overrides.receivedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

function units(lots: readonly StockLot[]): number[] {
  return lots.map((lot) => lot.clinicalUnits);
}

function commit(
  lots: readonly StockLot[],
  role: Role = roles.dentalNurse,
  highRisk = false,
  witnessId: string | null = null,
) {
  return commitDispense({
    lots,
    material: "articaine cartridge",
    quantityClinicalUnits: 4,
    asOfDate: "2026-03-01",
    practiceId: "practice-1",
    roomId: "room-1",
    savedAt: "2026-03-01T12:00:00.000Z",
    id: "dispense-1",
    role,
    dispenserId: "staff-1",
    highRisk,
    witnessId,
  });
}

describe("dispense and undo", () => {
  const savedAt = "2026-03-01T12:00:00.000Z";
  const savedMs = Date.parse(savedAt);
  const at = (offsetMs: number) => new Date(savedMs + offsetMs).toISOString();

  it("dispenses clinical units and restores the exact lot quantities inside five minutes", () => {
    const posted = postDelivery({
      role: roles.practiceManager,
      buyPacks: 2,
      clinicalUnitsPerPack: 10,
      packCostMinor: 5,
      lot: {
        id: "pack",
        material: "articaine cartridge",
        lotCode: "SYN-PACK-1",
        practiceId: "practice-1",
        roomId: "room-1",
        expiryDate: "2026-12-31",
        receivedAt: "2026-01-02T00:00:00.000Z",
      },
    });
    expect(posted.ok).toBe(true);
    if (!posted.ok) {
      return;
    }
    expect(posted.value.lot.clinicalUnits).toBe(20);
    expect(posted.value.costPerClinicalUnitMinor).toBe(1);
    expect(needsReorder(posted.value.lot.clinicalUnits, 20)).toBe(true);

    const one = commitDispense({
      lots: [posted.value.lot],
      material: "articaine cartridge",
      quantityClinicalUnits: 1,
      asOfDate: "2026-03-01",
      practiceId: "practice-1",
      roomId: "room-1",
      savedAt,
      id: "dispense-one",
      role: roles.associate,
      dispenserId: "staff-1",
      highRisk: false,
      witnessId: null,
    });
    expect(one.ok).toBe(true);
    if (!one.ok) {
      return;
    }
    expect(one.value.lots[0]?.clinicalUnits).toBe(19);
    expect(needsReorder(19, 19)).toBe(true);
    expect(posted.value.lot.clinicalUnits).toBe(20);

    const lots = [
      cartridge("early", {
        clinicalUnits: 2,
        expiryDate: "2026-04-01",
        lotCode: "SYN-EARLY",
      }),
      cartridge("late", {
        clinicalUnits: 5,
        expiryDate: "2026-08-01",
        lotCode: "SYN-LATE",
      }),
    ];
    const committed = commitDispense({
      lots,
      material: "articaine cartridge",
      quantityClinicalUnits: 4,
      asOfDate: "2026-03-01",
      practiceId: "practice-1",
      roomId: "room-1",
      savedAt,
      id: "dispense-1",
      role: roles.dentalNurse,
      dispenserId: "staff-1",
      highRisk: false,
      witnessId: "staff-1",
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) {
      return;
    }
    expect(committed.value.record.witnessId).toBeNull();
    expect(units(committed.value.lots)).toEqual([0, 3]);
    expect(units(lots)).toEqual([2, 5]);

    const withNewerLot = [
      ...committed.value.lots,
      cartridge("newer", {
        clinicalUnits: 7,
        expiryDate: "2026-03-20",
        lotCode: "SYN-NEWER",
        receivedAt: "2026-03-02T00:00:00.000Z",
      }),
    ];
    const restored = undoDispense({
      lots: withNewerLot,
      record: committed.value.record,
      now: at(UNDO_WINDOW_MS),
      role: roles.dentalNurse,
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) {
      return;
    }
    expect(units(restored.value.lots)).toEqual([2, 5, 7]);
    expect(restored.value.record.undone).toBe(true);
    expect(committed.value.record.undone).toBe(false);

    const twice = undoDispense({
      lots: restored.value.lots,
      record: restored.value.record,
      now: savedAt,
      role: roles.associate,
    });
    expect(twice).toEqual({ ok: false, code: "already_undone" });
    expect(units(restored.value.lots)).toEqual([2, 5, 7]);
  });

  it("refuses undo after five minutes and refuses a role that cannot undo", () => {
    expect(withinUndoWindow(savedAt, at(0))).toBe(true);
    expect(withinUndoWindow(savedAt, at(UNDO_WINDOW_MS))).toBe(true);
    expect(withinUndoWindow(savedAt, at(UNDO_WINDOW_MS + 1))).toBe(false);
    expect(UNDO_WINDOW_MS).toBe(5 * 60 * 1000);

    const lots = [cartridge("early", { clinicalUnits: 4 })];
    const committed = commit(lots);
    expect(committed.ok).toBe(true);
    if (!committed.ok) {
      return;
    }
    expect(units(committed.value.lots)).toEqual([0]);

    const closed = undoDispense({
      lots: committed.value.lots,
      record: committed.value.record,
      now: at(UNDO_WINDOW_MS + 1),
      role: roles.principal,
    });
    expect(closed).toEqual({ ok: false, code: "window_closed" });
    expect(units(committed.value.lots)).toEqual([0]);
    expect(committed.value.record.undone).toBe(false);

    const manager = undoDispense({
      lots: committed.value.lots,
      record: committed.value.record,
      now: savedAt,
      role: roles.practiceManager,
    });
    expect(manager).toEqual({ ok: false, code: "forbidden" });
    expect(units(committed.value.lots)).toEqual([0]);
  });

  it("blocks a chair dispense the role cannot make, including high-risk without a second staff id", () => {
    const lots = [cartridge("early", { clinicalUnits: 4 })];
    expect(commit(lots, roles.practiceManager)).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(units(lots)).toEqual([4]);

    const missingWitness = commit(lots, roles.principal, true, null);
    expect(missingWitness).toEqual({ ok: false, code: "witness_required" });
    const sameStaff = commit(lots, roles.dentalNurse, true, "staff-1");
    expect(sameStaff).toEqual({ ok: false, code: "witness_same_as_dispenser" });
    expect(units(lots)).toEqual([4]);

    const witnessed = commit(lots, roles.principal, true, "staff-2");
    expect(witnessed.ok).toBe(true);
    if (witnessed.ok) {
      expect(witnessed.value.record.witnessId).toBe("staff-2");
      expect(witnessed.value.record.dispenserId).toBe("staff-1");
      expect(units(witnessed.value.lots)).toEqual([0]);
    }
    expect(units(lots)).toEqual([4]);
  });
});
