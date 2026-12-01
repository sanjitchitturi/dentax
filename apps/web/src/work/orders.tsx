import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { formatInstant } from "../site/format";
import { api, messageOf, resourcePath } from "./api";
import { sessionCan, useWords } from "./access";
import { BillMeter } from "./bill-meter";
import { Notice, SelectField } from "./fields";
import { canManageStock, practiceTitle } from "./labels";
import {
  downloadText,
  loadCatalog,
  loadOrder,
  loadOrders,
  packSentence,
  parseOrderPayload,
  parseOrderReceipt,
  previewDeliveryBill,
  purchaseOrderCsv,
  type CatalogItem,
  type Delivery,
  type PurchaseOrder,
} from "./clinic";
import { parseMajor } from "./money";
import { parseNonNegativeInt } from "./numbers";
import { useClinical } from "./offline";
import { useWork } from "./session";
import {
  parseRooms,
  parseSuppliers,
  parseTaxRates,
  type RoomRecord,
  type SupplierRecord,
  type TaxRateRecord,
} from "./types";

type DraftLine = { key: string; catalogItemId: string; packs: string };
type ReceiptLine = {
  lineId: string;
  packs: string;
  lotCode: string;
  expiry: string;
  cost: string;
  slab: string;
};

export function OrdersPage() {
  const { workspace, preferences } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [orders, setOrders] = useState<PurchaseOrder[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [params] = useSearchParams();
  const supplierParam = params.get("supplier") ?? "";
  const [supplierId, setSupplierId] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    { key: crypto.randomUUID(), catalogItemId: "", packs: "1" },
  ]);
  const [busy, setBusy] = useState(false);
  const [newSupplier, setNewSupplier] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadOrders(),
      loadCatalog(),
      api<unknown>("/api/suppliers").then(parseSuppliers),
    ])
      .then(([nextOrders, nextCatalog, nextSuppliers]) => {
        if (!live) return;
        setOrders(nextOrders);
        setCatalog(nextCatalog);
        setSuppliers(nextSuppliers);
        if (nextSuppliers.some((supplier) => supplier.id === supplierParam))
          setSupplierId(supplierParam);
        setError(null);
        noteReachable();
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [workspace, revision, supplierParam, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "purchase.list")) {
    return (
      <EmptyState
        title="Orders are hidden"
        description="This role cannot list purchases."
      />
    );
  }
  if (orders === null && error === null)
    return <Type variant="body">Loading orders.</Type>;
  if (orders === null)
    return (
      <EmptyState
        title="Orders did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const canManage = canManageStock(workspace.session, workspace.roles);
  const practice = workspace.practice;

  function addSupplier(event: FormEvent) {
    event.preventDefault();
    const name = newSupplier.trim();
    if (name === "") {
      setError(`Enter a ${words.supplier.toLowerCase()} name.`);
      return;
    }
    setAddingSupplier(true);
    setError(null);
    void api<{ supplier: SupplierRecord }>("/api/suppliers", {
      method: "POST",
      body: { name, currency: practice.currency },
    })
      .then((payload) => {
        setSuppliers((current) => [...current, payload.supplier]);
        setSupplierId(payload.supplier.id);
        setNewSupplier("");
        noteReachable();
        bump();
      })
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setAddingSupplier(false));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = readDraft(lines);
    if (supplierId === "" || parsed === null) {
      setError(
        `Choose a ${words.supplier.toLowerCase()} and at least one material.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    void api<unknown>("/api/purchase-orders", {
      method: "POST",
      body: { supplierId, lines: parsed },
    })
      .then(parseOrderPayload)
      .then(() => {
        setLines([{ key: crypto.randomUUID(), catalogItemId: "", packs: "1" }]);
        noteReachable();
        bump();
      })
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Purchase orders
        </Type>
        <Type variant="body" tone="secondary">
          A draft can be printed or saved as CSV, then received in part. Prices
          are typed on the delivery, not looked up.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {canManage && suppliers.length === 0 ? (
        <Sheet className="grid gap-4 p-6">
          <Type variant="body">
            Add a {words.supplier.toLowerCase()} before drafting an order.
          </Type>
          <form className="grid gap-4" onSubmit={addSupplier}>
            <Field
              label={`New ${words.supplier.toLowerCase()}`}
              value={newSupplier}
              maxLength={80}
              onChange={(event) => setNewSupplier(event.target.value)}
            />
            <Pill type="submit" disabled={addingSupplier}>
              {addingSupplier
                ? "Saving"
                : `Add ${words.supplier.toLowerCase()}`}
            </Pill>
          </form>
        </Sheet>
      ) : null}
      <Sheet className="grid gap-4 p-6">
        <form className="grid gap-4" onSubmit={submit}>
          <SelectField
            label={words.supplier}
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
          >
            <option value="">Choose</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </SelectField>
          {lines.map((line, index) => (
            <div
              key={line.key}
              className="grid gap-3 border-t border-hairline pt-4"
            >
              <Type variant="label">Line {String(index + 1)}</Type>
              <SelectField
                label="Material"
                value={line.catalogItemId}
                onChange={(event) =>
                  updateLine(setLines, line.key, {
                    catalogItemId: event.target.value,
                  })
                }
              >
                <option value="">Choose</option>
                {catalog.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </SelectField>
              <Field
                label="Ordered packs"
                inputMode="numeric"
                value={line.packs}
                onChange={(event) =>
                  updateLine(setLines, line.key, { packs: event.target.value })
                }
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-3">
            <Pill
              variant="quiet"
              onClick={() =>
                setLines((current) => [
                  ...current,
                  { key: crypto.randomUUID(), catalogItemId: "", packs: "1" },
                ])
              }
            >
              Add line
            </Pill>
            <Pill type="submit" disabled={busy}>
              Save draft
            </Pill>
          </div>
        </form>
      </Sheet>
      <div className="grid gap-3">
        {orders.length === 0 ? (
          <EmptyState title="No purchase orders yet" />
        ) : null}
        {[...orders].reverse().map((order) => (
          <Link
            key={order.id}
            to={`/app/orders/${order.id}`}
            className="sheet grid gap-1 p-4 no-underline"
          >
            <Type variant="label">
              {supplierLabel(suppliers, order.supplierId, words.supplier)}
            </Type>
            <Type variant="caption">
              {orderState(order)} · {formatInstant(order.createdAt)}
              {preferences.documentPrefix === ""
                ? ""
                : ` · ${preferences.documentPrefix}`}
            </Type>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function OrderPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { workspace, preferences } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [rates, setRates] = useState<TaxRateRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [receipt, setReceipt] = useState<ReceiptLine[]>([]);
  const [roomId, setRoomId] = useState("");
  const [printed, setPrinted] = useState("");
  const [supplierState, setSupplierState] = useState("");
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState<Delivery | null>(null);

  useEffect(() => {
    if (workspace === null || orderId === undefined) return;
    let live = true;
    Promise.all([
      loadOrder(orderId),
      loadCatalog(),
      api<unknown>("/api/suppliers").then(parseSuppliers),
      api<unknown>("/api/rooms").then(parseRooms),
      api<unknown>("/api/tax-rates").then(parseTaxRates),
    ])
      .then(([nextOrder, nextCatalog, nextSuppliers, nextRooms, nextRates]) => {
        if (!live) return;
        setOrder(nextOrder);
        setCatalog(nextCatalog);
        setSuppliers(nextSuppliers);
        setRooms(nextRooms);
        setRates(nextRates);
        setLines(
          nextOrder.lines.map((line) => ({
            key: line.id,
            catalogItemId: line.catalogItemId,
            packs: String(line.orderedPacks),
          })),
        );
        setReceipt(
          nextOrder.lines
            .filter((line) => line.receivedPacks < line.orderedPacks)
            .map((line) => ({
              lineId: line.id,
              packs: String(line.orderedPacks - line.receivedPacks),
              lotCode: "",
              expiry: "",
              cost: "",
              slab: "",
            })),
        );
        setError(null);
        noteReachable();
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [workspace, orderId, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "purchase.list")) {
    return (
      <EmptyState
        title="Orders are hidden"
        description="This role cannot list purchases."
      />
    );
  }
  if (orderId === undefined)
    return <EmptyState title="That order was not found" />;
  if (order === null && error === null)
    return <Type variant="body">Loading the order.</Type>;
  if (order === null)
    return (
      <EmptyState title="That order was not found" description={error ?? ""} />
    );

  const current = order;
  const practice = workspace.practice;
  const canPost = sessionCan(
    workspace.session,
    workspace.roles,
    "receipt.post",
  );
  const draft = current.lines.every((line) => line.receivedPacks === 0);
  const india = practice.country === "IN";
  const supplier = supplierLabel(suppliers, current.supplierId, words.supplier);
  const preview = buildReceiptPreview(
    practice,
    rates,
    catalog,
    current,
    receipt,
    printed,
    supplierState,
    india,
  );

  function saveDraft(event: FormEvent) {
    event.preventDefault();
    const parsed = readDraft(lines);
    if (parsed === null) {
      setError("Each line needs a material and a pack count.");
      return;
    }
    setBusy(true);
    void api<unknown>(resourcePath("/api/purchase-orders", current.id), {
      method: "PATCH",
      body: { lines: parsed },
    })
      .then(() => {
        noteReachable();
        bump();
      })
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  function receive(event: FormEvent) {
    event.preventDefault();
    const parsed = readReceiptForm(
      receipt,
      printed,
      practice.minorUnitExponent,
      india,
    );
    if (
      roomId === "" ||
      parsed === null ||
      (india && supplierState.trim() === "")
    ) {
      setError("Choose the room and complete the lines you are receiving.");
      return;
    }
    setBusy(true);
    setError(null);
    void api<unknown>(
      `${resourcePath("/api/purchase-orders", current.id)}/receive`,
      {
        method: "POST",
        body: {
          roomId,
          printedBillMinor: parsed.printedMinor,
          ...(india ? { supplierState: supplierState.trim() } : {}),
          lines: parsed.lines,
        },
      },
    )
      .then(parseOrderReceipt)
      .then((result) => {
        setPosted(result.delivery);
        setPrinted("");
        noteReachable();
        bump();
      })
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  function exportCsv() {
    const csv = purchaseOrderCsv({
      supplierName: supplier,
      createdAt: current.createdAt,
      lines: current.lines.map((line) => {
        const item = catalog.find((entry) => entry.id === line.catalogItemId);
        return {
          name: item?.name ?? "Material",
          clinicalUnit: item?.clinicalUnit ?? "",
          packSize: item?.packSize ?? 0,
          orderedPacks: line.orderedPacks,
          receivedPacks: line.receivedPacks,
        };
      }),
    });
    const prefix = preferences.documentPrefix;
    downloadText(
      prefix === "" ? "purchase-order.csv" : `${prefix}-purchase-order.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
  }

  return (
    <div className="grid gap-6">
      <div className="no-print flex flex-wrap gap-3">
        <Link to="/app/orders" className="pill" data-variant="quiet">
          All orders
        </Link>
        <Pill variant="quiet" onClick={() => window.print()}>
          Print
        </Pill>
        <Pill variant="quiet" onClick={exportCsv}>
          Export CSV
        </Pill>
        {draft ? (
          <Pill
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api(resourcePath("/api/purchase-orders", current.id), {
                method: "DELETE",
              })
                .then(() => navigate("/app/orders"))
                .catch((caught: unknown) => setError(messageOf(caught)))
                .finally(() => setBusy(false));
            }}
          >
            Delete draft
          </Pill>
        ) : null}
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Sheet className="grid gap-4 p-6">
        <Type as="h1" variant="title">
          Purchase order
        </Type>
        <Type variant="body">{practiceTitle(workspace.practice)}</Type>
        <Type variant="caption">{workspace.practice.documentAddress}</Type>
        <Type variant="label">{supplier}</Type>
        <Type variant="caption">
          {orderState(order)} · {formatInstant(order.createdAt)}
        </Type>
        {order.lines.map((line) => {
          const item = catalog.find((entry) => entry.id === line.catalogItemId);
          const remaining = line.orderedPacks - line.receivedPacks;
          return (
            <div
              key={line.id}
              className="grid gap-1 border-t border-hairline pt-3"
            >
              <Type variant="label">{item?.name ?? "Material"}</Type>
              <Type variant="body">
                Ordered {String(line.orderedPacks)} · Received{" "}
                {String(line.receivedPacks)} · Remaining {String(remaining)}
              </Type>
              {item ? (
                <Type variant="caption">
                  {packSentence(1, item.packSize, item.clinicalUnit)}
                </Type>
              ) : null}
            </div>
          );
        })}
      </Sheet>
      {draft ? (
        <Sheet className="no-print grid gap-4 p-6">
          <Type as="h2" variant="section">
            Edit draft
          </Type>
          <form className="grid gap-4" onSubmit={saveDraft}>
            {lines.map((line) => (
              <div key={line.key} className="grid gap-3">
                <SelectField
                  label="Material"
                  value={line.catalogItemId}
                  onChange={(event) =>
                    updateLine(setLines, line.key, {
                      catalogItemId: event.target.value,
                    })
                  }
                >
                  <option value="">Choose</option>
                  {catalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </SelectField>
                <Field
                  label="Ordered packs"
                  inputMode="numeric"
                  value={line.packs}
                  onChange={(event) =>
                    updateLine(setLines, line.key, {
                      packs: event.target.value,
                    })
                  }
                />
              </div>
            ))}
            <Pill type="submit" disabled={busy}>
              Save draft
            </Pill>
          </form>
        </Sheet>
      ) : null}
      {order.open && canPost ? (
        <Sheet className="no-print grid gap-4 p-6">
          <Type as="h2" variant="section">
            Receive part
          </Type>
          <form className="grid gap-4" onSubmit={receive}>
            <SelectField
              label={words.room}
              value={roomId}
              onChange={(event) => setRoomId(event.target.value)}
            >
              <option value="">Choose</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </SelectField>
            {india ? (
              <Field
                label={`${words.supplier} state`}
                value={supplierState}
                onChange={(event) => setSupplierState(event.target.value)}
              />
            ) : null}
            <Field
              label={`Printed total (${workspace.practice.currency})`}
              inputMode="decimal"
              value={printed}
              onChange={(event) => setPrinted(event.target.value)}
            />
            {receipt.map((line) => {
              const source = order.lines.find(
                (entry) => entry.id === line.lineId,
              );
              const item = catalog.find(
                (entry) => entry.id === source?.catalogItemId,
              );
              return (
                <div
                  key={line.lineId}
                  className="grid gap-3 border-t border-hairline pt-4"
                >
                  <Type variant="label">{item?.name ?? "Material"}</Type>
                  <Type variant="caption">
                    Up to{" "}
                    {source === undefined
                      ? "0"
                      : String(source.orderedPacks - source.receivedPacks)}{" "}
                    packs remain.
                  </Type>
                  <Field
                    label="Packs to receive"
                    inputMode="numeric"
                    value={line.packs}
                    onChange={(event) =>
                      updateReceipt(setReceipt, line.lineId, {
                        packs: event.target.value,
                      })
                    }
                  />
                  <Field
                    label={`${words.lot} code`}
                    mono
                    value={line.lotCode}
                    onChange={(event) =>
                      updateReceipt(setReceipt, line.lineId, {
                        lotCode: event.target.value,
                      })
                    }
                  />
                  <Field
                    label="Expiry"
                    type="date"
                    value={line.expiry}
                    onChange={(event) =>
                      updateReceipt(setReceipt, line.lineId, {
                        expiry: event.target.value,
                      })
                    }
                  />
                  <Field
                    label={`Pack cost (${workspace.practice.currency})`}
                    inputMode="decimal"
                    value={line.cost}
                    onChange={(event) =>
                      updateReceipt(setReceipt, line.lineId, {
                        cost: event.target.value,
                      })
                    }
                  />
                  {india ? (
                    <Field
                      label="GST slab basis points"
                      inputMode="numeric"
                      value={line.slab}
                      onChange={(event) =>
                        updateReceipt(setReceipt, line.lineId, {
                          slab: event.target.value,
                        })
                      }
                    />
                  ) : null}
                </div>
              );
            })}
            <Pill type="submit" disabled={busy}>
              Post receipt
            </Pill>
          </form>
          {preview.ok ? (
            <BillMeter
              currency={workspace.practice.currency}
              {...preview.bill}
            />
          ) : (
            <Type variant="caption">{preview.message}</Type>
          )}
        </Sheet>
      ) : null}
      {order.open && !canPost ? (
        <Type variant="body">This role cannot post a delivery.</Type>
      ) : null}
      {posted ? (
        <div className="grid gap-3">
          <BillMeter
            currency={workspace.practice.currency}
            computedMinor={posted.computedMinor}
            printedMinor={posted.printedBillMinor}
            toleranceMinor={posted.toleranceMinor}
            absoluteGapMinor={posted.absoluteGapMinor}
            insideTolerance={posted.insideTolerance}
          />
          {posted.lines.map((line) => {
            const item = catalog.find(
              (entry) => entry.id === line.catalogItemId,
            );
            return (
              <Type key={line.id} variant="body">
                {item?.name ?? "Material"}: {String(line.buyPacks)} packs
                recorded as {String(line.clinicalUnits)}{" "}
                {item?.clinicalUnit ?? "units"}.
              </Type>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function readDraft(
  lines: readonly DraftLine[],
): { catalogItemId: string; orderedPacks: number }[] | null {
  const parsed = [];
  for (const line of lines) {
    const packs = parseNonNegativeInt(line.packs);
    if (line.catalogItemId === "" || packs === null || packs <= 0) return null;
    parsed.push({ catalogItemId: line.catalogItemId, orderedPacks: packs });
  }
  return parsed.length === 0 ? null : parsed;
}

function readReceiptForm(
  lines: readonly ReceiptLine[],
  printed: string,
  exponent: number,
  india: boolean,
): {
  printedMinor: number;
  lines: {
    lineId: string;
    buyPacks: number;
    lotCode: string;
    expiryDate: string;
    packCostMinor: number;
    slabBasisPoints?: number;
  }[];
} | null {
  const printedMinor = parseMajor(printed, exponent);
  if (printedMinor === null) return null;
  const parsed = [];
  for (const line of lines) {
    if (line.packs.trim() === "" || line.packs.trim() === "0") continue;
    const packs = parseNonNegativeInt(line.packs);
    const cost = parseMajor(line.cost, exponent);
    const slab = parseNonNegativeInt(line.slab);
    if (packs === null || packs <= 0 || cost === null) return null;
    if (line.lotCode.trim() === "" || !/^\d{4}-\d{2}-\d{2}$/.test(line.expiry))
      return null;
    if (india && slab === null) return null;
    parsed.push({
      lineId: line.lineId,
      buyPacks: packs,
      lotCode: line.lotCode.trim(),
      expiryDate: line.expiry,
      packCostMinor: cost,
      ...(india && slab !== null ? { slabBasisPoints: slab } : {}),
    });
  }
  if (parsed.length === 0) return null;
  return { printedMinor, lines: parsed };
}

function buildReceiptPreview(
  practice: Parameters<typeof previewDeliveryBill>[0]["practice"],
  rates: readonly TaxRateRecord[],
  catalog: readonly CatalogItem[],
  order: PurchaseOrder,
  lines: readonly ReceiptLine[],
  printed: string,
  supplierState: string,
  india: boolean,
) {
  const printedMinor = parseMajor(printed, practice.minorUnitExponent);
  if (printedMinor === null)
    return {
      ok: false as const,
      message: "Enter the printed total to compare it.",
    };
  const ready = [];
  for (const line of lines) {
    if (line.packs.trim() === "" || line.packs.trim() === "0") continue;
    const source = order.lines.find((entry) => entry.id === line.lineId);
    const item = catalog.find((entry) => entry.id === source?.catalogItemId);
    const packs = parseNonNegativeInt(line.packs);
    const cost = parseMajor(line.cost, practice.minorUnitExponent);
    const slab = parseNonNegativeInt(line.slab);
    if (item === undefined || packs === null || packs <= 0 || cost === null) {
      return {
        ok: false as const,
        message:
          "Complete the lines you are receiving to see the computed total.",
      };
    }
    ready.push({
      taxCategory: item.taxCategory,
      buyPacks: packs,
      packCostMinor: cost,
      slabBasisPoints: india ? slab : null,
    });
  }
  if (ready.length === 0)
    return { ok: false as const, message: "Enter the packs to receive." };
  return previewDeliveryBill({
    practice,
    rates,
    supplierState,
    printedMinor,
    lines: ready,
  });
}

function orderState(order: PurchaseOrder): string {
  const received = order.lines.reduce(
    (sum, line) => sum + line.receivedPacks,
    0,
  );
  if (received === 0) return "Draft";
  if (order.open) return "Part received";
  return "Received";
}

function supplierLabel(
  suppliers: readonly SupplierRecord[],
  supplierId: string,
  fallback: string,
): string {
  return (
    suppliers.find((supplier) => supplier.id === supplierId)?.name ?? fallback
  );
}

function updateLine(
  setLines: (
    value: DraftLine[] | ((current: DraftLine[]) => DraftLine[]),
  ) => void,
  key: string,
  patch: Partial<DraftLine>,
) {
  setLines((current) =>
    current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
  );
}

function updateReceipt(
  setLines: (
    value: ReceiptLine[] | ((current: ReceiptLine[]) => ReceiptLine[]),
  ) => void,
  lineId: string,
  patch: Partial<ReceiptLine>,
) {
  setLines((current) =>
    current.map((line) =>
      line.lineId === lineId ? { ...line, ...patch } : line,
    ),
  );
}
