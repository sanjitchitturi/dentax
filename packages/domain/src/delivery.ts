import { type StockLot, assertStockLot } from "./lot.ts";
import { receiveBuyPacks } from "./pack.ts";
import { canPostDelivery, type Role } from "./permissions.ts";
import { err, ok, type Result } from "./result.ts";

export interface DeliveryLotDraft {
  readonly id: string;
  readonly material: string;
  readonly lotCode: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly expiryDate: string;
  readonly receivedAt: string;
}

export interface PostedDelivery {
  readonly lot: StockLot;
  readonly costPerClinicalUnitMinor: number;
}

/** A role without receipt capability cannot post. Stock is recorded in clinical units. */
export function postDelivery(input: {
  role: Role;
  buyPacks: number;
  clinicalUnitsPerPack: number;
  packCostMinor: number;
  lot: DeliveryLotDraft;
}): Result<PostedDelivery, "receipt_forbidden"> {
  if (!canPostDelivery(input.role)) {
    return err("receipt_forbidden");
  }
  const received = receiveBuyPacks({
    buyPacks: input.buyPacks,
    clinicalUnitsPerPack: input.clinicalUnitsPerPack,
    packCostMinor: input.packCostMinor,
  });
  const lot: StockLot = {
    id: input.lot.id,
    material: input.lot.material,
    lotCode: input.lot.lotCode,
    practiceId: input.lot.practiceId,
    roomId: input.lot.roomId,
    clinicalUnits: received.clinicalUnits,
    expiryDate: input.lot.expiryDate,
    receivedAt: input.lot.receivedAt,
  };
  assertStockLot(lot);
  return ok({
    lot,
    costPerClinicalUnitMinor: received.costPerClinicalUnitMinor,
  });
}
