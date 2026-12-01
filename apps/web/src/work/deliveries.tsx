import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { formatInstant } from "../site/format";
import { api, messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { BillMeter } from "./bill-meter";
import { Notice, SelectField } from "./fields";
import {
  loadCatalog,
  loadDeliveries,
  packSentence,
  parseDeliveryPayload,
  previewDeliveryBill,
  roomName,
  type CatalogItem,
  type Delivery,
} from "./clinic";
import { canManageStock, signedInSeesSettings } from "./labels";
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

type DraftLine = {
  key: string;
  catalogItemId: string;
  packs: string;
  lotCode: string;
  expiry: string;
  cost: string;
  slab: string;
};

export function DeliveriesPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [rates, setRates] = useState<TaxRateRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [printed, setPrinted] = useState("");
  const [supplierState, setSupplierState] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState<Delivery | null>(null);
  const [newSupplier, setNewSupplier] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadDeliveries(),
      loadCatalog(),
      api<unknown>("/api/rooms").then(parseRooms),
      api<unknown>("/api/suppliers").then(parseSuppliers),
      api<unknown>("/api/tax-rates").then(parseTaxRates),
    ])
      .then(
        ([
          nextDeliveries,
          nextCatalog,
          nextRooms,
          nextSuppliers,
          nextRates,
        ]) => {
          if (!live) return;
          setDeliveries(nextDeliveries);
          setCatalog(nextCatalog);
          setRooms(nextRooms);
          setSuppliers(nextSuppliers);
          setRates(nextRates);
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
  }, [workspace, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  const canView = sessionCan(workspace.session, workspace.roles, "stock.view");
  const canPost = sessionCan(
    workspace.session,
    workspace.roles,
    "receipt.post",
  );
  if (!canView)
    return (
      <EmptyState
        title="Deliveries are hidden"
        description="This role cannot view stock."
      />
    );
  if (deliveries === null && error === null)
    return <Type variant="body">Loading deliveries.</Type>;
  if (deliveries === null)
    return (
      <EmptyState
        title="Deliveries did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const practice = workspace.practice;
  const india = practice.country === "IN";
  const showSettings = signedInSeesSettings(workspace.session.staff.roleId);
  const canManage = canManageStock(workspace.session, workspace.roles);
  const preview = buildPreview(
    practice,
    rates,
    catalog,
    lines,
    printed,
    supplierState,
    india,
  );
  const ready = suppliers.length > 0 && rooms.length > 0 && catalog.length > 0;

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
    const parsed = readDelivery(
      catalog,
      lines,
      printed,
      practice.minorUnitExponent,
      india,
    );
    if (
      supplierId === "" ||
      roomId === "" ||
      parsed === null ||
      (india && supplierState.trim() === "")
    ) {
      setError(
        `Choose a ${words.supplier.toLowerCase()} and a ${words.room.toLowerCase()}, then complete each line.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    const body = {
      supplierId,
      roomId,
      printedBillMinor: parsed.printedMinor,
      ...(india ? { supplierState: supplierState.trim() } : {}),
      lines: parsed.lines,
    };
    void api<unknown>("/api/deliveries", { method: "POST", body })
      .then(parseDeliveryPayload)
      .then((delivery) => {
        setPosted(delivery);
        setLines([blankLine()]);
        setPrinted("");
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
          Receive
        </Type>
        <Type variant="body" tone="secondary">
          Type the delivery note. The practice API converts packs into clinical
          units and prices the tax.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {posted ? (
        <div className="grid gap-3">
          <BillMeter currency={practice.currency} {...meterProps(posted)} />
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
      {canPost && ready ? (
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
              label={`Printed total (${practice.currency})`}
              inputMode="decimal"
              value={printed}
              onChange={(event) => setPrinted(event.target.value)}
            />
            {lines.map((line, index) => (
              <LineFields
                key={line.key}
                line={line}
                catalog={catalog}
                india={india}
                currency={practice.currency}
                canRemove={lines.length > 1}
                onChange={(next) =>
                  setLines((current) =>
                    current.map((item) =>
                      item.key === line.key ? next : item,
                    ),
                  )
                }
                onRemove={() =>
                  setLines((current) =>
                    current.filter((item) => item.key !== line.key),
                  )
                }
                index={index}
              />
            ))}
            <div className="flex flex-wrap gap-3">
              <Pill
                variant="quiet"
                onClick={() => setLines((current) => [...current, blankLine()])}
              >
                Add line
              </Pill>
              <Pill type="submit" disabled={busy}>
                Post delivery
              </Pill>
            </div>
          </form>
          {preview.ok ? (
            <BillMeter
              currency={practice.currency}
              {...meterProps(preview.bill)}
            />
          ) : (
            <Type variant="caption">{preview.message}</Type>
          )}
        </Sheet>
      ) : null}
      {canPost && !ready ? (
        <Sheet className="grid gap-4 p-6">
          <EmptyState
            title="A delivery needs a few records first"
            description={`Add a ${words.supplier.toLowerCase()}, a ${words.room.toLowerCase()}, and a material. Packs are converted when the delivery is posted.`}
          />
          {canManage && suppliers.length === 0 ? (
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
          ) : null}
          {showSettings ? (
            <Link to="/app/settings" className="pill" data-variant="primary">
              Settings
            </Link>
          ) : (
            <Link to="/app/stock" className="pill" data-variant="primary">
              Stock
            </Link>
          )}
        </Sheet>
      ) : null}
      {!canPost ? (
        <Type variant="body">
          This role can read deliveries and cannot post one.
        </Type>
      ) : null}
      <div className="grid gap-3">
        {deliveries.length === 0 ? (
          <EmptyState title="No deliveries yet" />
        ) : null}
        {[...deliveries].reverse().map((delivery) => (
          <Sheet key={delivery.id} className="grid gap-3 p-6">
            <Type variant="label">
              {supplierName(suppliers, delivery.supplierId, words.supplier)}
            </Type>
            <Type variant="caption">
              {roomName(rooms, delivery.roomId)} ·{" "}
              {formatInstant(delivery.createdAt)}
            </Type>
            <BillMeter currency={practice.currency} {...meterProps(delivery)} />
            {delivery.lines.map((line) => {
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
          </Sheet>
        ))}
      </div>
    </div>
  );
}

function LineFields({
  line,
  catalog,
  india,
  currency,
  canRemove,
  onChange,
  onRemove,
  index,
}: {
  line: DraftLine;
  catalog: readonly CatalogItem[];
  india: boolean;
  currency: string;
  canRemove: boolean;
  onChange: (line: DraftLine) => void;
  onRemove: () => void;
  index: number;
}) {
  const words = useWords();
  const item = catalog.find((entry) => entry.id === line.catalogItemId);
  const packs = parseNonNegativeInt(line.packs);
  return (
    <div className="grid gap-3 border-t border-hairline pt-4">
      <Type variant="label">Line {String(index + 1)}</Type>
      <SelectField
        label="Material"
        value={line.catalogItemId}
        onChange={(event) =>
          onChange({ ...line, catalogItemId: event.target.value })
        }
      >
        <option value="">Choose</option>
        {catalog.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}
          </option>
        ))}
      </SelectField>
      {item ? (
        <Type variant="caption">
          {packSentence(
            packs !== null && packs > 0 ? packs : 1,
            item.packSize,
            item.clinicalUnit,
          )}
        </Type>
      ) : null}
      <Field
        label="Packs"
        inputMode="numeric"
        value={line.packs}
        onChange={(event) => onChange({ ...line, packs: event.target.value })}
      />
      <Field
        label={`${words.lot} code`}
        mono
        value={line.lotCode}
        onChange={(event) => onChange({ ...line, lotCode: event.target.value })}
      />
      <Field
        label="Expiry"
        type="date"
        value={line.expiry}
        onChange={(event) => onChange({ ...line, expiry: event.target.value })}
      />
      <Field
        label={`Pack cost (${currency})`}
        inputMode="decimal"
        value={line.cost}
        onChange={(event) => onChange({ ...line, cost: event.target.value })}
      />
      {india ? (
        <Field
          label="GST slab basis points"
          inputMode="numeric"
          value={line.slab}
          onChange={(event) => onChange({ ...line, slab: event.target.value })}
        />
      ) : null}
      {canRemove ? (
        <Pill variant="quiet" onClick={onRemove}>
          Remove line
        </Pill>
      ) : null}
    </div>
  );
}

function blankLine(): DraftLine {
  return {
    key: crypto.randomUUID(),
    catalogItemId: "",
    packs: "1",
    lotCode: "",
    expiry: "",
    cost: "",
    slab: "",
  };
}

function readDelivery(
  catalog: readonly CatalogItem[],
  lines: readonly DraftLine[],
  printed: string,
  exponent: number,
  india: boolean,
): {
  printedMinor: number;
  lines: {
    catalogItemId: string;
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
    const item = catalog.find((entry) => entry.id === line.catalogItemId);
    const packs = parseNonNegativeInt(line.packs);
    const cost = parseMajor(line.cost, exponent);
    const slab = parseNonNegativeInt(line.slab);
    if (item === undefined || packs === null || packs <= 0 || cost === null)
      return null;
    if (line.lotCode.trim() === "" || !/^\d{4}-\d{2}-\d{2}$/.test(line.expiry))
      return null;
    if (india && slab === null) return null;
    parsed.push({
      catalogItemId: item.id,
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

function buildPreview(
  practice: {
    country: string;
    state: string;
    currency: string;
    minorUnitExponent: number;
    billToleranceMinor: number;
    id: string;
    code: string;
    legalName: string;
    tradingName: string;
    documentAddress: string;
  },
  rates: readonly TaxRateRecord[],
  catalog: readonly CatalogItem[],
  lines: readonly DraftLine[],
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
    const item = catalog.find((entry) => entry.id === line.catalogItemId);
    const packs = parseNonNegativeInt(line.packs);
    const cost = parseMajor(line.cost, practice.minorUnitExponent);
    const slab = parseNonNegativeInt(line.slab);
    if (item === undefined || packs === null || packs <= 0 || cost === null) {
      return {
        ok: false as const,
        message: "Complete each line to see the computed total.",
      };
    }
    ready.push({
      taxCategory: item.taxCategory,
      buyPacks: packs,
      packCostMinor: cost,
      slabBasisPoints: india ? slab : null,
    });
  }
  return previewDeliveryBill({
    practice,
    rates,
    supplierState,
    printedMinor,
    lines: ready,
  });
}

function meterProps(source: {
  computedMinor: number;
  toleranceMinor: number;
  absoluteGapMinor: number;
  insideTolerance: boolean;
  printedMinor?: number;
  printedBillMinor?: number;
}) {
  return {
    computedMinor: source.computedMinor,
    printedMinor: source.printedMinor ?? source.printedBillMinor ?? 0,
    toleranceMinor: source.toleranceMinor,
    absoluteGapMinor: source.absoluteGapMinor,
    insideTolerance: source.insideTolerance,
  };
}

function supplierName(
  suppliers: readonly { id: string; name: string }[],
  supplierId: string | null,
  fallback: string,
): string {
  if (supplierId === null) return fallback;
  return (
    suppliers.find((supplier) => supplier.id === supplierId)?.name ?? fallback
  );
}
