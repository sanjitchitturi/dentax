import { err, ok, type Result } from "./result.ts";
import { requireLabel } from "./lot.ts";

export const capabilities = [
  "stock.view",
  "stock.manage",
  "receipt.post",
  "purchase.list",
  "export",
  "dispense",
  "dispense.undo",
] as const;

export type Capability = (typeof capabilities)[number];

export interface Role {
  readonly id: string;
  readonly label: string;
  readonly capabilities: readonly Capability[];
}

export interface DispenseAuthorization {
  readonly dispenserId: string;
  readonly witnessId: string | null;
}

export type DispenseAuthFailure =
  "forbidden" | "witness_required" | "witness_same_as_dispenser";

function role(id: string, label: string, granted: readonly Capability[]): Role {
  return Object.freeze({
    id,
    label,
    capabilities: Object.freeze([...granted]),
  });
}

export const roles = Object.freeze({
  principal: role("principal", "Principal", capabilities),
  practiceManager: role("practice-manager", "Practice Manager", [
    "stock.view",
    "stock.manage",
    "receipt.post",
    "purchase.list",
    "export",
  ]),
  associate: role("associate", "Associate", [
    "stock.view",
    "dispense",
    "dispense.undo",
  ]),
  dentalNurse: role("dental-nurse", "Dental Nurse", [
    "stock.view",
    "dispense",
    "dispense.undo",
  ]),
});

export function hasCapability(role: Role, capability: Capability): boolean {
  return role.capabilities.includes(capability);
}

export function canPostDelivery(role: Role): boolean {
  return hasCapability(role, "receipt.post");
}

export function authorizeDispense(input: {
  role: Role;
  highRisk: boolean;
  dispenserId: string;
  witnessId: string | null;
}): Result<DispenseAuthorization, DispenseAuthFailure> {
  const dispenserId = requireLabel(input.dispenserId, "Dispenser id");
  if (!hasCapability(input.role, "dispense")) {
    return err("forbidden");
  }
  if (!input.highRisk) {
    return ok({ dispenserId, witnessId: null });
  }
  if (input.witnessId === null || input.witnessId.trim() === "") {
    return err("witness_required");
  }
  const witnessId = requireLabel(input.witnessId, "Witness id");
  if (witnessId === dispenserId) {
    return err("witness_same_as_dispenser");
  }
  return ok({ dispenserId, witnessId });
}

export function authorizeUndo(role: Role): Result<true, "forbidden"> {
  if (!hasCapability(role, "dispense.undo")) {
    return err("forbidden");
  }
  return ok(true);
}
