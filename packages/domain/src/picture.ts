import type { MaterialClass } from "./materials.ts";
import { needsReorder } from "./pack.ts";

export interface PicturePeriod {
  readonly from: string;
  readonly to: string;
}

export interface PictureItem {
  readonly id: string;
  readonly name: string;
  readonly materialClass: MaterialClass;
  readonly clinicalUnit: string;
  readonly reorderLevel: number;
}

export interface PictureOrderLine {
  readonly orderId: string;
  readonly createdAt: string;
  readonly catalogItemId: string;
  readonly orderedPacks: number;
  readonly receivedPacks: number;
}

export interface PictureReceiptLine {
  readonly deliveryId: string;
  readonly createdAt: string;
  readonly catalogItemId: string;
  readonly supplierId: string | null;
  readonly roomId: string;
  readonly lotCode: string;
  readonly expiryDate: string;
  readonly clinicalUnits: number;
  readonly totalMinor: number;
}

export interface PictureLot {
  readonly id: string;
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly lotCode: string;
  readonly clinicalUnits: number;
  readonly expiryDate: string;
  readonly expired: boolean;
  readonly quarantined: boolean;
  readonly costPerClinicalUnitMinor: number;
}

export interface PictureDispense {
  readonly id: string;
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly quantityClinicalUnits: number;
  readonly asOfDate: string;
  readonly staffLabel: string;
  readonly undone: boolean;
  readonly lotCodes: readonly string[];
}

export interface PictureWriteOff {
  readonly id: string;
  readonly catalogItemId: string;
  readonly roomId: string;
  readonly quantityClinicalUnits: number;
  readonly valueMinor: number;
  readonly createdAt: string;
  readonly reason: string;
}

export interface OrderedView {
  readonly orderId: string;
  readonly createdAt: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly orderedPacks: number;
  readonly receivedPacks: number;
  readonly openPacks: number;
}

export interface ReceivedView {
  readonly deliveryId: string;
  readonly createdAt: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly supplierId: string | null;
  readonly roomId: string;
  readonly lotCode: string;
  readonly expiryDate: string;
  readonly clinicalUnits: number;
}

export interface StockRoomView {
  readonly roomId: string;
  readonly inDateClinicalUnits: number;
  readonly expiredClinicalUnits: number;
  readonly quarantinedClinicalUnits: number;
}

export interface StockItemView {
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly clinicalUnit: string;
  readonly inDateClinicalUnits: number;
  readonly expiredClinicalUnits: number;
  readonly quarantinedClinicalUnits: number;
  readonly rooms: readonly StockRoomView[];
}

export interface StockClassView {
  readonly materialClass: MaterialClass;
  readonly inDateClinicalUnits: number;
  readonly expiredClinicalUnits: number;
  readonly quarantinedClinicalUnits: number;
  readonly items: readonly StockItemView[];
}

export interface UsedLineView {
  readonly dispenseId: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly quantityClinicalUnits: number;
  readonly roomId: string;
  readonly lotCodes: readonly string[];
}

export interface UsedByView {
  readonly staffLabel: string;
  readonly lines: readonly UsedLineView[];
}

export interface LowView {
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly clinicalUnit: string;
  readonly onHandClinicalUnits: number;
  readonly reorderLevel: number;
}

export interface ExpiryView {
  readonly lotId: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly lotCode: string;
  readonly roomId: string;
  readonly expiryDate: string;
  readonly clinicalUnits: number;
}

export interface SpendView {
  readonly materialClass: MaterialClass;
  readonly totalMinor: number;
}

export interface WastageLineView {
  readonly id: string;
  readonly catalogItemId: string;
  readonly itemName: string;
  readonly materialClass: MaterialClass;
  readonly roomId: string;
  readonly quantityClinicalUnits: number;
  readonly valueMinor: number;
  readonly reason: string;
}

export interface StockPicture {
  readonly ordered: readonly OrderedView[];
  readonly received: readonly ReceivedView[];
  readonly inStock: readonly StockClassView[];
  readonly used: readonly UsedByView[];
  readonly low: readonly LowView[];
  readonly expiring: readonly ExpiryView[];
  readonly expired: readonly ExpiryView[];
  readonly spend: readonly SpendView[];
  readonly spendTotalMinor: number;
  readonly wastage: readonly WastageLineView[];
  readonly wastageTotalMinor: number;
  readonly expiredShelfValueMinor: number;
}

export function civilInPeriod(value: string, period: PicturePeriod): boolean {
  const day = value.slice(0, 10);
  return day >= period.from && day <= period.to;
}

export function stockPicture(input: {
  period: PicturePeriod;
  warningUntil: string;
  items: readonly PictureItem[];
  orders: readonly PictureOrderLine[];
  receipts: readonly PictureReceiptLine[];
  lots: readonly PictureLot[];
  dispenses: readonly PictureDispense[];
  writeOffs: readonly PictureWriteOff[];
}): StockPicture {
  const items = new Map(input.items.map((item) => [item.id, item]));
  const nameOf = (id: string): string => items.get(id)?.name ?? id;
  const classOf = (id: string): MaterialClass =>
    items.get(id)?.materialClass ?? "restorative";

  const ordered = input.orders
    .map((line) => ({
      orderId: line.orderId,
      createdAt: line.createdAt,
      catalogItemId: line.catalogItemId,
      itemName: nameOf(line.catalogItemId),
      orderedPacks: line.orderedPacks,
      receivedPacks: line.receivedPacks,
      openPacks: line.orderedPacks - line.receivedPacks,
    }))
    .filter((line) => line.openPacks > 0);

  const receivedLines = input.receipts.filter((line) =>
    civilInPeriod(line.createdAt, input.period),
  );
  const received = receivedLines.map((line) => ({
    deliveryId: line.deliveryId,
    createdAt: line.createdAt,
    catalogItemId: line.catalogItemId,
    itemName: nameOf(line.catalogItemId),
    supplierId: line.supplierId,
    roomId: line.roomId,
    lotCode: line.lotCode,
    expiryDate: line.expiryDate,
    clinicalUnits: line.clinicalUnits,
  }));

  const inStock = stockByClass(input.items, input.lots);
  const used = usedByStaff(
    input.dispenses.filter(
      (row) => !row.undone && civilInPeriod(row.asOfDate, input.period),
    ),
    nameOf,
  );
  const low = lowStock(input.items, input.lots);
  const expiring = expiryRows(
    input.lots,
    nameOf,
    (lot) =>
      !lot.expired && !lot.quarantined && lot.expiryDate <= input.warningUntil,
  );
  const expired = expiryRows(
    input.lots,
    nameOf,
    (lot) => lot.expired && !lot.quarantined,
  );

  const spendMap = new Map<MaterialClass, number>();
  for (const line of receivedLines) {
    const materialClass = classOf(line.catalogItemId);
    spendMap.set(
      materialClass,
      (spendMap.get(materialClass) ?? 0) + line.totalMinor,
    );
  }
  const spend = [...spendMap.entries()].map(([materialClass, totalMinor]) => ({
    materialClass,
    totalMinor,
  }));
  const spendTotalMinor = spend.reduce((sum, row) => sum + row.totalMinor, 0);

  const wastage = input.writeOffs
    .filter((row) => civilInPeriod(row.createdAt, input.period))
    .map((row) => ({
      id: row.id,
      catalogItemId: row.catalogItemId,
      itemName: nameOf(row.catalogItemId),
      materialClass: classOf(row.catalogItemId),
      roomId: row.roomId,
      quantityClinicalUnits: row.quantityClinicalUnits,
      valueMinor: row.valueMinor,
      reason: row.reason,
    }));
  const wastageTotalMinor = wastage.reduce(
    (sum, row) => sum + row.valueMinor,
    0,
  );
  const expiredShelfValueMinor = input.lots
    .filter((lot) => lot.expired && lot.clinicalUnits > 0)
    .reduce(
      (sum, lot) => sum + lot.clinicalUnits * lot.costPerClinicalUnitMinor,
      0,
    );

  return {
    ordered,
    received,
    inStock,
    used,
    low,
    expiring,
    expired,
    spend,
    spendTotalMinor,
    wastage,
    wastageTotalMinor,
    expiredShelfValueMinor,
  };
}

function stockByClass(
  items: readonly PictureItem[],
  lots: readonly PictureLot[],
): StockClassView[] {
  const classes: StockClassView[] = [];
  for (const item of items) {
    const rows = lots.filter(
      (lot) => lot.catalogItemId === item.id && lot.clinicalUnits > 0,
    );
    if (rows.length === 0) continue;
    const rooms = new Map<
      string,
      {
        roomId: string;
        inDateClinicalUnits: number;
        expiredClinicalUnits: number;
        quarantinedClinicalUnits: number;
      }
    >();
    for (const lot of rows) {
      const room = rooms.get(lot.roomId) ?? {
        roomId: lot.roomId,
        inDateClinicalUnits: 0,
        expiredClinicalUnits: 0,
        quarantinedClinicalUnits: 0,
      };
      if (lot.quarantined) room.quarantinedClinicalUnits += lot.clinicalUnits;
      else if (lot.expired) room.expiredClinicalUnits += lot.clinicalUnits;
      else room.inDateClinicalUnits += lot.clinicalUnits;
      rooms.set(lot.roomId, room);
    }
    const itemView: StockItemView = {
      catalogItemId: item.id,
      itemName: item.name,
      clinicalUnit: item.clinicalUnit,
      inDateClinicalUnits: sumRooms(rooms, "inDateClinicalUnits"),
      expiredClinicalUnits: sumRooms(rooms, "expiredClinicalUnits"),
      quarantinedClinicalUnits: sumRooms(rooms, "quarantinedClinicalUnits"),
      rooms: [...rooms.values()],
    };
    const group = classes.find(
      (row) => row.materialClass === item.materialClass,
    );
    if (group === undefined) {
      classes.push({
        materialClass: item.materialClass,
        inDateClinicalUnits: itemView.inDateClinicalUnits,
        expiredClinicalUnits: itemView.expiredClinicalUnits,
        quarantinedClinicalUnits: itemView.quarantinedClinicalUnits,
        items: [itemView],
      });
    } else {
      classes[classes.indexOf(group)] = {
        ...group,
        inDateClinicalUnits:
          group.inDateClinicalUnits + itemView.inDateClinicalUnits,
        expiredClinicalUnits:
          group.expiredClinicalUnits + itemView.expiredClinicalUnits,
        quarantinedClinicalUnits:
          group.quarantinedClinicalUnits + itemView.quarantinedClinicalUnits,
        items: [...group.items, itemView],
      };
    }
  }
  return classes;
}

function sumRooms(
  rooms: ReadonlyMap<string, StockRoomView>,
  key: keyof StockRoomView,
): number {
  let total = 0;
  for (const room of rooms.values()) {
    const value = room[key];
    if (typeof value === "number") total += value;
  }
  return total;
}

function usedByStaff(
  rows: readonly PictureDispense[],
  nameOf: (id: string) => string,
): UsedByView[] {
  const groups = new Map<string, UsedLineView[]>();
  for (const row of rows) {
    const line: UsedLineView = {
      dispenseId: row.id,
      catalogItemId: row.catalogItemId,
      itemName: nameOf(row.catalogItemId),
      quantityClinicalUnits: row.quantityClinicalUnits,
      roomId: row.roomId,
      lotCodes: row.lotCodes,
    };
    const list = groups.get(row.staffLabel) ?? [];
    list.push(line);
    groups.set(row.staffLabel, list);
  }
  return [...groups.entries()].map(([staffLabel, lines]) => ({
    staffLabel,
    lines,
  }));
}

function lowStock(
  items: readonly PictureItem[],
  lots: readonly PictureLot[],
): LowView[] {
  const due: LowView[] = [];
  for (const item of items) {
    const onHand = lots
      .filter(
        (lot) =>
          lot.catalogItemId === item.id && !lot.expired && !lot.quarantined,
      )
      .reduce((sum, lot) => sum + lot.clinicalUnits, 0);
    if (!needsReorder(onHand, item.reorderLevel)) continue;
    due.push({
      catalogItemId: item.id,
      itemName: item.name,
      clinicalUnit: item.clinicalUnit,
      onHandClinicalUnits: onHand,
      reorderLevel: item.reorderLevel,
    });
  }
  return due;
}

function expiryRows(
  lots: readonly PictureLot[],
  nameOf: (id: string) => string,
  include: (lot: PictureLot) => boolean,
): ExpiryView[] {
  return lots
    .filter((lot) => lot.clinicalUnits > 0 && include(lot))
    .map((lot) => ({
      lotId: lot.id,
      catalogItemId: lot.catalogItemId,
      itemName: nameOf(lot.catalogItemId),
      lotCode: lot.lotCode,
      roomId: lot.roomId,
      expiryDate: lot.expiryDate,
      clinicalUnits: lot.clinicalUnits,
    }));
}
