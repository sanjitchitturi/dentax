import { DomainError } from "./errors.ts";
import { requireSafeInteger } from "./integers.ts";
import { multiplyDivideRoundHalfAwayFromZero } from "./money.ts";
import { err, ok, type Result } from "./result.ts";

export const materialCategories = ["medicine", "standard"] as const;

export type MaterialCategory = (typeof materialCategories)[number];

export type TaxComponentCode = "VAT" | "sales_tax";

export interface TaxPresetRow {
  readonly id: string;
  readonly country: string;
  readonly category: MaterialCategory;
  readonly label: string;
  readonly basisPoints: number;
  readonly component: TaxComponentCode;
}

export interface TaxRate {
  readonly code: string;
  readonly numerator: number;
  readonly denominator: number;
}

export interface PricedComponent {
  readonly code: string;
  readonly numerator: number;
  readonly denominator: number;
  readonly minor: number;
}

export interface PricedLine {
  readonly category: MaterialCategory;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly totalMinor: number;
  readonly components: readonly PricedComponent[];
}

export interface BillComparison {
  readonly computedMinor: number;
  readonly printedMinor: number;
  readonly toleranceMinor: number;
  readonly absoluteGapMinor: number;
  readonly insideTolerance: boolean;
}

/**
 * Practice default of 5 minor units. Callers pass a tolerance into assessBill.
 * This constant is not applied unless the caller passes it.
 */
export const DEFAULT_BILL_TOLERANCE_MINOR = 5;

interface PresetSeed {
  readonly country: string;
  readonly medicineBasisPoints: number;
  readonly medicineLabel: string;
  readonly standardBasisPoints: number;
  readonly standardLabel: string;
  readonly component: TaxComponentCode;
}

/**
 * Statutory standard rates as editable rows.
 * There is no EU-wide rate: Ireland, France, and Germany each keep their own.
 * The UK medicine row is local anaesthetics at 0%. The UK standard row is sundries at 20%.
 * Where this table has no separate medicine rate, the medicine row starts at that
 * country's statutory standard rate so the practice can edit the category.
 * India is omitted because the caller chooses the GST slab on the line.
 * United States rows stay at 0 until the caller supplies a state rate.
 */
const presetSeeds: readonly PresetSeed[] = [
  {
    country: "GB",
    medicineBasisPoints: 0,
    medicineLabel: "Local anaesthetics",
    standardBasisPoints: 2000,
    standardLabel: "Sundries",
    component: "VAT",
  },
  {
    country: "IE",
    medicineBasisPoints: 2300,
    medicineLabel: "Medicine",
    standardBasisPoints: 2300,
    standardLabel: "Standard VAT",
    component: "VAT",
  },
  {
    country: "FR",
    medicineBasisPoints: 2000,
    medicineLabel: "Medicine",
    standardBasisPoints: 2000,
    standardLabel: "Standard VAT",
    component: "VAT",
  },
  {
    country: "DE",
    medicineBasisPoints: 1900,
    medicineLabel: "Medicine",
    standardBasisPoints: 1900,
    standardLabel: "Standard VAT",
    component: "VAT",
  },
  {
    country: "AE",
    medicineBasisPoints: 500,
    medicineLabel: "Medicine",
    standardBasisPoints: 500,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "SA",
    medicineBasisPoints: 1500,
    medicineLabel: "Medicine",
    standardBasisPoints: 1500,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "BH",
    medicineBasisPoints: 1000,
    medicineLabel: "Medicine",
    standardBasisPoints: 1000,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "OM",
    medicineBasisPoints: 500,
    medicineLabel: "Medicine",
    standardBasisPoints: 500,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "QA",
    medicineBasisPoints: 0,
    medicineLabel: "Medicine",
    standardBasisPoints: 0,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "KW",
    medicineBasisPoints: 0,
    medicineLabel: "Medicine",
    standardBasisPoints: 0,
    standardLabel: "VAT",
    component: "VAT",
  },
  {
    country: "US",
    medicineBasisPoints: 0,
    medicineLabel: "Medicine",
    standardBasisPoints: 0,
    standardLabel: "Sales tax",
    component: "sales_tax",
  },
];

const presetRows: readonly TaxPresetRow[] = presetSeeds.flatMap((seed) => [
  {
    id: `${seed.country}-medicine`,
    country: seed.country,
    category: "medicine" as const,
    label: seed.medicineLabel,
    basisPoints: seed.medicineBasisPoints,
    component: seed.component,
  },
  {
    id: `${seed.country}-standard`,
    country: seed.country,
    category: "standard" as const,
    label: seed.standardLabel,
    basisPoints: seed.standardBasisPoints,
    component: seed.component,
  },
]);

export function listTaxPresetRows(): TaxPresetRow[] {
  return presetRows.map((row) => ({ ...row }));
}

export function replaceBasisPoints(
  rows: readonly TaxPresetRow[],
  id: string,
  basisPoints: number,
): TaxPresetRow[] {
  requireBasisPoints(basisPoints);
  let found = false;
  const next = rows.map((row) => {
    if (row.id !== id) {
      return { ...row };
    }
    found = true;
    return { ...row, basisPoints };
  });
  if (!found) {
    throw new DomainError("unknown_rate", `No tax row ${id}.`);
  }
  return next;
}

/** Sets both United States category rows to a caller-supplied state rate. */
export function supplyUsStateRate(
  rows: readonly TaxPresetRow[],
  basisPoints: number,
): TaxPresetRow[] {
  requireBasisPoints(basisPoints);
  let touched = 0;
  const next = rows.map((row) => {
    if (row.country !== "US") {
      return { ...row };
    }
    touched += 1;
    return { ...row, basisPoints };
  });
  if (touched === 0) {
    throw new DomainError(
      "missing_us_rows",
      "US preset rows are not in this set.",
    );
  }
  return next;
}

export function rateFromBasisPoints(
  code: string,
  basisPoints: number,
): TaxRate {
  requireLabelCode(code);
  requireBasisPoints(basisPoints);
  return { code, numerator: basisPoints, denominator: 10_000 };
}

export function priceLine(input: {
  category: MaterialCategory;
  quantityNumerator: number;
  quantityDenominator: number;
  unitPriceMinor: number;
  rates: readonly TaxRate[];
}): PricedLine {
  requireSafeInteger(input.quantityNumerator);
  requirePositiveDivisor(input.quantityDenominator);
  requireSafeInteger(input.unitPriceMinor);
  const netMinor = multiplyDivideRoundHalfAwayFromZero(
    input.quantityNumerator,
    input.unitPriceMinor,
    input.quantityDenominator,
  );
  const components: PricedComponent[] = input.rates.map((rate) => {
    requireLabelCode(rate.code);
    requireSafeInteger(rate.numerator);
    if (rate.numerator < 0) {
      throw new DomainError("bad_rate", "A tax rate cannot be negative.");
    }
    requirePositiveDivisor(rate.denominator);
    return {
      code: rate.code,
      numerator: rate.numerator,
      denominator: rate.denominator,
      minor: multiplyDivideRoundHalfAwayFromZero(
        netMinor,
        rate.numerator,
        rate.denominator,
      ),
    };
  });
  let taxMinor = 0;
  for (const component of components) {
    taxMinor += component.minor;
    if (!Number.isSafeInteger(taxMinor)) {
      throw new DomainError(
        "unsafe_integer",
        "Tax exceeds the safe integer range.",
      );
    }
  }
  const totalMinor = netMinor + taxMinor;
  if (!Number.isSafeInteger(totalMinor)) {
    throw new DomainError(
      "unsafe_integer",
      "Line total exceeds the safe integer range.",
    );
  }
  return {
    category: input.category,
    netMinor,
    taxMinor,
    totalMinor,
    components,
  };
}

export function pricePresetLine(input: {
  rows: readonly TaxPresetRow[];
  country: string;
  category: MaterialCategory;
  quantityNumerator: number;
  quantityDenominator: number;
  unitPriceMinor: number;
  usStateRateBps: number | null;
}): Result<PricedLine, "no_rate"> {
  const country = input.country.trim().toUpperCase();
  const matches = input.rows.filter(
    (row) =>
      row.country.trim().toUpperCase() === country &&
      row.category === input.category,
  );
  const row = matches[0];
  if (row === undefined || matches.length !== 1) {
    return err("no_rate");
  }
  let basisPoints = row.basisPoints;
  if (country === "US" && input.usStateRateBps !== null) {
    requireBasisPoints(input.usStateRateBps);
    basisPoints = input.usStateRateBps;
  }
  return ok(
    priceLine({
      category: input.category,
      quantityNumerator: input.quantityNumerator,
      quantityDenominator: input.quantityDenominator,
      unitPriceMinor: input.unitPriceMinor,
      rates: [rateFromBasisPoints(row.component, basisPoints)],
    }),
  );
}

export interface IndiaPricing {
  readonly intraState: boolean;
  readonly line: PricedLine;
}

export function priceIndiaLine(input: {
  category: MaterialCategory;
  quantityNumerator: number;
  quantityDenominator: number;
  unitPriceMinor: number;
  slabBasisPoints: number;
  supplierState: string;
  practiceState: string;
}): Result<IndiaPricing, "state_required" | "slab_invalid"> {
  if (
    !Number.isSafeInteger(input.slabBasisPoints) ||
    input.slabBasisPoints < 0
  ) {
    return err("slab_invalid");
  }
  const supplierState = normalizeState(input.supplierState);
  const practiceState = normalizeState(input.practiceState);
  if (supplierState === "" || practiceState === "") {
    return err("state_required");
  }
  const intraState = supplierState === practiceState;
  const rates: TaxRate[] = intraState
    ? [
        { code: "CGST", numerator: input.slabBasisPoints, denominator: 20_000 },
        { code: "SGST", numerator: input.slabBasisPoints, denominator: 20_000 },
      ]
    : [{ code: "IGST", numerator: input.slabBasisPoints, denominator: 10_000 }];
  const line = priceLine({
    category: input.category,
    quantityNumerator: input.quantityNumerator,
    quantityDenominator: input.quantityDenominator,
    unitPriceMinor: input.unitPriceMinor,
    rates,
  });
  return ok({ intraState, line });
}

export function assessBill(input: {
  lineTotalsMinor: readonly number[];
  printedMinor: number;
  toleranceMinor: number;
}): BillComparison {
  let computedMinor = 0;
  for (const total of input.lineTotalsMinor) {
    requireSafeInteger(total);
    computedMinor += total;
    if (!Number.isSafeInteger(computedMinor)) {
      throw new DomainError(
        "unsafe_integer",
        "Bill total exceeds the safe integer range.",
      );
    }
  }
  requireSafeInteger(input.printedMinor);
  requireSafeInteger(input.toleranceMinor);
  if (input.toleranceMinor < 0) {
    throw new DomainError("bad_tolerance", "Tolerance cannot be negative.");
  }
  const gap = computedMinor - input.printedMinor;
  const absoluteGapMinor = gap < 0 ? -gap : gap;
  return {
    computedMinor,
    printedMinor: input.printedMinor,
    toleranceMinor: input.toleranceMinor,
    absoluteGapMinor,
    insideTolerance: absoluteGapMinor <= input.toleranceMinor,
  };
}

function requireBasisPoints(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError(
      "bad_rate",
      "A tax rate must be a non-negative integer in basis points.",
    );
  }
}

function requirePositiveDivisor(value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new DomainError(
      "bad_divisor",
      "Expected a positive integer divisor.",
    );
  }
}

function requireLabelCode(value: string): void {
  if (value.trim() === "") {
    throw new DomainError("bad_rate", "A tax component code is required.");
  }
}

function normalizeState(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
