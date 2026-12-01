import { capabilities, type Capability } from "@dentax/domain";
import type {
  PracticePreferences,
  RoomWord,
  SupplierWord,
} from "./preferences";
import type { RoleRecord, SessionView } from "./types";

export const templateRoles = [
  { id: "principal", stored: "Principal", title: "Principal Dentist" },
  { id: "associate", stored: "Associate", title: "Associate Dentist" },
  {
    id: "practice-manager",
    stored: "Practice Manager",
    title: "Practice Manager",
  },
  { id: "dental-nurse", stored: "Dental Nurse", title: "Dental Nurse" },
] as const;

const capabilityLabels: Record<Capability, string> = {
  "stock.view": "View stock",
  "stock.manage": "Manage stock",
  "receipt.post": "Receive deliveries",
  "purchase.list": "List purchases",
  export: "Export",
  dispense: "Dispense",
  "dispense.undo": "Undo a dispense",
};

export const capabilityInfo: readonly { id: Capability; label: string }[] =
  capabilities.map((id) => ({
    id,
    label: capabilityLabels[id],
  }));

export function roleTitle(role: { id: string; label: string }): string {
  const template = templateRoles.find((item) => item.id === role.id);
  if (template && template.stored === role.label) return template.title;
  return role.label;
}

export function sortRoles(roles: readonly RoleRecord[]): RoleRecord[] {
  const rank = (id: string) => {
    const index = templateRoles.findIndex((item) => item.id === id);
    return index === -1 ? templateRoles.length : index;
  };
  return [...roles].sort(
    (left, right) =>
      rank(left.id) - rank(right.id) || left.label.localeCompare(right.label),
  );
}

export function signedInSeesSettings(roleId: string | null): boolean {
  return roleId !== null && roleId !== "dental-nurse";
}

export function canManageStock(
  session: SessionView,
  roles: readonly RoleRecord[],
): boolean {
  if (session.staff === null) return session.owner;
  const role = roles.find((item) => item.id === session.staff?.roleId);
  return role?.capabilities.includes("stock.manage") ?? false;
}

export function practiceTitle(practice: {
  legalName: string;
  tradingName: string;
}): string {
  const trading = practice.tradingName.trim();
  if (trading !== "") return trading;
  const legal = practice.legalName.trim();
  if (legal !== "") return legal;
  return "Practice";
}

export function roomHeading(word: RoomWord): string {
  if (word === "Surgery") return "Surgeries";
  if (word === "Operatory") return "Operatories";
  return "Chairs";
}

export function supplierHeading(word: SupplierWord): string {
  return word === "Depot" ? "Depots" : "Suppliers";
}

export type PracticeWords = {
  room: string;
  rooms: string;
  lot: string;
  lots: string;
  action: string;
  supplier: string;
  suppliers: string;
};

export function practiceWords(preferences: PracticePreferences): PracticeWords {
  return {
    room: preferences.roomWord,
    rooms: roomHeading(preferences.roomWord),
    lot: preferences.lotWord,
    lots: preferences.lotWord === "Batch" ? "Batches" : "Lots",
    action: preferences.actionWord,
    supplier: preferences.supplierWord,
    suppliers: supplierHeading(preferences.supplierWord),
  };
}
