import { capabilities, type Capability } from "@dentax/domain";
import { ApiError } from "./api";

export type PracticePublic = {
  id: string;
  code: string;
  country: string;
  currency: string;
  minorUnitExponent: number;
  billToleranceMinor: number;
  legalName: string;
  tradingName: string;
  documentAddress: string;
  state: string;
};

export type SessionPractice = {
  id: string;
  code: string;
  country: string;
  currency: string;
};

export type StaffPublic = {
  id: string;
  label: string;
  roleId: string;
  roleLabel: string;
  locked: boolean;
};

export type SessionView = {
  deviceTrusted: true;
  owner: boolean;
  staff: StaffPublic | null;
  practice: SessionPractice;
};

export type RoleRecord = {
  id: string;
  label: string;
  capabilities: Capability[];
};

export type TaxRateRecord = {
  id: string;
  country: string;
  category: "medicine" | "standard";
  label: string;
  basisPoints: number;
  component: "VAT" | "sales_tax";
};

export type RoomRecord = {
  id: string;
  name: string;
};

export type SupplierRecord = {
  id: string;
  name: string;
  currency: string;
  defaultTaxCategory: string | null;
};

export type PracticePatch = {
  legalName?: string;
  tradingName?: string;
  documentAddress?: string;
  state?: string;
  country?: string;
  currency?: string;
  minorUnitExponent?: number;
  billToleranceMinor?: number;
};

export function parseSessionPayload(payload: unknown): SessionView {
  const body = record(payload, "session");
  const session = record(body.session, "session");
  const practice = record(session.practice, "session");
  return {
    deviceTrusted: true,
    owner: bool(session.owner, "session"),
    staff: session.staff === null ? null : parseStaff(session.staff),
    practice: {
      id: text(practice.id, "session"),
      code: text(practice.code, "session"),
      country: text(practice.country, "session"),
      currency: text(practice.currency, "session"),
    },
  };
}

export function parsePracticePayload(payload: unknown): PracticePublic {
  const body = record(payload, "practice");
  return parsePractice(body.practice);
}

export function parseStaffList(payload: unknown): StaffPublic[] {
  const body = record(payload, "staff");
  return arrayOf(body.staff, "staff").map(parseStaff);
}

export function parseStaffPayload(payload: unknown): StaffPublic {
  const body = record(payload, "staff");
  return parseStaff(body.staff);
}

export function parseRoles(payload: unknown): RoleRecord[] {
  const body = record(payload, "roles");
  return arrayOf(body.roles, "roles").map(parseRole);
}

export function parseRolePayload(payload: unknown): RoleRecord {
  const body = record(payload, "role");
  return parseRole(body.role);
}

export function parseTaxRates(payload: unknown): TaxRateRecord[] {
  const body = record(payload, "tax");
  return arrayOf(body.taxRates, "tax").map(parseTaxRate);
}

export function parseRooms(payload: unknown): RoomRecord[] {
  const body = record(payload, "rooms");
  return arrayOf(body.rooms, "rooms").map(parseRoom);
}

export function parseRoomPayload(payload: unknown): RoomRecord {
  const body = record(payload, "room");
  return parseRoom(body.room);
}

export function parseSuppliers(payload: unknown): SupplierRecord[] {
  const body = record(payload, "suppliers");
  return arrayOf(body.suppliers, "suppliers").map(parseSupplier);
}

export function parseSupplierPayload(payload: unknown): SupplierRecord {
  const body = record(payload, "supplier");
  return parseSupplier(body.supplier);
}

export function parseCatalogCount(payload: unknown): number {
  const body = record(payload, "catalog");
  return arrayOf(body.items, "catalog").length;
}

function parsePractice(value: unknown): PracticePublic {
  const practice = record(value, "practice");
  return {
    id: text(practice.id, "practice"),
    code: text(practice.code, "practice"),
    country: text(practice.country, "practice"),
    currency: text(practice.currency, "practice"),
    minorUnitExponent: integer(practice.minorUnitExponent, "practice"),
    billToleranceMinor: integer(practice.billToleranceMinor, "practice"),
    legalName: text(practice.legalName, "practice"),
    tradingName: text(practice.tradingName, "practice"),
    documentAddress: text(practice.documentAddress, "practice"),
    state: text(practice.state, "practice"),
  };
}

function parseStaff(value: unknown): StaffPublic {
  const staff = record(value, "staff");
  return {
    id: text(staff.id, "staff"),
    label: text(staff.label, "staff"),
    roleId: text(staff.roleId, "staff"),
    roleLabel: text(staff.roleLabel, "staff"),
    locked: bool(staff.locked, "staff"),
  };
}

function parseRole(value: unknown): RoleRecord {
  const role = record(value, "role");
  const raw = arrayOf(role.capabilities, "role");
  const selected = raw.filter(
    (item): item is Capability =>
      typeof item === "string" && isCapability(item),
  );
  return {
    id: text(role.id, "role"),
    label: text(role.label, "role"),
    capabilities: capabilities.filter((item) => selected.includes(item)),
  };
}

function parseTaxRate(value: unknown): TaxRateRecord {
  const rate = record(value, "tax");
  const category = text(rate.category, "tax");
  const component = text(rate.component, "tax");
  if (category !== "medicine" && category !== "standard") {
    throw new ApiError(
      500,
      "bad_response",
      "The tax response was not recognized.",
    );
  }
  if (component !== "VAT" && component !== "sales_tax") {
    throw new ApiError(
      500,
      "bad_response",
      "The tax response was not recognized.",
    );
  }
  return {
    id: text(rate.id, "tax"),
    country: text(rate.country, "tax"),
    category,
    label: text(rate.label, "tax"),
    basisPoints: integer(rate.basisPoints, "tax"),
    component,
  };
}

function parseRoom(value: unknown): RoomRecord {
  const room = record(value, "room");
  return { id: text(room.id, "room"), name: text(room.name, "room") };
}

function parseSupplier(value: unknown): SupplierRecord {
  const supplier = record(value, "supplier");
  const category = supplier.defaultTaxCategory;
  return {
    id: text(supplier.id, "supplier"),
    name: text(supplier.name, "supplier"),
    currency: text(supplier.currency, "supplier"),
    defaultTaxCategory: category === null ? null : text(category, "supplier"),
  };
}

function isCapability(value: string): value is Capability {
  return (capabilities as readonly string[]).includes(value);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value as Record<string, unknown>;
}

function arrayOf(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value;
}

function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ApiError(
      500,
      "bad_response",
      `The ${label} response was not recognized.`,
    );
  }
  return value;
}
