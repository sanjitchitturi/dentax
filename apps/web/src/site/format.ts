export function formatBasisPoints(basisPoints: number): string {
  const raw = (basisPoints / 100)
    .toFixed(2)
    .replace(/\.00$/, "")
    .replace(/(\.\d)0$/, "$1");
  return `${raw}%`;
}

export function minorUnitDigits(currency: string): number {
  const digits = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
  }).resolvedOptions().maximumFractionDigits;
  return digits ?? 2;
}

export function majorToMinor(major: number, currency: string): number {
  const factor = 10 ** minorUnitDigits(currency);
  return Math.round(major * factor);
}

export function formatMinor(minor: number, currency: string): string {
  const factor = 10 ** minorUnitDigits(currency);
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
  }).format(minor / factor);
}

export function currencyName(currency: string): string {
  return (
    new Intl.DisplayNames("en", { type: "currency" }).of(currency) ?? currency
  );
}

export function joinList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0] ?? ""} and ${items[1] ?? ""}`;
  const tail = items[items.length - 1] ?? "";
  return `${items.slice(0, -1).join(", ")}, and ${tail}`;
}

export function formatInstant(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(value);
  if (!match) return value;
  return `${match[1]} ${match[2]} UTC`;
}

export function formatWindow(remainingMs: number): string {
  const ms = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)}:${seconds.toString().padStart(2, "0")}`;
}
