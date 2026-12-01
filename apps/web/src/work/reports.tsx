import { useEffect, useState } from "react";
import { EmptyState, Pill, Sheet, Type } from "../ui";
import { formatInstant, formatMinor } from "../site/format";
import { api, messageOf } from "./api";
import { actionText, isMovement } from "./actions";
import { sessionCan, useWords } from "./access";
import { Notice } from "./fields";
import {
  EXPIRY_WARNING_DAYS,
  addCivilDays,
  civilToday,
  loadAudit,
  loadCatalog,
  loadDeliveries,
  loadLots,
  roomName,
  type AuditEvent,
  type CatalogItem,
  type Delivery,
  type LotItem,
} from "./clinic";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { parseRooms, type RoomRecord } from "./types";

export function ReportsPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, noteReachable, reportFailure } = useClinical();
  const [lots, setLots] = useState<LotItem[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const today = civilToday();

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadLots(today),
      loadCatalog(),
      loadDeliveries(),
      loadAudit(),
      api<unknown>("/api/rooms").then(parseRooms),
    ])
      .then(
        ([nextLots, nextCatalog, nextDeliveries, nextEvents, nextRooms]) => {
          if (!live) return;
          setLots(nextLots);
          setCatalog(nextCatalog);
          setDeliveries(nextDeliveries);
          setEvents(nextEvents);
          setRooms(nextRooms);
          setError(null);
          noteReachable();
        },
      )
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [workspace, today, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "stock.view")) {
    return (
      <EmptyState
        title="Reports are hidden"
        description="This role cannot view stock."
      />
    );
  }
  if (lots === null && error === null)
    return <Type variant="body">Loading reports.</Type>;
  if (lots === null)
    return (
      <EmptyState
        title="Reports did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const currency = workspace.practice.currency;
  const horizon = addCivilDays(today, EXPIRY_WARNING_DAYS);
  const valued = lots.filter((lot) => lot.clinicalUnits > 0);
  const valuation = sumBy(valued, rooms, currency);
  const expiring = valued.filter(
    (lot) => !lot.expired && lot.expiryDate <= horizon,
  );
  const expired = valued.filter((lot) => lot.expired);
  const tax = taxSummary(deliveries, catalog);
  const movements = events.filter((event) => isMovement(event.action));

  return (
    <div className="print-report grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Type as="h1" variant="title">
            Reports
          </Type>
          <Type variant="body" tone="secondary">
            Valuation uses the cost stored on each {words.lot.toLowerCase()}.
            Tax uses posted deliveries.
          </Type>
        </div>
        <Pill
          variant="quiet"
          className="no-print"
          onClick={() => window.print()}
        >
          Print
        </Pill>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <ReportBlock
        title="Stock valuation"
        rows={valuation.rows}
        totalLabel="On hand"
        total={formatMinorSafe(valuation.total, currency)}
      />
      <ReportBlock
        title="Expiry exposure"
        rows={[
          ...expiring.map((lot) =>
            lotRow(lot, rooms, currency, "Inside the warning"),
          ),
          ...expired.map((lot) => lotRow(lot, rooms, currency, "Expired")),
        ]}
        totalLabel="Exposed"
        total={formatMinorSafe(valueOf(expiring) + valueOf(expired), currency)}
      />
      <ReportBlock
        title="Tax summary"
        rows={tax.rows.map((row) => ({
          key: row.key,
          cells: [
            row.label,
            formatMinorSafe(row.net, currency),
            formatMinorSafe(row.tax, currency),
            formatMinorSafe(row.total, currency),
          ],
        }))}
        totalLabel="Tax"
        total={formatMinorSafe(tax.tax, currency)}
        headings={["Category", "Net", "Tax", "Total"]}
      />
      <section className="grid gap-3">
        <Type as="h2" variant="section">
          Movements
        </Type>
        {movements.length === 0 ? (
          <Type variant="body">
            No stock movements are on the activity list.
          </Type>
        ) : null}
        <div className="print-cards grid gap-3 print:hidden">
          {movements.map((event) => (
            <Sheet key={event.id} className="grid gap-1 p-4">
              <Type variant="label">{actionText(event.action, words)}</Type>
              <Type variant="caption">
                {formatInstant(event.at)} · {event.staffLabel} ·{" "}
                {event.roleLabel}
                {event.roomId ? ` · ${roomName(rooms, event.roomId)}` : ""}
              </Type>
              <MovementDetail event={event} />
            </Sheet>
          ))}
        </div>
        <table className="report-table hidden print:table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Staff</th>
              <th>Role</th>
              <th>{words.room}</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((event) => (
              <tr key={event.id}>
                <td>{formatInstant(event.at)}</td>
                <td>{event.staffLabel}</td>
                <td>{event.roleLabel}</td>
                <td>{event.roomId ? roomName(rooms, event.roomId) : ""}</td>
                <td>{actionText(event.action, words)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function ReportBlock({
  title,
  rows,
  totalLabel,
  total,
  headings = ["Item", "Detail", "Value"],
}: {
  title: string;
  rows: { key: string; cells: string[] }[];
  totalLabel: string;
  total: string;
  headings?: string[];
}) {
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Type as="h2" variant="section">
          {title}
        </Type>
        <Type variant="mono">
          {totalLabel} {total}
        </Type>
      </div>
      {rows.length === 0 ? <Type variant="body">Nothing to total.</Type> : null}
      <div className="print-cards grid gap-3 min-[720px]:hidden print:hidden">
        {rows.map((row) => (
          <Sheet key={row.key} className="grid gap-1 p-4">
            {row.cells.map((cell, index) => (
              <Type
                key={`${row.key}-${String(index)}`}
                variant={index === 0 ? "label" : "body"}
              >
                {cell}
              </Type>
            ))}
          </Sheet>
        ))}
      </div>
      <table className="report-table hidden min-[720px]:table print:table">
        <thead>
          <tr>
            {headings.map((heading) => (
              <th key={heading}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={`${row.key}-${String(index)}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function lotRow(
  lot: LotItem,
  rooms: readonly RoomRecord[],
  currency: string,
  state: string,
): { key: string; cells: string[] } {
  return {
    key: lot.id,
    cells: [
      `${lot.itemName} ${lot.lotCode}`,
      `${roomName(rooms, lot.roomId)} · ${state} · ${lot.expiryDate}`,
      formatMinorSafe(valueOf([lot]), currency),
    ],
  };
}

function sumBy(
  lots: readonly LotItem[],
  rooms: readonly RoomRecord[],
  currency: string,
): { rows: { key: string; cells: string[] }[]; total: bigint } {
  const totals = new Map<string, bigint>();
  for (const lot of lots) {
    totals.set(
      lot.roomId,
      (totals.get(lot.roomId) ?? 0n) +
        BigInt(lot.clinicalUnits) * BigInt(lot.costPerClinicalUnitMinor),
    );
  }
  let total = 0n;
  const rows = [...totals.entries()].map(([roomId, value]) => {
    total += value;
    const count = lots.filter((lot) => lot.roomId === roomId).length;
    return {
      key: roomId,
      cells: [
        roomName(rooms, roomId),
        `${String(count)} ${count === 1 ? "line" : "lines"}`,
        formatMinorSafe(value, currency),
      ],
    };
  });
  return { rows, total };
}

function valueOf(lots: readonly LotItem[]): bigint {
  return lots.reduce(
    (sum, lot) =>
      sum + BigInt(lot.clinicalUnits) * BigInt(lot.costPerClinicalUnitMinor),
    0n,
  );
}

function taxSummary(
  deliveries: readonly Delivery[],
  catalog: readonly CatalogItem[],
): {
  rows: {
    key: string;
    label: string;
    net: bigint;
    tax: bigint;
    total: bigint;
  }[];
  tax: bigint;
} {
  const buckets = new Map<
    string,
    { net: bigint; tax: bigint; total: bigint }
  >();
  for (const delivery of deliveries) {
    for (const line of delivery.lines) {
      const category =
        catalog.find((item) => item.id === line.catalogItemId)?.taxCategory ??
        "standard";
      const current = buckets.get(category) ?? { net: 0n, tax: 0n, total: 0n };
      current.net += BigInt(line.netMinor);
      current.tax += BigInt(line.taxMinor);
      current.total += BigInt(line.totalMinor);
      buckets.set(category, current);
    }
  }
  let tax = 0n;
  const rows = [...buckets.entries()].map(([key, value]) => {
    tax += value.tax;
    return {
      key,
      label: key === "medicine" ? "Medicine" : "Standard",
      ...value,
    };
  });
  return { rows, tax };
}

function MovementDetail({ event }: { event: AuditEvent }) {
  const quantity = event.detail.quantityClinicalUnits ?? event.detail.quantity;
  const lotCode = event.detail.lotCode;
  if (typeof quantity !== "number" && typeof lotCode !== "string") return null;
  return (
    <Type variant="mono">
      {typeof lotCode === "string" ? lotCode : ""}
      {typeof quantity === "number" ? ` · ${String(quantity)}` : ""}
    </Type>
  );
}

function formatMinorSafe(minor: bigint, currency: string): string {
  if (
    minor > BigInt(Number.MAX_SAFE_INTEGER) ||
    minor < BigInt(Number.MIN_SAFE_INTEGER)
  )
    return "Outside the safe integer range";
  return formatMinor(Number(minor), currency);
}
