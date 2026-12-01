import { describe, expect, it } from "vitest";
import { DomainError } from "./errors.ts";
import {
  divideRoundHalfAwayFromZero,
  multiplyDivideRoundHalfAwayFromZero,
  roundHalfAwayFromZero,
} from "./money.ts";

describe("money", () => {
  it("rounds an exact half minor unit away from zero for both signs", () => {
    expect(roundHalfAwayFromZero(0)).toBe(0);
    expect(roundHalfAwayFromZero(0.5)).toBe(1);
    expect(roundHalfAwayFromZero(-0.5)).toBe(-1);
    expect(roundHalfAwayFromZero(1.5)).toBe(2);
    expect(roundHalfAwayFromZero(-1.5)).toBe(-2);
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(1.25)).toBe(1);
    expect(roundHalfAwayFromZero(-1.25)).toBe(-1);
    expect(roundHalfAwayFromZero(1.75)).toBe(2);
    expect(roundHalfAwayFromZero(-1.75)).toBe(-2);
    expect(roundHalfAwayFromZero(4)).toBe(4);
    expect(roundHalfAwayFromZero(-4)).toBe(-4);
  });

  it("rounds an exact half from an integer ratio away from zero", () => {
    expect(divideRoundHalfAwayFromZero(1, 2)).toBe(1);
    expect(divideRoundHalfAwayFromZero(-1, 2)).toBe(-1);
    expect(divideRoundHalfAwayFromZero(5, 2)).toBe(3);
    expect(divideRoundHalfAwayFromZero(-5, 2)).toBe(-3);
    expect(divideRoundHalfAwayFromZero(5, -2)).toBe(-3);
    expect(divideRoundHalfAwayFromZero(-5, -2)).toBe(3);
    expect(divideRoundHalfAwayFromZero(1, 3)).toBe(0);
    expect(divideRoundHalfAwayFromZero(-1, 3)).toBe(0);
    expect(divideRoundHalfAwayFromZero(2, 3)).toBe(1);
    expect(divideRoundHalfAwayFromZero(-2, 3)).toBe(-1);
    expect(divideRoundHalfAwayFromZero(4, 2)).toBe(2);
    expect(divideRoundHalfAwayFromZero(0, 5)).toBe(0);
    expect(multiplyDivideRoundHalfAwayFromZero(-3, 1, 2)).toBe(-2);
    expect(multiplyDivideRoundHalfAwayFromZero(3, 2000, 10_000)).toBe(1);
  });

  it("rejects a non-finite amount and division by zero", () => {
    expect(() => roundHalfAwayFromZero(Number.POSITIVE_INFINITY)).toThrow(
      DomainError,
    );
    expect(() => roundHalfAwayFromZero(Number.NaN)).toThrow(DomainError);
    expect(() => divideRoundHalfAwayFromZero(1, 0)).toThrow(DomainError);
  });
});
