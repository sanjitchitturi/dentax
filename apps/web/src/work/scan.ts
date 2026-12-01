const FAST_GAP_MS = 50;

/** A scanner's digits arrive closer together than a person typing a name. */
export function isFastDigitRun(
  value: string,
  stamps: readonly number[],
): boolean {
  if (!/^\d{8,14}$/.test(value)) return false;
  if (stamps.length < value.length) return false;
  const used = stamps.slice(-value.length);
  for (let index = 1; index < used.length; index += 1) {
    const previous = used[index - 1];
    const current = used[index];
    if (previous === undefined || current === undefined) return false;
    if (current - previous > FAST_GAP_MS) return false;
  }
  return used.length > 1;
}
