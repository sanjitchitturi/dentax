import { describe, expect, it } from "vitest";
import {
  assessSupplierInvoice,
  markInvoiceAccepted,
  planPartialReceipt,
  purchaseOrderOpen,
} from "./purchasing.ts";

const lines = [
  { id: "line-a", orderedPacks: 4, receivedPacks: 0 },
  { id: "line-b", orderedPacks: 2, receivedPacks: 2 },
];

describe("purchase orders", () => {
  it("keeps a draft open until every ordered pack is received", () => {
    expect(purchaseOrderOpen(lines)).toBe(true);
    const partial = planPartialReceipt({
      lines,
      receiving: [{ id: "line-a", packs: 1 }],
    });
    expect(partial).toEqual({
      ok: true,
      value: {
        open: true,
        lines: [{ id: "line-a", packs: 1, orderedPacks: 4, receivedPacks: 1 }],
      },
    });
    const rest = planPartialReceipt({
      lines: [
        { id: "line-a", orderedPacks: 4, receivedPacks: 1 },
        { id: "line-b", orderedPacks: 2, receivedPacks: 2 },
      ],
      receiving: [{ id: "line-a", packs: 3 }],
    });
    expect(rest.ok).toBe(true);
    if (!rest.ok) {
      return;
    }
    expect(rest.value.open).toBe(false);
    expect(rest.value.lines[0]?.receivedPacks).toBe(4);
  });

  it("refuses an empty receipt, an unknown line, a repeat, and packs past the remainder", () => {
    expect(planPartialReceipt({ lines, receiving: [] })).toEqual({
      ok: false,
      code: "empty_receipt",
    });
    expect(
      planPartialReceipt({ lines, receiving: [{ id: "line-a", packs: 0 }] }),
    ).toEqual({
      ok: false,
      code: "empty_receipt",
    });
    expect(
      planPartialReceipt({ lines, receiving: [{ id: "missing", packs: 1 }] }),
    ).toEqual({
      ok: false,
      code: "unknown_line",
    });
    expect(
      planPartialReceipt({
        lines,
        receiving: [
          { id: "line-a", packs: 1 },
          { id: "line-a", packs: 1 },
        ],
      }),
    ).toEqual({ ok: false, code: "duplicate_line" });
    expect(
      planPartialReceipt({ lines, receiving: [{ id: "line-b", packs: 1 }] }),
    ).toEqual({
      ok: false,
      code: "nothing_remaining",
    });
    expect(
      planPartialReceipt({ lines, receiving: [{ id: "line-a", packs: 5 }] }),
    ).toEqual({
      ok: false,
      code: "over_receipt",
    });
  });
});

describe("supplier invoices", () => {
  it("uses the practice tolerance on the delivery line totals", () => {
    const inside = assessSupplierInvoice({
      deliveryTotalsMinor: [100, 50],
      printedMinor: 145,
      toleranceMinor: 5,
    });
    expect(inside).toEqual({
      computedMinor: 150,
      printedMinor: 145,
      toleranceMinor: 5,
      absoluteGapMinor: 5,
      insideTolerance: true,
    });
    const outside = assessSupplierInvoice({
      deliveryTotalsMinor: [100, 50],
      printedMinor: 144,
      toleranceMinor: 5,
    });
    expect(outside.insideTolerance).toBe(false);
    expect(outside.absoluteGapMinor).toBe(6);
    const printedHigher = assessSupplierInvoice({
      deliveryTotalsMinor: [80],
      printedMinor: 86,
      toleranceMinor: 5,
    });
    expect(printedHigher.absoluteGapMinor).toBe(6);
    expect(printedHigher.insideTolerance).toBe(false);
  });

  it("accepts an invoice once", () => {
    expect(markInvoiceAccepted(false)).toEqual({ ok: true, value: true });
    expect(markInvoiceAccepted(true)).toEqual({
      ok: false,
      code: "already_accepted",
    });
  });
});
