export function parseMajor(value: string, exponent: number): number | null {
  const trimmed = value.trim();
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 6) return null;
  if (exponent === 0) {
    if (!/^\d+$/.test(trimmed)) return null;
    const minor = Number(trimmed);
    return Number.isSafeInteger(minor) ? minor : null;
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (match === null) return null;
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  if (fraction.length > exponent) return null;
  const minorText = `${whole}${fraction.padEnd(exponent, "0")}`;
  if (minorText.length > 15) return null;
  const minor = Number(minorText);
  return Number.isSafeInteger(minor) ? minor : null;
}
