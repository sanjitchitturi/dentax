import { describe, expect, it } from "vitest";
import {
  authorizeDispense,
  canPostDelivery,
  capabilities,
  hasCapability,
  roles,
  type Capability,
  type Role,
} from "./permissions.ts";

const templates = [
  roles.principal,
  roles.practiceManager,
  roles.associate,
  roles.dentalNurse,
] as const;

function grants(capability: Capability): boolean[] {
  return templates.map((role) => hasCapability(role, capability));
}

describe("permissions", () => {
  it("gives Principal every capability and limits the other templates", () => {
    expect([...roles.principal.capabilities].sort()).toEqual(
      [...capabilities].sort(),
    );
    expect(grants("stock.view")).toEqual([true, true, true, true]);
    expect(grants("stock.manage")).toEqual([true, true, false, false]);
    expect(grants("receipt.post")).toEqual([true, true, false, false]);
    expect(grants("purchase.list")).toEqual([true, true, false, false]);
    expect(grants("export")).toEqual([true, true, false, false]);
    expect(grants("dispense")).toEqual([true, false, true, true]);
    expect(grants("dispense.undo")).toEqual([true, false, true, true]);
    expect(roles.practiceManager.capabilities).not.toContain("dispense");
    expect(roles.associate.label).toBe("Associate");
    expect(roles.dentalNurse.label).toBe("Dental Nurse");
  });

  it("refuses a delivery when the role cannot post a receipt", () => {
    expect(canPostDelivery(roles.principal)).toBe(true);
    expect(canPostDelivery(roles.practiceManager)).toBe(true);
    expect(canPostDelivery(roles.associate)).toBe(false);
    expect(canPostDelivery(roles.dentalNurse)).toBe(false);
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
    expect(canPostDelivery(viewOnly)).toBe(false);
    expect(canPostDelivery(receiving)).toBe(true);
  });

  it("requires a different staff id for a high-risk dispense", () => {
    expect(
      authorizeDispense({
        role: roles.dentalNurse,
        highRisk: false,
        dispenserId: "staff-1",
        witnessId: null,
      }).ok,
    ).toBe(true);
    expect(
      authorizeDispense({
        role: roles.dentalNurse,
        highRisk: false,
        dispenserId: "staff-1",
        witnessId: "staff-1",
      }).ok,
    ).toBe(true);
    expect(
      authorizeDispense({
        role: roles.practiceManager,
        highRisk: false,
        dispenserId: "staff-1",
        witnessId: "staff-2",
      }),
    ).toEqual({ ok: false, code: "forbidden" });
    expect(
      authorizeDispense({
        role: roles.principal,
        highRisk: true,
        dispenserId: "staff-1",
        witnessId: null,
      }),
    ).toEqual({ ok: false, code: "witness_required" });
    expect(
      authorizeDispense({
        role: roles.associate,
        highRisk: true,
        dispenserId: "staff-1",
        witnessId: "   ",
      }),
    ).toEqual({ ok: false, code: "witness_required" });
    expect(
      authorizeDispense({
        role: roles.dentalNurse,
        highRisk: true,
        dispenserId: " staff-1 ",
        witnessId: "staff-1",
      }),
    ).toEqual({ ok: false, code: "witness_same_as_dispenser" });
    const witnessed = authorizeDispense({
      role: roles.principal,
      highRisk: true,
      dispenserId: "staff-1",
      witnessId: " staff-2 ",
    });
    expect(witnessed).toEqual({
      ok: true,
      value: { dispenserId: "staff-1", witnessId: "staff-2" },
    });
  });
});
