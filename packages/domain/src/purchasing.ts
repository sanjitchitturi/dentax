import {
  requireNonNegativeInteger,
  requirePositiveInteger,
} from "./integers.ts";
import { err, ok, type Result } from "./result.ts";
import { assessBill, type BillComparison } from "./tax.ts";

export interface PurchaseOrderLineState {
  readonly id: string;
  readonly orderedPacks: number;
  readonly receivedPacks: number;
}

export interface PlannedReceiptLine {
  readonly id: string;
  readonly packs: number;
  readonly orderedPacks: number;
  readonly receivedPacks: number;
}

export interface PlannedPartialReceipt {
  readonly lines: readonly PlannedReceiptLine[];
  readonly open: boolean;
}

export type PartialReceiptFailure =
  | "empty_receipt"
  | "unknown_line"
  | "duplicate_line"
  | "nothing_remaining"
  | "over_receipt";

/** True while any line still has packs that have not been received. */
export function purchaseOrderOpen(
  lines: readonly Pick<
    PurchaseOrderLineState,
    "orderedPacks" | "receivedPacks"
  >[],
): boolean {
  let open = false;
  for (const line of lines) {
    requirePositiveInteger(line.orderedPacks);
    requireNonNegativeInteger(line.receivedPacks);
    if (line.receivedPacks < line.orderedPacks) {
      open = true;
    }
  }
  return open;
}

/**
 * A purchase order is a draft. Receiving posts only the packs named here,
 * and never more than the line still has open.
 */
export function planPartialReceipt(input: {
  lines: readonly PurchaseOrderLineState[];
  receiving: readonly { id: string; packs: number }[];
}): Result<PlannedPartialReceipt, PartialReceiptFailure> {
  if (input.receiving.length === 0) {
    return err("empty_receipt");
  }
  const seen = new Set<string>();
  const planned: PlannedReceiptLine[] = [];
  for (const receipt of input.receiving) {
    if (seen.has(receipt.id)) {
      return err("duplicate_line");
    }
    seen.add(receipt.id);
    if (!Number.isSafeInteger(receipt.packs) || receipt.packs <= 0) {
      return err("empty_receipt");
    }
    const line = input.lines.find((item) => item.id === receipt.id);
    if (line === undefined) {
      return err("unknown_line");
    }
    requirePositiveInteger(line.orderedPacks);
    requireNonNegativeInteger(line.receivedPacks);
    const remaining = line.orderedPacks - line.receivedPacks;
    if (remaining <= 0) {
      return err("nothing_remaining");
    }
    if (receipt.packs > remaining) {
      return err("over_receipt");
    }
    planned.push({
      id: line.id,
      packs: receipt.packs,
      orderedPacks: line.orderedPacks,
      receivedPacks: line.receivedPacks + receipt.packs,
    });
  }
  const receivedById = new Map(
    planned.map((line) => [line.id, line.receivedPacks]),
  );
  const open = input.lines.some((line) => {
    const received = receivedById.get(line.id) ?? line.receivedPacks;
    return received < line.orderedPacks;
  });
  return ok({ lines: planned, open });
}

/** The printed supplier total is compared with the delivery line totals. */
export function assessSupplierInvoice(input: {
  deliveryTotalsMinor: readonly number[];
  printedMinor: number;
  toleranceMinor: number;
}): BillComparison {
  return assessBill({
    lineTotalsMinor: input.deliveryTotalsMinor,
    printedMinor: input.printedMinor,
    toleranceMinor: input.toleranceMinor,
  });
}

export function markInvoiceAccepted(
  accepted: boolean,
): Result<true, "already_accepted"> {
  if (accepted) {
    return err("already_accepted");
  }
  return ok(true);
}
