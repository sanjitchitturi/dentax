import { readFileSync } from "node:fs";
import { normalizeGtin } from "@dentax/domain";
import { describe, expect, it } from "vitest";

const KNOWN_BITS =
  "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101";

interface WasmMemory {
  buffer: ArrayBuffer;
}

interface WasmExports {
  memory: WasmMemory;
  decode: (pointer: number, length: number) => number;
}

describe("ean wasm decoder", () => {
  it("decodes a known GTIN and rejects a short buffer", async () => {
    const bytes = readFileSync(
      new URL("../../web/src/work/ean13.wasm", import.meta.url),
    );
    const wasm = (
      globalThis as {
        WebAssembly?: {
          instantiate: (
            bytes: Uint8Array,
          ) => Promise<{ instance: { exports: WasmExports } }>;
        };
      }
    ).WebAssembly;
    if (wasm === undefined) throw new Error("wasm is missing");
    const { instance } = await wasm.instantiate(bytes);
    const memory = instance.exports.memory;
    const decode = instance.exports.decode;
    if (typeof decode !== "function" || memory.buffer.byteLength < 1200) {
      throw new Error("wasm exports are missing");
    }
    expect(readDigits(memory, decode, KNOWN_BITS)).toBe("4006381333931");
    const checked = normalizeGtin("4006381333931");
    expect(checked.ok).toBe(true);

    const inverted = [...KNOWN_BITS]
      .map((bit) => (bit === "1" ? "0" : "1"))
      .join("");
    expect(readDigits(memory, decode, inverted)).toBe("4006381333931");
    expect(decode(512, 12)).toBe(0);
  });
});

function readDigits(
  memory: WasmMemory,
  decode: (pointer: number, length: number) => number,
  bits: string,
): string | null {
  const view = new Uint8Array(memory.buffer);
  for (let index = 0; index < bits.length; index += 1) {
    view[512 + index] = bits[index] === "1" ? 1 : 0;
  }
  const pointer = decode(512, bits.length);
  if (pointer === 0) return null;
  return new TextDecoder().decode(new Uint8Array(memory.buffer, pointer, 13));
}
