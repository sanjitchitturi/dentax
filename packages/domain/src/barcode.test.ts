import { describe, expect, it } from "vitest";
import { ean13CheckDigit, normalizeGtin } from "./barcode.ts";

describe("barcode", () => {
  it("validates the EAN-13 check digit on synthetic digit strings", () => {
    expect(ean13CheckDigit("000000000000")).toBe(0);
    expect(ean13CheckDigit("111111111111")).toBe(6);
    expect(ean13CheckDigit("200000000000")).toBe(8);
    expect(ean13CheckDigit("020000000000")).toBe(4);

    expect(normalizeGtin("0000000000000")).toEqual({
      ok: true,
      value: "0000000000000",
    });
    expect(normalizeGtin(" 1111111111116 ")).toEqual({
      ok: true,
      value: "1111111111116",
    });
    expect(normalizeGtin("2000000000008")).toEqual({
      ok: true,
      value: "2000000000008",
    });
    expect(normalizeGtin("0200000000004")).toEqual({
      ok: true,
      value: "0200000000004",
    });
  });

  it("turns a leading-zero GTIN-14 into GTIN-13 and rejects a bad check digit", () => {
    expect(normalizeGtin("01111111111116")).toEqual({
      ok: true,
      value: "1111111111116",
    });
    expect(normalizeGtin("00000000000000")).toEqual({
      ok: true,
      value: "0000000000000",
    });
    expect(normalizeGtin("1111111111110")).toEqual({
      ok: false,
      code: "check_digit",
    });
    expect(normalizeGtin("01111111111110")).toEqual({
      ok: false,
      code: "check_digit",
    });
    expect(normalizeGtin("11111111111116")).toEqual({
      ok: false,
      code: "invalid_length",
    });
    expect(normalizeGtin("12345")).toEqual({
      ok: false,
      code: "invalid_length",
    });
    expect(normalizeGtin("111111111111X")).toEqual({
      ok: false,
      code: "invalid_characters",
    });
    expect(normalizeGtin("")).toEqual({
      ok: false,
      code: "invalid_characters",
    });
  });
});
