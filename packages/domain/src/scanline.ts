const MIN_CONTRAST = 24;
const MAX_CANDIDATES = 24;

/**
 * Find EAN module rows in one grayscale scanline.
 * A 1 is a bar. Candidates still need a decoder and a GTIN check digit.
 */
export function eanModuleCandidates(samples: ArrayLike<number>): number[][] {
  if (samples.length < 95) return [];
  const gray = new Uint8Array(samples.length);
  let min = 255;
  let max = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = clampByte(samples[index] ?? 0);
    gray[index] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (max - min < MIN_CONTRAST) return [];
  const threshold = (min + max) / 2;
  const runs = runsFrom(gray, threshold);
  const found: number[][] = [];
  const seen = new Set<string>();
  for (const barsAreDark of [true, false]) {
    for (
      let start = 0;
      start < runs.length && found.length < MAX_CANDIDATES;
      start += 1
    ) {
      const bits = modulesFrom(runs, start, barsAreDark);
      if (bits === null) continue;
      const key = bits.join("");
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(bits);
    }
  }
  return found;
}

interface Run {
  readonly bar: boolean;
  readonly length: number;
}

function runsFrom(gray: Uint8Array, threshold: number): Run[] {
  const runs: Run[] = [];
  const first = gray[0] ?? 0;
  let dark = first < threshold;
  let length = 0;
  for (const value of gray) {
    const nextDark = value < threshold;
    if (nextDark === dark) {
      length += 1;
      continue;
    }
    runs.push({ bar: dark, length });
    dark = nextDark;
    length = 1;
  }
  if (length > 0) runs.push({ bar: dark, length });
  return runs;
}

function modulesFrom(
  runs: readonly Run[],
  start: number,
  barsAreDark: boolean,
): number[] | null {
  const first = runs[start];
  const second = runs[start + 1];
  const third = runs[start + 2];
  if (first === undefined || second === undefined || third === undefined)
    return null;
  if ((barsAreDark ? first.bar : !first.bar) !== true) return null;
  const moduleWidth = (first.length + second.length + third.length) / 3;
  if (moduleWidth < 1) return null;
  if (
    !similar(first.length, moduleWidth) ||
    !similar(second.length, moduleWidth) ||
    !similar(third.length, moduleWidth)
  ) {
    return null;
  }
  let offset = 0;
  for (let index = 0; index < start; index += 1) {
    offset += runs[index]?.length ?? 0;
  }
  const bits: number[] = [];
  for (let moduleIndex = 0; moduleIndex < 95; moduleIndex += 1) {
    const center = offset + (moduleIndex + 0.5) * moduleWidth;
    const bit = bitAt(runs, center, barsAreDark);
    if (bit === null) return null;
    bits.push(bit);
  }
  if (!guardsHold(bits)) return null;
  return bits;
}

function guardsHold(bits: readonly number[]): boolean {
  if (bits[0] !== 1 || bits[1] !== 0 || bits[2] !== 1) return false;
  if (
    bits[45] !== 0 ||
    bits[46] !== 1 ||
    bits[47] !== 0 ||
    bits[48] !== 1 ||
    bits[49] !== 0
  )
    return false;
  return bits[92] === 1 && bits[93] === 0 && bits[94] === 1;
}

function similar(length: number, moduleWidth: number): boolean {
  return length >= moduleWidth * 0.45 && length <= moduleWidth * 1.8;
}

function bitAt(
  runs: readonly Run[],
  center: number,
  barsAreDark: boolean,
): number | null {
  let cursor = 0;
  for (const run of runs) {
    if (center < cursor + run.length) {
      const isBar = barsAreDark ? run.bar : !run.bar;
      return isBar ? 1 : 0;
    }
    cursor += run.length;
  }
  return null;
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.trunc(value);
  if (rounded < 0) return 0;
  if (rounded > 255) return 255;
  return rounded;
}
