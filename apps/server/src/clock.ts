export const SESSION_MS = 12 * 60 * 60 * 1000;
export const OWNER_ELEVATION_MS = 30 * 60 * 1000;
export const PIN_ATTEMPT_LIMIT = 5;

/** UTC timestamp accepted by the domain instant parser. */
export function instant(date: Date): string {
  return date.toISOString();
}

/** UTC civil date. Callers may send a practice-local date instead. */
export function civilDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addMs(date: Date, milliseconds: number): string {
  return new Date(date.getTime() + milliseconds).toISOString();
}

export function isAfterInstant(value: string, now: Date): boolean {
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed) && parsed > now.getTime();
}
