import { describe, expect, it } from "vitest";
import { eanModuleCandidates } from "./scanline.ts";

const L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const G = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
];
const R = L.map((bits) =>
  [...bits].map((bit) => (bit === "1" ? "0" : "1")).join(""),
);
const PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

function modulesFor(gtin: string): string {
  const first = Number(gtin[0]);
  const parity = PARITY[first] ?? "LLLLLL";
  let bits = "101";
  for (let index = 0; index < 6; index += 1) {
    const digit = Number(gtin[index + 1]);
    const table = parity[index] === "G" ? G : L;
    bits += table[digit] ?? "";
  }
  bits += "01010";
  for (let index = 0; index < 6; index += 1) {
    bits += R[Number(gtin[index + 7])] ?? "";
  }
  return `${bits}101`;
}

function render(
  bits: string,
  moduleWidth: number,
  ink: number,
  paper: number,
): number[] {
  const quiet = moduleWidth * 9;
  const values: number[] = [];
  for (let index = 0; index < quiet; index += 1) values.push(paper);
  for (const bit of bits) {
    const color = bit === "1" ? ink : paper;
    for (let pixel = 0; pixel < moduleWidth; pixel += 1) values.push(color);
  }
  for (let index = 0; index < quiet; index += 1) values.push(paper);
  return values;
}

describe("eanModuleCandidates", () => {
  const bits = modulesFor("4006381333931");

  it("reads a rendered EAN row at more than one module width", () => {
    expect(bits).toHaveLength(95);
    for (const width of [1, 2, 3]) {
      const found = eanModuleCandidates(render(bits, width, 0, 255));
      expect(found.some((row) => row.join("") === bits)).toBe(true);
    }
  });

  it("reads an inverted row and ignores a flat row", () => {
    const inverted = eanModuleCandidates(render(bits, 2, 255, 12));
    expect(inverted.some((row) => row.join("") === bits)).toBe(true);
    expect(eanModuleCandidates(new Array<number>(120).fill(40))).toEqual([]);
  });
});
