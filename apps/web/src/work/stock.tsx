import {
  inDateClinicalUnits,
  materialClassLabels,
  materialClasses,
  needsReorder,
  type MaterialClass,
} from "@dentax/domain";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { EmptyState, Field, Pill, Sheet, Type, cn } from "../ui";
import { formatBasisPoints } from "../site/format";
import { api, messageOf, resourcePath } from "./api";
import { sessionCan, useWords } from "./access";
import { ChoiceButton, Notice, SelectField } from "./fields";
import {
  EXPIRY_WARNING_DAYS,
  addCivilDays,
  civilToday,
  loadCatalog,
  loadLots,
  packSentence,
  parseCatalogPayload,
  roomName,
  toStockLot,
  type CatalogBody,
  type CatalogItem,
  type LotItem,
} from "./clinic";
import { signedInSeesSettings } from "./labels";
import { parseNonNegativeInt } from "./numbers";
import { useClinical } from "./offline";
import { useWork } from "./session";
import {
  parseRooms,
  parseTaxRates,
  type RoomRecord,
  type TaxRateRecord,
} from "./types";

type StockFilter = "low" | "expiring" | "quarantined";

export function StockPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [lots, setLots] = useState<LotItem[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [rates, setRates] = useState<TaxRateRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<StockFilter, boolean>>({
    low: false,
    expiring: false,
    quarantined: false,
  });
  const [classFilter, setClassFilter] = useState<MaterialClass | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const itemParam = params.get("item") ?? "";
  const roomParam = params.get("room") ?? "";
  const today = civilToday();

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadCatalog(),
      loadLots(today),
      api<unknown>("/api/rooms").then(parseRooms),
      api<unknown>("/api/tax-rates").then(parseTaxRates),
    ])
      .then(([catalog, nextLots, nextRooms, nextRates]) => {
        if (!live) return;
        setItems(catalog);
        setLots(nextLots);
        setRooms(nextRooms);
        setRates(nextRates);
        if (itemParam !== "" && catalog.some((item) => item.id === itemParam))
          setSelectedId(itemParam);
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
  }, [workspace, revision, today, itemParam, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  const canView = sessionCan(workspace.session, workspace.roles, "stock.view");
  const canManage = sessionCan(
    workspace.session,
    workspace.roles,
    "stock.manage",
  );
  if (!canView)
    return (
      <EmptyState
        title="Stock is hidden"
        description="This role cannot view stock."
      />
    );
  if (items === null && error === null)
    return <Type variant="body">Loading stock.</Type>;
  if (items === null)
    return (
      <EmptyState
        title="Stock did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const horizon = addCivilDays(today, EXPIRY_WARNING_DAYS);
  const practiceId = workspace.practice.id;
  const rows = items
    .map((item) => ({
      item,
      onHand: onHandUnits(item, lots, practiceId, rooms, today),
      low: false,
      expiring: itemExpiring(item, lots, horizon),
      quarantined: itemQuarantined(item, lots),
    }))
    .map((row) => ({
      ...row,
      low: needsReorder(row.onHand, row.item.reorderLevel),
    }));
  const active = filters.low || filters.expiring || filters.quarantined;
  const needle = query.trim().toLocaleLowerCase();
  const visible = rows.filter((row) => {
    if (needle !== "") {
      const lotHit = lots.some(
        (lot) =>
          lot.catalogItemId === row.item.id &&
          lot.lotCode.toLocaleLowerCase().includes(needle),
      );
      const nameHit = row.item.name.toLocaleLowerCase().includes(needle);
      const gtinHit = row.item.gtin !== null && row.item.gtin.includes(needle);
      if (!nameHit && !gtinHit && !lotHit) return false;
    }
    const classMatch =
      classFilter === "" || row.item.materialClass === classFilter;
    if (!classMatch) return false;
    if (!active) return true;
    return (
      (filters.low && row.low) ||
      (filters.expiring && row.expiring) ||
      (filters.quarantined && row.quarantined)
    );
  });
  const selected =
    selectedId === "new"
      ? null
      : (items.find((item) => item.id === selectedId) ?? null);
  const room = rooms.find((entry) => entry.id === roomParam) ?? null;
  const visibleRows =
    room === null
      ? visible
      : visible.filter(
          (row) =>
            row.item.id === itemParam ||
            lots.some(
              (lot) =>
                lot.catalogItemId === row.item.id &&
                lot.roomId === room.id &&
                lot.clinicalUnits > 0,
            ),
        );
  const selectedLots =
    selected === null
      ? []
      : lots.filter(
          (lot) =>
            lot.catalogItemId === selected.id &&
            lot.clinicalUnits > 0 &&
            (room === null || lot.roomId === room.id),
        );

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Stock
        </Type>
        <Type variant="body" tone="secondary">
          Reorder levels are clinical units. Expiring means a{" "}
          {words.lot.toLowerCase()} in the next {String(EXPIRY_WARNING_DAYS)}{" "}
          days.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <div className="flex flex-wrap items-end gap-3">
        <Field
          className="min-w-0 flex-1"
          label="Search materials"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {canManage ? (
          <Pill
            onClick={() => {
              setSelectedId("new");
            }}
          >
            New material
          </Pill>
        ) : null}
      </div>
      <SelectField
        label="Clinical class"
        value={classFilter}
        onChange={(event) =>
          setClassFilter(isClass(event.target.value) ? event.target.value : "")
        }
      >
        <option value="">Every class</option>
        {materialClasses.map((materialClass) => (
          <option key={materialClass} value={materialClass}>
            {materialClassLabels[materialClass]}
          </option>
        ))}
      </SelectField>
      <div
        role="group"
        aria-label="Stock filters"
        className="flex flex-wrap gap-2"
      >
        <ChoiceButton
          pressed={filters.low}
          onClick={() => toggleFilter(setFilters, "low")}
        >
          Low
        </ChoiceButton>
        <ChoiceButton
          pressed={filters.expiring}
          onClick={() => toggleFilter(setFilters, "expiring")}
        >
          Expiring
        </ChoiceButton>
        <ChoiceButton
          pressed={filters.quarantined}
          onClick={() => toggleFilter(setFilters, "quarantined")}
        >
          Quarantined
        </ChoiceButton>
      </div>
      <div className="grid items-start gap-6 min-[960px]:grid-cols-2">
        <div className="grid gap-3">
          {room !== null ? (
            <Type variant="caption">
              Showing {room.name}.{" "}
              <Link to="/app/stock">Show every {words.room.toLowerCase()}</Link>
            </Type>
          ) : null}
          {visibleRows.length === 0 ? (
            <EmptyState
              title="No materials match"
              description="Try another name, code, or filter."
            />
          ) : null}
          {visibleRows.map((row) => (
            <button
              key={row.item.id}
              type="button"
              aria-pressed={selectedId === row.item.id}
              onClick={() => setSelectedId(row.item.id)}
              className={cn(
                "sheet grid min-h-12 gap-1 p-4 text-left",
                selectedId === row.item.id && "border-accent",
              )}
            >
              <Type variant="label">{row.item.name}</Type>
              <Type variant="caption">
                {materialClassLabels[row.item.materialClass]}
              </Type>
              <Type variant="mono">
                {String(row.onHand)} {row.item.clinicalUnit} in date
              </Type>
              <Type variant="caption">
                Reorder at {String(row.item.reorderLevel)}{" "}
                {row.item.clinicalUnit}.{" "}
                {packSentence(1, row.item.packSize, row.item.clinicalUnit)}
              </Type>
              <div className="flex flex-wrap gap-3">
                {row.low ? (
                  <Type variant="caption" tone="warning">
                    Low
                  </Type>
                ) : null}
                {row.expiring ? (
                  <Type variant="caption" tone="warning">
                    Expiring
                  </Type>
                ) : null}
                {row.quarantined ? (
                  <Type variant="caption" tone="quarantine">
                    Quarantined
                  </Type>
                ) : null}
                {row.item.highRisk ? (
                  <Type variant="caption">High risk</Type>
                ) : null}
              </div>
            </button>
          ))}
        </div>
        <div className="grid gap-4">
          {selectedId === null ? (
            <EmptyState
              title="Select a material"
              description="The lot list and the item editor open here."
            />
          ) : null}
          {selectedId !== null && canManage ? (
            <ItemEditor
              key={selectedId}
              item={selected}
              country={workspace.practice.country}
              rates={rates}
              onSaved={(id) => {
                setSelectedId(id);
                bump();
              }}
              onRemoved={() => {
                setSelectedId(null);
                bump();
              }}
            />
          ) : null}
          {selected !== null ? (
            <Sheet className="grid gap-3 p-6">
              <Type as="h2" variant="section">
                {words.lots}
              </Type>
              {selectedLots.length === 0 ? (
                <Type variant="body">No quantity is on hand.</Type>
              ) : null}
              {selectedLots.map((lot) => (
                <div
                  key={lot.id}
                  className={cn(
                    "grid gap-1 rounded-field border border-hairline p-3",
                    (lot.expired || lot.quarantined) && "bg-quarantine-wash",
                  )}
                >
                  <Type
                    variant="mono"
                    tone={
                      lot.expired || lot.quarantined ? "quarantine" : "inherit"
                    }
                  >
                    {lot.lotCode}
                  </Type>
                  <Type variant="body">
                    {String(lot.clinicalUnits)} {selected.clinicalUnit}
                  </Type>
                  <Type variant="caption">
                    {roomName(rooms, lot.roomId)} · Expiry {lot.expiryDate}
                    {lot.expired ? " · Expired" : ""}
                    {lot.quarantined ? " · Quarantined" : ""}
                  </Type>
                  {canManage ? (
                    <WriteOffForm lotId={lot.id} onDone={bump} />
                  ) : null}
                </div>
              ))}
            </Sheet>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ItemEditor({
  item,
  country,
  rates,
  onSaved,
  onRemoved,
}: {
  item: CatalogItem | null;
  country: string;
  rates: readonly TaxRateRecord[];
  onSaved: (id: string) => void;
  onRemoved: () => void;
}) {
  const { workspace } = useWork();
  const [name, setName] = useState(item?.name ?? "");
  const [packSize, setPackSize] = useState(
    item === null ? "1" : String(item.packSize),
  );
  const [clinicalUnit, setClinicalUnit] = useState(item?.clinicalUnit ?? "");
  const [taxCategory, setTaxCategory] = useState<"medicine" | "standard">(
    item?.taxCategory ?? "standard",
  );
  const [materialClass, setMaterialClass] = useState<MaterialClass>(
    item?.materialClass ?? "restorative",
  );
  const [reorderLevel, setReorderLevel] = useState(
    item === null ? "0" : String(item.reorderLevel),
  );
  const [gtin, setGtin] = useState(item?.gtin ?? "");
  const [highRisk, setHighRisk] = useState(item?.highRisk ?? false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const rate = rates.find(
    (row) => row.country === country && row.category === taxCategory,
  );
  const showSettings =
    workspace?.session.staff !== null &&
    signedInSeesSettings(workspace?.session.staff?.roleId ?? null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = readCatalog(
      name,
      packSize,
      clinicalUnit,
      taxCategory,
      materialClass,
      reorderLevel,
      gtin,
      highRisk,
    );
    if (body === null) {
      setError("Check the name, pack size, clinical unit, and reorder level.");
      return;
    }
    setBusy(true);
    setError(null);
    const request =
      item === null
        ? api<unknown>("/api/catalog", { method: "POST", body })
        : api<unknown>(resourcePath("/api/catalog", item.id), {
            method: "PATCH",
            body,
          });
    void request
      .then(parseCatalogPayload)
      .then((saved) => onSaved(saved.id))
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  return (
    <Sheet className="grid gap-4 p-6">
      <Type as="h2" variant="section">
        {item === null ? "New material" : item.name}
      </Type>
      <form className="grid gap-4" onSubmit={submit}>
        <Field
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="Pack size"
          hint="Clinical units in one pack."
          inputMode="numeric"
          value={packSize}
          onChange={(event) => setPackSize(event.target.value)}
        />
        <Field
          label="Clinical unit"
          hint="The unit counted at the chair."
          value={clinicalUnit}
          onChange={(event) => setClinicalUnit(event.target.value)}
        />
        <SelectField
          label="Clinical class"
          value={materialClass}
          onChange={(event) =>
            setMaterialClass(
              isClass(event.target.value) ? event.target.value : "restorative",
            )
          }
        >
          {materialClasses.map((value) => (
            <option key={value} value={value}>
              {materialClassLabels[value]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Tax category"
          hint={
            rate === undefined
              ? "The practice rate is used when a delivery is posted."
              : `${rate.label}, ${formatBasisPoints(rate.basisPoints)}.`
          }
          value={taxCategory}
          onChange={(event) =>
            setTaxCategory(
              event.target.value === "medicine" ? "medicine" : "standard",
            )
          }
        >
          <option value="medicine">Medicine</option>
          <option value="standard">Standard</option>
        </SelectField>
        <Field
          label="Reorder level"
          hint="Clinical units. At this level the material is low."
          inputMode="numeric"
          value={reorderLevel}
          onChange={(event) => setReorderLevel(event.target.value)}
        />
        <Field
          label="GTIN"
          hint="Optional. 13 digits, or 14 with a leading zero."
          mono
          value={gtin}
          onChange={(event) => setGtin(event.target.value)}
        />
        <label className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={highRisk}
            onChange={(event) => setHighRisk(event.target.checked)}
          />
          <span className="font-sans text-label font-medium">
            High risk, a second staff label confirms each dispense
          </span>
        </label>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <div className="flex flex-wrap gap-3">
          <Pill type="submit" disabled={busy}>
            {item === null ? "Add material" : "Save material"}
          </Pill>
          {item !== null ? (
            <Pill
              variant="quiet"
              disabled={busy}
              onClick={() => {
                if (!confirmRemove) {
                  setConfirmRemove(true);
                  return;
                }
                setBusy(true);
                void api(resourcePath("/api/catalog", item.id), {
                  method: "DELETE",
                })
                  .then(() => onRemoved())
                  .catch((caught: unknown) => {
                    setError(messageOf(caught));
                    setConfirmRemove(false);
                  })
                  .finally(() => setBusy(false));
              }}
            >
              {confirmRemove ? "Confirm remove" : "Remove material"}
            </Pill>
          ) : null}
        </div>
      </form>
      {showSettings ? (
        <Link
          to="/app/settings"
          className="font-sans text-label font-medium text-accent"
        >
          Tax rates live in settings
        </Link>
      ) : null}
    </Sheet>
  );
}

function readCatalog(
  name: string,
  packSize: string,
  clinicalUnit: string,
  taxCategory: "medicine" | "standard",
  materialClass: MaterialClass,
  reorderLevel: string,
  gtin: string,
  highRisk: boolean,
): CatalogBody | null {
  const packs = parseNonNegativeInt(packSize);
  const reorder = parseNonNegativeInt(reorderLevel);
  const trimmedName = name.trim();
  const unit = clinicalUnit.trim();
  if (
    trimmedName === "" ||
    unit === "" ||
    packs === null ||
    packs <= 0 ||
    reorder === null
  )
    return null;
  return {
    name: trimmedName,
    packSize: packs,
    clinicalUnit: unit,
    taxCategory,
    materialClass,
    gtin: gtin.trim() === "" ? null : gtin.trim(),
    reorderLevel: reorder,
    highRisk,
  };
}

function isClass(value: string): value is MaterialClass {
  return (materialClasses as readonly string[]).includes(value);
}

function WriteOffForm({
  lotId,
  onDone,
}: {
  lotId: string;
  onDone: () => void;
}) {
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("expired");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const units = parseNonNegativeInt(quantity);
    if (units === null || units <= 0) {
      setError("Enter the clinical units to write off.");
      return;
    }
    setBusy(true);
    setError(null);
    void api(`${resourcePath("/api/lots", lotId)}/write-off`, {
      method: "POST",
      body: { quantityClinicalUnits: units, reason },
    })
      .then(() => onDone())
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  return (
    <form className="mt-2 grid gap-3" onSubmit={submit}>
      <Field
        label="Write off"
        hint="Clinical units removed from this lot."
        inputMode="numeric"
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
      />
      <SelectField
        label="Reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      >
        <option value="expired">Expired</option>
        <option value="damaged">Damaged</option>
        <option value="opened_unused">Opened and unused</option>
        <option value="other">Other</option>
      </SelectField>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Pill type="submit" variant="quiet" disabled={busy}>
        Record wastage
      </Pill>
    </form>
  );
}

function toggleFilter(
  setFilters: (
    value:
      | Record<StockFilter, boolean>
      | ((
          current: Record<StockFilter, boolean>,
        ) => Record<StockFilter, boolean>),
  ) => void,
  key: StockFilter,
) {
  setFilters((current) => ({ ...current, [key]: !current[key] }));
}

function onHandUnits(
  item: CatalogItem,
  lots: readonly LotItem[],
  practiceId: string,
  rooms: readonly RoomRecord[],
  asOf: string,
): number {
  const stock = lots
    .filter((lot) => lot.catalogItemId === item.id && !lot.quarantined)
    .map((lot) => toStockLot(lot, practiceId));
  let total = 0;
  for (const room of rooms) {
    total += inDateClinicalUnits({
      lots: stock,
      material: item.id,
      practiceId,
      roomId: room.id,
      asOfDate: asOf,
    });
  }
  return total;
}

function itemExpiring(
  item: CatalogItem,
  lots: readonly LotItem[],
  horizon: string,
): boolean {
  return lots.some(
    (lot) =>
      lot.catalogItemId === item.id &&
      !lot.quarantined &&
      !lot.expired &&
      lot.clinicalUnits > 0 &&
      lot.expiryDate <= horizon,
  );
}

function itemQuarantined(item: CatalogItem, lots: readonly LotItem[]): boolean {
  return lots.some(
    (lot) =>
      lot.catalogItemId === item.id &&
      lot.clinicalUnits > 0 &&
      (lot.quarantined || lot.expired),
  );
}
