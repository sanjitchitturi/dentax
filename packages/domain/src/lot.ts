import { DomainError } from "./errors.ts";
import { requireNonNegativeInteger } from "./integers.ts";

export interface StockLot {
  readonly id: string;
  readonly material: string;
  readonly lotCode: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly clinicalUnits: number;
  readonly expiryDate: string;
  readonly receivedAt: string;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_INSTANT =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

export function parseIsoDate(value: string): string {
  const match = ISO_DATE.exec(value);
  if (!match) {
    throw new DomainError("bad_date", "Expected a YYYY-MM-DD date.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new DomainError("bad_date", "Expected a real calendar date.");
  }
  return value;
}

export function parseInstantMs(value: string): number {
  const match = ISO_INSTANT.exec(value);
  if (!match) {
    throw new DomainError("bad_instant", "Expected a UTC timestamp.");
  }
  const date = match[1];
  const hour = match[2];
  const minute = match[3];
  const second = match[4];
  const fraction = match[5];
  if (
    date === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    throw new DomainError("bad_instant", "Expected a UTC timestamp.");
  }
  parseIsoDate(date);
  const hourNumber = Number(hour);
  const minuteNumber = Number(minute);
  const secondNumber = Number(second);
  if (hourNumber > 23 || minuteNumber > 59 || secondNumber > 59) {
    throw new DomainError("bad_instant", "Expected a real UTC timestamp.");
  }
  const milliseconds = (fraction ?? "").padEnd(3, "0");
  const parsed = Date.parse(
    `${date}T${hour}:${minute}:${second}.${milliseconds}Z`,
  );
  if (Number.isNaN(parsed)) {
    throw new DomainError("bad_instant", "Expected a real UTC timestamp.");
  }
  return parsed;
}

export function assertStockLot(lot: StockLot): void {
  requireLabel(lot.id, "Lot id");
  requireLabel(lot.material, "Material");
  requireLabel(lot.lotCode, "Lot code");
  requireLabel(lot.practiceId, "Practice id");
  requireLabel(lot.roomId, "Room id");
  requireNonNegativeInteger(lot.clinicalUnits);
  parseIsoDate(lot.expiryDate);
  parseInstantMs(lot.receivedAt);
}

export function requireLabel(value: string, name: string): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    throw new DomainError("bad_label", `${name} is required.`);
  }
  return trimmed;
}
