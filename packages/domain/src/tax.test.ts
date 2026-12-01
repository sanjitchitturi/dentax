import { describe, expect, it } from "vitest";
import { DomainError } from "./errors.ts";
import {
  DEFAULT_BILL_TOLERANCE_MINOR,
  assessBill,
  listTaxPresetRows,
  priceIndiaLine,
  priceLine,
  pricePresetLine,
  replaceBasisPoints,
  supplyUsStateRate,
  type PricedLine,
  type TaxPresetRow,
} from "./tax.ts";
import type { Result } from "./result.ts";

function unwrap<T>(result: Result<T, string>): T {
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result.value;
}

function presetLine(
  rows: readonly TaxPresetRow[],
  country: string,
  category: "medicine" | "standard",
  unitPriceMinor = 100,
): PricedLine {
  return unwrap(
    pricePresetLine({
      rows,
      country,
      category,
      quantityNumerator: 1,
      quantityDenominator: 1,
      unitPriceMinor,
      usStateRateBps: null,
    }),
  );
}

describe("tax presets", () => {
  it("uses each country's statutory standard rate and does not invent an EU rate", () => {
    const rows = listTaxPresetRows();
    expect(rows.map((row) => row.country)).not.toContain("EU");
    expect(rows.map((row) => row.country)).not.toContain("IN");
    expect(new Set(rows.map((row) => row.country))).toEqual(
      new Set([
        "GB",
        "IE",
        "FR",
        "DE",
        "AE",
        "SA",
        "BH",
        "OM",
        "QA",
        "KW",
        "US",
      ]),
    );

    const standard = (country: string) =>
      rows.find(
        (row) => row.country === country && row.category === "standard",
      );
    expect(standard("GB")).toMatchObject({
      basisPoints: 2000,
      label: "Sundries",
      component: "VAT",
    });
    expect(standard("IE")).toMatchObject({
      basisPoints: 2300,
      label: "Standard VAT",
    });
    expect(standard("FR")).toMatchObject({
      basisPoints: 2000,
      label: "Standard VAT",
    });
    expect(standard("DE")).toMatchObject({
      basisPoints: 1900,
      label: "Standard VAT",
    });
    expect(standard("AE")).toMatchObject({ basisPoints: 500, label: "VAT" });
    expect(standard("SA")).toMatchObject({ basisPoints: 1500, label: "VAT" });
    expect(standard("BH")).toMatchObject({ basisPoints: 1000, label: "VAT" });
    expect(standard("OM")).toMatchObject({ basisPoints: 500, label: "VAT" });
    expect(standard("QA")).toMatchObject({ basisPoints: 0, label: "VAT" });
    expect(standard("KW")).toMatchObject({ basisPoints: 0, label: "VAT" });
    expect(standard("US")).toMatchObject({
      basisPoints: 0,
      label: "Sales tax",
      component: "sales_tax",
    });
    expect(rows.find((row) => row.id === "GB-medicine")).toMatchObject({
      category: "medicine",
      basisPoints: 0,
      label: "Local anaesthetics",
    });

    const onHundred = (country: string, category: "medicine" | "standard") =>
      presetLine(rows, country, category).taxMinor;
    expect(onHundred("IE", "standard")).toBe(23);
    expect(onHundred("FR", "standard")).toBe(20);
    expect(onHundred("DE", "standard")).toBe(19);
    expect(onHundred("AE", "standard")).toBe(5);
    expect(onHundred("SA", "standard")).toBe(15);
    expect(onHundred("BH", "standard")).toBe(10);
    expect(onHundred("OM", "standard")).toBe(5);
    expect(onHundred("QA", "standard")).toBe(0);
    expect(onHundred("KW", "standard")).toBe(0);
    expect(onHundred("US", "standard")).toBe(0);
    expect(onHundred("US", "medicine")).toBe(0);
    expect(
      pricePresetLine({
        rows,
        country: "EU",
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        usStateRateBps: null,
      }),
    ).toEqual({ ok: false, code: "no_rate" });
    expect(
      pricePresetLine({
        rows,
        country: "IN",
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        usStateRateBps: null,
      }),
    ).toEqual({ ok: false, code: "no_rate" });
  });

  it("keeps medicine and standard as separate editable rows", () => {
    const rows = listTaxPresetRows();
    expect(presetLine(rows, "GB", "medicine", 200)).toMatchObject({
      category: "medicine",
      netMinor: 200,
      taxMinor: 0,
      totalMinor: 200,
    });
    expect(presetLine(rows, "GB", "standard", 50)).toMatchObject({
      category: "standard",
      netMinor: 50,
      taxMinor: 10,
      totalMinor: 60,
    });

    const edited = replaceBasisPoints(rows, "GB-standard", 0);
    expect(presetLine(edited, "gb", "standard", 50).taxMinor).toBe(0);
    expect(rows.find((row) => row.id === "GB-standard")?.basisPoints).toBe(
      2000,
    );
    expect(
      listTaxPresetRows().find((row) => row.id === "GB-standard")?.basisPoints,
    ).toBe(2000);

    const ireland = replaceBasisPoints(rows, "IE-medicine", 0);
    expect(presetLine(ireland, "IE", "medicine")).toMatchObject({
      taxMinor: 0,
    });
    expect(presetLine(ireland, "IE", "standard")).toMatchObject({
      taxMinor: 23,
    });
  });

  it("leaves US tax at zero until the caller supplies a state rate", () => {
    const rows = listTaxPresetRows();
    const suppliedOnTheCall = unwrap(
      pricePresetLine({
        rows,
        country: "US",
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 5,
        usStateRateBps: 1000,
      }),
    );
    expect(suppliedOnTheCall).toMatchObject({
      category: "standard",
      netMinor: 5,
      taxMinor: 1,
      totalMinor: 6,
    });
    expect(rows.find((row) => row.country === "US")?.basisPoints).toBe(0);

    const suppliedOnTheRows = supplyUsStateRate(rows, 1000);
    expect(presetLine(suppliedOnTheRows, "US", "medicine", 5).taxMinor).toBe(1);
    expect(presetLine(suppliedOnTheRows, "GB", "standard", 50).taxMinor).toBe(
      10,
    );
    expect(
      suppliedOnTheRows.find((row) => row.id === "GB-standard")?.basisPoints,
    ).toBe(2000);

    const medicineOnly = replaceBasisPoints(
      suppliedOnTheRows,
      "US-medicine",
      0,
    );
    expect(presetLine(medicineOnly, "US", "medicine", 5)).toMatchObject({
      taxMinor: 0,
    });
    expect(presetLine(medicineOnly, "US", "standard", 5)).toMatchObject({
      taxMinor: 1,
    });

    const ignoredOnUk = unwrap(
      pricePresetLine({
        rows,
        country: "GB",
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 50,
        usStateRateBps: 1000,
      }),
    );
    expect(ignoredOnUk.taxMinor).toBe(10);
  });
});

describe("tax rounding", () => {
  it("rounds the line net, then the tax on that net, and sums them", () => {
    const positive = priceLine({
      category: "standard",
      quantityNumerator: 1,
      quantityDenominator: 2,
      unitPriceMinor: 5,
      rates: [{ code: "VAT", numerator: 5000, denominator: 10_000 }],
    });
    expect(positive.netMinor).toBe(3);
    expect(positive.taxMinor).toBe(2);
    expect(positive.totalMinor).toBe(positive.netMinor + positive.taxMinor);

    const negative = priceLine({
      category: "standard",
      quantityNumerator: -1,
      quantityDenominator: 2,
      unitPriceMinor: 5,
      rates: [{ code: "VAT", numerator: 5000, denominator: 10_000 }],
    });
    expect(negative.netMinor).toBe(-3);
    expect(negative.taxMinor).toBe(-2);
    expect(negative.totalMinor).toBe(-5);

    const halfTax = priceLine({
      category: "medicine",
      quantityNumerator: 1,
      quantityDenominator: 1,
      unitPriceMinor: -5,
      rates: [{ code: "VAT", numerator: 1000, denominator: 10_000 }],
    });
    expect(halfTax).toMatchObject({
      netMinor: -5,
      taxMinor: -1,
      totalMinor: -6,
    });
  });

  it("splits India GST into CGST and SGST only when the states match", () => {
    const intra = unwrap(
      priceIndiaLine({
        category: "medicine",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 20,
        slabBasisPoints: 500,
        supplierState: " Tamil  Nadu ",
        practiceState: "tamil nadu",
      }),
    );
    expect(intra.intraState).toBe(true);
    expect(intra.line).toMatchObject({
      category: "medicine",
      netMinor: 20,
      taxMinor: 2,
      totalMinor: 22,
      components: [
        { code: "CGST", minor: 1 },
        { code: "SGST", minor: 1 },
      ],
    });
    expect(intra.line.totalMinor).toBe(
      intra.line.netMinor + intra.line.taxMinor,
    );

    const inter = unwrap(
      priceIndiaLine({
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 20,
        slabBasisPoints: 500,
        supplierState: "Tamil Nadu",
        practiceState: "Kerala",
      }),
    );
    expect(inter.intraState).toBe(false);
    expect(inter.line).toMatchObject({
      category: "standard",
      netMinor: 20,
      taxMinor: 1,
      totalMinor: 21,
      components: [{ code: "IGST", minor: 1 }],
    });

    const evenSlab = unwrap(
      priceIndiaLine({
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        slabBasisPoints: 1800,
        supplierState: "KA",
        practiceState: "ka",
      }),
    );
    expect(
      evenSlab.line.components.map((component) => component.minor),
    ).toEqual([9, 9]);
    expect(evenSlab.line.totalMinor).toBe(118);

    const credit = unwrap(
      priceIndiaLine({
        category: "medicine",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: -20,
        slabBasisPoints: 500,
        supplierState: "KA",
        practiceState: "KA",
      }),
    );
    expect(credit.line).toMatchObject({
      netMinor: -20,
      taxMinor: -2,
      totalMinor: -22,
    });

    const otherSlab = unwrap(
      priceIndiaLine({
        category: "standard",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        slabBasisPoints: 1200,
        supplierState: "KA",
        practiceState: "TN",
      }),
    );
    expect(otherSlab.line).toMatchObject({ taxMinor: 12, totalMinor: 112 });
    expect(
      priceIndiaLine({
        category: "medicine",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        slabBasisPoints: -1,
        supplierState: "KA",
        practiceState: "KA",
      }),
    ).toEqual({ ok: false, code: "slab_invalid" });
    expect(
      priceIndiaLine({
        category: "medicine",
        quantityNumerator: 1,
        quantityDenominator: 1,
        unitPriceMinor: 100,
        slabBasisPoints: 500,
        supplierState: " ",
        practiceState: "KA",
      }),
    ).toEqual({ ok: false, code: "state_required" });
  });
});

describe("bill tolerance", () => {
  it("is inside tolerance when the absolute gap is at most the tolerance the caller passes", () => {
    expect(DEFAULT_BILL_TOLERANCE_MINOR).toBe(5);
    const rows = listTaxPresetRows();
    const totals = [
      presetLine(rows, "GB", "medicine", 200).totalMinor,
      presetLine(rows, "GB", "standard", 50).totalMinor,
    ];
    expect(totals).toEqual([200, 60]);

    const inside = assessBill({
      lineTotalsMinor: totals,
      printedMinor: 265,
      toleranceMinor: DEFAULT_BILL_TOLERANCE_MINOR,
    });
    expect(inside).toMatchObject({
      computedMinor: 260,
      absoluteGapMinor: 5,
      insideTolerance: true,
    });

    const outside = assessBill({
      lineTotalsMinor: totals,
      printedMinor: 254,
      toleranceMinor: DEFAULT_BILL_TOLERANCE_MINOR,
    });
    expect(outside).toMatchObject({
      absoluteGapMinor: 6,
      insideTolerance: false,
    });

    const tighter = assessBill({
      lineTotalsMinor: [100],
      printedMinor: 105,
      toleranceMinor: 1,
    });
    expect(tighter.insideTolerance).toBe(false);

    const exact = assessBill({
      lineTotalsMinor: [10],
      printedMinor: 10,
      toleranceMinor: 0,
    });
    const penny = assessBill({
      lineTotalsMinor: [10],
      printedMinor: 11,
      toleranceMinor: 0,
    });
    expect(exact.insideTolerance).toBe(true);
    expect(penny.insideTolerance).toBe(false);
    expect(() =>
      assessBill({
        lineTotalsMinor: [10],
        printedMinor: 10,
        toleranceMinor: -1,
      }),
    ).toThrow(DomainError);
  });
});
