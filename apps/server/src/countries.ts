import { DEFAULT_BILL_TOLERANCE_MINOR } from "@dentax/domain";

const CURRENCIES: Record<string, { currency: string; exponent: number }> = {
  AE: { currency: "AED", exponent: 2 },
  BH: { currency: "BHD", exponent: 3 },
  DE: { currency: "EUR", exponent: 2 },
  FR: { currency: "EUR", exponent: 2 },
  GB: { currency: "GBP", exponent: 2 },
  IE: { currency: "EUR", exponent: 2 },
  IN: { currency: "INR", exponent: 2 },
  KW: { currency: "KWD", exponent: 3 },
  OM: { currency: "OMR", exponent: 3 },
  QA: { currency: "QAR", exponent: 2 },
  SA: { currency: "SAR", exponent: 2 },
  US: { currency: "USD", exponent: 2 },
};

export interface CountryChoice {
  readonly code: string;
  readonly currency: string;
  readonly minorUnitExponent: number;
}

export function canonicalCountry(country: string): string {
  const upper = country.trim().toUpperCase();
  return upper === "UK" ? "GB" : upper;
}

export function countryChoices(): CountryChoice[] {
  return Object.entries(CURRENCIES)
    .map(([code, value]) => ({
      code,
      currency: value.currency,
      minorUnitExponent: value.exponent,
    }))
    .sort((left, right) => compareCode(left.code, right.code));
}

/** Preset countries fill currency. Any other country needs a currency in the request. */
export function resolveCurrency(
  country: string,
  requested: string | undefined,
): { currency: string; exponent: number } | "required" | "mismatch" {
  const known = CURRENCIES[country];
  if (known) {
    if (requested !== undefined && requested !== known.currency) {
      return "mismatch";
    }
    return known;
  }
  if (requested === undefined) {
    return "required";
  }
  return { currency: requested, exponent: 2 };
}

/** 0.05 in major units, using the domain default of 5 minor units for a two-decimal currency. */
export function defaultBillTolerance(exponent: number): number {
  if (exponent <= 2) {
    return DEFAULT_BILL_TOLERANCE_MINOR;
  }
  return DEFAULT_BILL_TOLERANCE_MINOR * 10 ** (exponent - 2);
}

function compareCode(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}
