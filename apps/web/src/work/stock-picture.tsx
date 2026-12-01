import {
  materialClassLabels,
  stockPicture,
  type MaterialClass,
  type PictureDispense,
  type PictureLot,
  type PictureReceiptLine,
  type PictureWriteOff,
} from "@dentax/domain";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Field, Sheet, Type } from "../ui";
import { formatMinor } from "../site/format";
import {
  EXPIRY_WARNING_DAYS,
  addCivilDays,
  civilToday,
  type CatalogItem,
  type Delivery,
  type Dispense,
  type LotItem,
  type PurchaseOrder,
  type WriteOffItem,
} from "./clinic";
import type { RoomRecord, SupplierRecord } from "./types";

const reasonLabels: Record<string, string> = {
  expired: "Expired",
  damaged: "Damaged",
  opened_unused: "Opened and unused",
  other: "Other",
};

export function StockPictureView({
  currency,
  catalog,
  lots,
  rooms,
  deliveries,
  dispenses,
  orders,
  suppliers,
  writeOffs,
  showOrders,
  roomWord,
  lotWord,
}: {
  currency: string;
  catalog: readonly CatalogItem[];
  lots: readonly LotItem[];
  rooms: readonly RoomRecord[];
  deliveries: readonly Delivery[];
  dispenses: readonly Dispense[];
  orders: readonly PurchaseOrder[];
  suppliers: readonly SupplierRecord[];
  writeOffs: readonly WriteOffItem[];
  showOrders: boolean;
  roomWord: string;
  lotWord: string;
}) {
  const today = civilToday();
  const initial = monthPeriod(today);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const picture = useMemo(
    () =>
      stockPicture({
        period: { from, to },
        warningUntil: addCivilDays(today, EXPIRY_WARNING_DAYS),
        items: catalog.map((item) => ({
          id: item.id,
          name: item.name,
          materialClass: item.materialClass,
          clinicalUnit: item.clinicalUnit,
          reorderLevel: item.reorderLevel,
        })),
        orders: showOrders
          ? orders.flatMap((order) =>
              order.lines.map((line) => ({
                orderId: order.id,
                createdAt: order.createdAt,
                catalogItemId: line.catalogItemId,
                orderedPacks: line.orderedPacks,
                receivedPacks: line.receivedPacks,
              })),
            )
          : [],
        receipts: deliveries.flatMap((delivery) =>
          delivery.lines.map((line) => receiptLine(delivery, line, lots)),
        ),
        lots: lots.map(pictureLot),
        dispenses: dispenses.map((dispense) => pictureDispense(dispense, lots)),
        writeOffs: writeOffs.map(pictureWriteOff),
      }),
    [
      catalog,
      deliveries,
      dispenses,
      from,
      lots,
      orders,
      showOrders,
      to,
      today,
      writeOffs,
    ],
  );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Type as="h1" variant="title">
            Stock picture
          </Type>
          <Type variant="body" tone="secondary">
            Orders, receipts, stock, use, low materials, expiry, spend, and
            wastage.
          </Type>
        </div>
        <div className="flex flex-wrap gap-3">
          <Field
            label="From"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <Field
            label="To"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
      </div>
      <Section
        title="Ordered"
        {...(showOrders ? { href: "/app/orders", action: "Open orders" } : {})}
      >
        {showOrders ? null : (
          <Type variant="body">Purchase orders are hidden for this role.</Type>
        )}
        {showOrders && picture.ordered.length === 0 ? (
          <Type variant="body">No packs are still open.</Type>
        ) : null}
        {picture.ordered.map((line) => (
          <Type key={`${line.orderId}-${line.catalogItemId}`} variant="body">
            {line.itemName} · {String(line.openPacks)} open of{" "}
            {String(line.orderedPacks)} · received {String(line.receivedPacks)}{" "}
            · {line.createdAt.slice(0, 10)}
          </Type>
        ))}
      </Section>
      <Section title="Received" href="/app/deliveries" action="Receive">
        {picture.received.length === 0 ? (
          <Type variant="body">No delivery in this period.</Type>
        ) : null}
        {picture.received.map((line) => (
          <Type key={`${line.deliveryId}-${line.lotCode}`} variant="body">
            {line.itemName} · {String(line.clinicalUnits)} ·{" "}
            <span className="font-mono">{line.lotCode}</span> ·{" "}
            {roomName(rooms, line.roomId)} ·{" "}
            {supplierName(suppliers, line.supplierId)} · expiry{" "}
            {line.expiryDate}
          </Type>
        ))}
      </Section>
      <Section title="In stock" href="/app/stock" action="Open stock">
        {picture.inStock.length === 0 ? (
          <Type variant="body">Nothing is on hand.</Type>
        ) : null}
        {picture.inStock.map((group) => (
          <div key={group.materialClass} className="grid gap-1">
            <Type variant="label">
              {materialClassLabels[group.materialClass]}
            </Type>
            <Type variant="caption">
              In date {String(group.inDateClinicalUnits)} · expired{" "}
              {String(group.expiredClinicalUnits)} · quarantined{" "}
              {String(group.quarantinedClinicalUnits)}
            </Type>
            {group.items.map((item) => (
              <Type key={item.catalogItemId} variant="body">
                {item.itemName} · {String(item.inDateClinicalUnits)}{" "}
                {item.clinicalUnit} in date
                {item.rooms
                  .map(
                    (room) =>
                      ` · ${roomName(rooms, room.roomId)} ${String(room.inDateClinicalUnits)}`,
                  )
                  .join("")}
              </Type>
            ))}
          </div>
        ))}
      </Section>
      <Section title="Used, and by whom" href="/app/used" action="Record use">
        {picture.used.length === 0 ? (
          <Type variant="body">No use in this period.</Type>
        ) : null}
        {picture.used.map((group) => (
          <div key={group.staffLabel} className="grid gap-1">
            <Type variant="label">{group.staffLabel}</Type>
            {group.lines.map((line) => (
              <Type key={line.dispenseId} variant="body">
                {line.itemName} · {String(line.quantityClinicalUnits)} ·{" "}
                {roomName(rooms, line.roomId)} · {lotWord}{" "}
                {line.lotCodes.join(", ")}
              </Type>
            ))}
          </div>
        ))}
      </Section>
      <Section title="Running low" href="/app/stock" action="Open stock">
        {picture.low.length === 0 ? (
          <Type variant="body">Nothing is at its reorder point.</Type>
        ) : null}
        {picture.low.map((row) => (
          <Type key={row.catalogItemId} variant="body">
            {row.itemName} · {String(row.onHandClinicalUnits)}{" "}
            {row.clinicalUnit} · reorder {String(row.reorderLevel)}
          </Type>
        ))}
      </Section>
      <Section
        title="Expiring or expired"
        href="/app/stock"
        action="Open stock"
      >
        <Type variant="label">Inside the warning</Type>
        {picture.expiring.length === 0 ? (
          <Type variant="body">None in the warning window.</Type>
        ) : null}
        {picture.expiring.map((lot) => (
          <Type key={lot.lotId} variant="body">
            {lot.itemName} · <span className="font-mono">{lot.lotCode}</span> ·{" "}
            {roomName(rooms, lot.roomId)} · {lot.expiryDate}
          </Type>
        ))}
        <Type variant="label">Expired, still on the shelf</Type>
        {picture.expired.length === 0 ? (
          <Type variant="body">No expired quantity is still on hand.</Type>
        ) : null}
        {picture.expired.map((lot) => (
          <Type key={lot.lotId} variant="body">
            {lot.itemName} · <span className="font-mono">{lot.lotCode}</span> ·{" "}
            {roomName(rooms, lot.roomId)} · {String(lot.clinicalUnits)}
          </Type>
        ))}
      </Section>
      <Section title="Spend" href="/app/deliveries" action="Open deliveries">
        <Type variant="title">
          {formatMinor(picture.spendTotalMinor, currency)}
        </Type>
        <Type variant="caption">
          Computed delivery totals in this period. Open orders are not included.
        </Type>
        {picture.spend.map((row) => (
          <Type key={row.materialClass} variant="body">
            {materialClassLabels[row.materialClass]} ·{" "}
            {formatMinor(row.totalMinor, currency)}
          </Type>
        ))}
      </Section>
      <Section title="Wastage" href="/app/stock" action="Record wastage">
        <Type variant="body">
          Written off in this period:{" "}
          {formatMinor(picture.wastageTotalMinor, currency)}
        </Type>
        <Type variant="body">
          Expired units still on the shelf:{" "}
          {formatMinor(picture.expiredShelfValueMinor, currency)}
        </Type>
        {picture.wastage.map((line) => (
          <Type key={line.id} variant="body">
            {classLabel(line.materialClass)} · {line.itemName} ·{" "}
            {roomName(rooms, line.roomId)} ·{" "}
            {String(line.quantityClinicalUnits)} ·{" "}
            {reasonLabels[line.reason] ?? line.reason} ·{" "}
            {formatMinor(line.valueMinor, currency)}
          </Type>
        ))}
      </Section>
      <Type variant="caption">
        {roomWord} names come from the practice rooms. The period filters
        receipts, use, spend, and write-offs.
      </Type>
    </div>
  );
}

function Section({
  title,
  href,
  action,
  children,
}: {
  title: string;
  href?: string;
  action?: string;
  children: React.ReactNode;
}) {
  return (
    <Sheet className="grid gap-3 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Type as="h2" variant="section">
          {title}
        </Type>
        {href !== undefined && action !== undefined ? (
          <Link to={href} className="pill" data-variant="quiet">
            {action}
          </Link>
        ) : null}
      </div>
      {children}
    </Sheet>
  );
}

function monthPeriod(today: string): { from: string; to: string } {
  const [yearText, monthText] = today.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${yearText}-${monthText}-01`,
    to: `${yearText}-${monthText}-${String(last).padStart(2, "0")}`,
  };
}

function receiptLine(
  delivery: Delivery,
  line: Delivery["lines"][number],
  lots: readonly LotItem[],
): PictureReceiptLine {
  const lot = lots.find((item) => item.id === line.lotId);
  return {
    deliveryId: delivery.id,
    createdAt: delivery.createdAt,
    catalogItemId: line.catalogItemId,
    supplierId: delivery.supplierId,
    roomId: delivery.roomId,
    lotCode: lot?.lotCode ?? "",
    expiryDate: lot?.expiryDate ?? "",
    clinicalUnits: line.clinicalUnits,
    totalMinor: line.totalMinor,
  };
}

function pictureLot(lot: LotItem): PictureLot {
  return {
    id: lot.id,
    catalogItemId: lot.catalogItemId,
    roomId: lot.roomId,
    lotCode: lot.lotCode,
    clinicalUnits: lot.clinicalUnits,
    expiryDate: lot.expiryDate,
    expired: lot.expired,
    quarantined: lot.quarantined,
    costPerClinicalUnitMinor: lot.costPerClinicalUnitMinor,
  };
}

function pictureDispense(
  dispense: Dispense,
  lots: readonly LotItem[],
): PictureDispense {
  return {
    id: dispense.id,
    catalogItemId: dispense.catalogItemId,
    roomId: dispense.roomId,
    quantityClinicalUnits: dispense.quantityClinicalUnits,
    asOfDate: dispense.asOfDate,
    staffLabel:
      dispense.dispenserLabel === ""
        ? dispense.dispenserId
        : dispense.dispenserLabel,
    undone: dispense.undone,
    lotCodes: dispense.draws.map(
      (draw) =>
        lots.find((lot) => lot.id === draw.lotId)?.lotCode ?? draw.lotId,
    ),
  };
}

function pictureWriteOff(row: WriteOffItem): PictureWriteOff {
  return {
    id: row.id,
    catalogItemId: row.catalogItemId,
    roomId: row.roomId,
    quantityClinicalUnits: row.quantityClinicalUnits,
    valueMinor: row.valueMinor,
    createdAt: row.createdAt,
    reason: row.reason,
  };
}

function roomName(rooms: readonly RoomRecord[], roomId: string): string {
  return rooms.find((room) => room.id === roomId)?.name ?? roomId;
}

function supplierName(
  suppliers: readonly SupplierRecord[],
  supplierId: string | null,
): string {
  if (supplierId === null) return "No supplier";
  return (
    suppliers.find((supplier) => supplier.id === supplierId)?.name ?? "Supplier"
  );
}

function classLabel(materialClass: MaterialClass): string {
  return materialClassLabels[materialClass];
}
