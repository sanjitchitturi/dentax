import { DomainError } from "./errors.ts";
import { bigintToSafeNumber, requireSafeInteger } from "./integers.ts";

/**
 * Round a finite number to an integer.
 * An exact half rounds away from zero, for both signs.
 * Math.round sends -1.5 to -1, so the magnitude is rounded first.
 */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) {
    throw new DomainError("not_finite", "Expected a finite number.");
  }
  const negative = value < 0;
  const roundedMagnitude = Math.round(Math.abs(value));
  const rounded = negative ? -roundedMagnitude : roundedMagnitude;
  if (!Number.isSafeInteger(rounded)) {
    throw new DomainError(
      "unsafe_integer",
      "Rounded amount exceeds the safe integer range.",
    );
  }
  return rounded === 0 ? 0 : rounded;
}

/** Divide and round half away from zero. The quotient is an integer minor-unit amount. */
export function divideRoundHalfAwayFromZero(
  numerator: number,
  denominator: number,
): number {
  return multiplyDivideRoundHalfAwayFromZero(numerator, 1, denominator);
}

/** Compute factorA * factorB / divisor and round half away from zero. */
export function multiplyDivideRoundHalfAwayFromZero(
  factorA: number,
  factorB: number,
  divisor: number,
): number {
  requireSafeInteger(factorA);
  requireSafeInteger(factorB);
  requireSafeInteger(divisor);
  if (divisor === 0) {
    throw new DomainError("division_by_zero", "Cannot divide by zero.");
  }
  const product = BigInt(factorA) * BigInt(factorB);
  const denominator = BigInt(divisor);
  const negative = product < 0n !== denominator < 0n;
  const magnitudeNumerator = product < 0n ? -product : product;
  const magnitudeDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = magnitudeNumerator / magnitudeDenominator;
  const remainder = magnitudeNumerator % magnitudeDenominator;
  const rounded =
    remainder * 2n >= magnitudeDenominator ? quotient + 1n : quotient;
  const signed = negative ? -rounded : rounded;
  return bigintToSafeNumber(signed);
}
