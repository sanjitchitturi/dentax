import {
  drawFifo,
  inDateClinicalUnits,
  normalizeGtin,
  type FifoFailure,
} from "@dentax/domain";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { EmptyState, Field, Pill, Sheet, Type, cn } from "../ui";
import { ApiError, api, messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { ChoiceButton, Notice, SelectField } from "./fields";
import {
  civilToday,
  loadCatalog,
  loadCatalogGtin,
  loadLots,
  postDispense,
  remainedText,
  roomName,
  searchMaterials,
  toStockLot,
  type CatalogItem,
  type LotItem,
} from "./clinic";
import { parseNonNegativeInt } from "./numbers";
import { useClinical } from "./offline";
import { isFastDigitRun } from "./scan";
import { useWork } from "./session";
import { parseRooms, type RoomRecord } from "./types";

export function DispensePage() {
  const { workspace, preferences } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure, saveDispense } =
    useClinical();
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [lots, setLots] = useState<LotItem[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<CatalogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [witnessId, setWitnessId] = useState("");
  const [busy, setBusy] = useState(false);
  const stamps = useRef<number[]>([]);
  const fieldRef = useRef<HTMLInputElement>(null);
  const today = civilToday();

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadCatalog(),
      loadLots(today),
      api<unknown>("/api/rooms").then(parseRooms),
    ])
      .then(([nextCatalog, nextLots, nextRooms]) => {
        if (!live) return;
        setCatalog(nextCatalog);
        setLots(nextLots);
        setRooms(nextRooms);
        setRoomId((current) => current ?? nextRooms[0]?.id ?? null);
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
  }, [workspace, revision, today, noteReachable, reportFailure]);

  useEffect(() => {
    fieldRef.current?.focus();
  }, []);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "dispense")) {
    return (
      <EmptyState
        title={`${words.action} is hidden`}
        description={`This role cannot ${words.action.toLowerCase()}.`}
      />
    );
  }
  if (catalog === null && error === null)
    return <Type variant="body">Loading the chair.</Type>;
  if (catalog === null)
    return (
      <EmptyState
        title="The chair did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const materials = catalog;
  const practiceId = workspace.practice.id;
  const staff = workspace.session.staff;
  const selected = catalog.find((item) => item.id === selectedId) ?? null;
  const units = parseNonNegativeInt(quantity);
  const roomLots =
    selected === null || roomId === null
      ? []
      : lots.filter(
          (lot) =>
            lot.catalogItemId === selected.id &&
            lot.roomId === roomId &&
            lot.clinicalUnits > 0,
        );
  const blocked = roomLots.filter((lot) => lot.expired || lot.quarantined);
  const stock = roomLots
    .filter((lot) => !lot.quarantined)
    .map((lot) => toStockLot(lot, workspace.practice.id));
  const drawn =
    selected === null || roomId === null || units === null || units <= 0
      ? null
      : drawFifo({
          lots: stock,
          material: selected.id,
          quantityClinicalUnits: units,
          asOfDate: today,
          practiceId: workspace.practice.id,
          roomId,
        });
  const available =
    selected === null || roomId === null
      ? 0
      : inDateClinicalUnits({
          lots: stock,
          material: selected.id,
          practiceId: workspace.practice.id,
          roomId,
          asOfDate: today,
        });
  const elsewhere = elsewhereUnits(
    selected,
    lots,
    rooms,
    roomId,
    workspace.practice.id,
    today,
  );
  const witnesses = workspace.staff.filter(
    (person) => person.id !== staff.id && !person.locked,
  );
  const needsWitness = selected?.highRisk === true;
  const canCommit =
    selected !== null &&
    roomId !== null &&
    drawn !== null &&
    drawn.ok &&
    (!needsWitness || witnessId !== "") &&
    !busy;

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    const value = query.trim();
    const recorded = stamps.current;
    stamps.current = [];
    const fast = preferences.barcodeWedge && isFastDigitRun(value, recorded);
    if (fast) {
      await receiveCode(value);
      return;
    }
    const found = searchMaterials(materials, value);
    applyMatches(found, null);
    setError(
      found.length === 0 && value !== "" ? "No material name matches." : null,
    );
  }

  async function receiveCode(value: string) {
    const normalized = normalizeGtin(value);
    if (!normalized.ok) {
      setMatches([]);
      setSelectedId(null);
      setError(gtinMessage(normalized.code));
      return;
    }
    try {
      const found = await loadCatalogGtin(normalized.value);
      noteReachable();
      applyMatches(found, normalized.value);
    } catch (caught) {
      reportFailure(caught);
      if (caught instanceof ApiError && caught.status === 0) {
        const local = materials.filter(
          (item) => item.gtin === normalized.value,
        );
        applyMatches(local, normalized.value);
        setError(
          local.length === 0
            ? "This chair is offline. No saved material uses that code."
            : "This chair is offline. The code was matched on this browser.",
        );
        return;
      }
      setError(messageOf(caught));
    }
  }

  function applyMatches(found: CatalogItem[], gtin: string | null) {
    setMatches(found);
    const only = found.length === 1 ? found[0] : undefined;
    setSelectedId(only === undefined ? null : only.id);
    if (gtin !== null && found.length === 0)
      setError("No material uses that code.");
    if (gtin !== null && found.length > 0) setError(null);
  }

  async function commit() {
    if (
      !canCommit ||
      selected === null ||
      roomId === null ||
      units === null ||
      drawn === null ||
      !drawn.ok
    )
      return;
    const key = crypto.randomUUID();
    const body = {
      catalogItemId: selected.id,
      roomId,
      quantityClinicalUnits: units,
      asOfDate: today,
      witnessId: selected.highRisk ? witnessId : null,
    };
    const next = drawn.value.draws[0];
    const nextLot =
      next === undefined
        ? ""
        : (lots.find((lot) => lot.id === next.lotId)?.lotCode ?? "");
    setBusy(true);
    setError(null);
    try {
      await postDispense(body, key);
      noteReachable();
      bump();
      setQuery("");
      setMatches([]);
      setSelectedId(null);
      setQuantity("1");
      setWitnessId("");
      fieldRef.current?.focus();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 0) {
        try {
          await saveDispense({
            idempotencyKey: key,
            practiceId,
            catalogItemId: body.catalogItemId,
            roomId: body.roomId,
            quantityClinicalUnits: body.quantityClinicalUnits,
            asOfDate: body.asOfDate,
            witnessId: body.witnessId,
            itemName: selected.name,
            clinicalUnit: selected.clinicalUnit,
            lotCode: nextLot,
            state: "pending",
          });
          setError(
            "This chair is offline. The dispense is saved on this browser.",
          );
        } catch (queueError) {
          setError(messageOf(queueError));
        }
        return;
      }
      if (
        caught instanceof ApiError &&
        (caught.code === "insufficient_in_date" ||
          caught.code === "none_in_date")
      ) {
        setError(
          `${remainedText(caught.remainingClinicalUnits, selected.clinicalUnit)} Nothing further was taken.`,
        );
        bump();
        return;
      }
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Used
        </Type>
        <Type variant="body" tone="secondary">
          Record what left stock, and which staff label took it.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {rooms.length === 0 ? (
        <EmptyState
          title={`Add a ${words.room.toLowerCase()} first`}
          description="The chair needs a room before it can take stock."
        />
      ) : null}
      {rooms.length > 0 ? (
        <div
          role="group"
          aria-label={words.rooms}
          className="flex flex-wrap gap-2"
        >
          {rooms.map((room) => (
            <ChoiceButton
              key={room.id}
              pressed={roomId === room.id}
              onClick={() => setRoomId(room.id)}
            >
              {room.name}
            </ChoiceButton>
          ))}
        </div>
      ) : null}
      <form className="grid gap-3" onSubmit={(event) => void onSearch(event)}>
        <Field
          ref={fieldRef}
          label="Material name"
          value={query}
          autoComplete="off"
          onChange={(event) => {
            const next = event.target.value;
            if (next.length < query.length) stamps.current = [];
            setQuery(next);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key.length !== 1) return;
            stamps.current.push(performance.now());
          }}
        />
        <Pill type="submit" variant="quiet">
          Find
        </Pill>
      </form>
      {matches.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {matches.map((item) => (
            <ChoiceButton
              key={item.id}
              pressed={selectedId === item.id}
              onClick={() => setSelectedId(item.id)}
            >
              {item.name}
            </ChoiceButton>
          ))}
        </div>
      ) : null}
      {selected !== null && roomId !== null ? (
        <Sheet className="grid gap-4 p-6">
          <div>
            <Type variant="label">{selected.name}</Type>
            <Type variant="caption">
              {roomName(rooms, roomId)} · {String(available)}{" "}
              {selected.clinicalUnit} in date
            </Type>
          </div>
          <div role="status" className="grid gap-2">
            {drawn !== null && drawn.ok ? (
              drawn.value.draws.map((draw, index) => {
                const lot = lots.find((item) => item.id === draw.lotId);
                return (
                  <div key={draw.lotId} className="grid gap-1">
                    <Type variant="caption" tone="accent">
                      {index === 0 ? "Next" : "Then"} {words.lot.toLowerCase()}
                    </Type>
                    <Type variant="mono" tone="accent">
                      {lot?.lotCode ?? "Recorded"}
                    </Type>
                    <Type variant="body">
                      {String(draw.clinicalUnits)} {selected.clinicalUnit}
                    </Type>
                  </div>
                );
              })
            ) : (
              <Type variant="body">
                {drawn === null
                  ? "Enter a quantity."
                  : drawFailure(drawn.code, available, selected.clinicalUnit)}
              </Type>
            )}
          </div>
          {blocked.length > 0 ? (
            <div className="grid gap-2">
              {blocked.map((lot) => (
                <div
                  key={lot.id}
                  className={cn(
                    "grid gap-1 rounded-field bg-quarantine-wash p-3",
                  )}
                >
                  <Type variant="mono" tone="quarantine">
                    {lot.lotCode}
                  </Type>
                  <Type variant="caption" tone="quarantine">
                    {lot.expired
                      ? "Expired. Blocked."
                      : "Quarantined. Blocked."}{" "}
                    {String(lot.clinicalUnits)} {selected.clinicalUnit}
                  </Type>
                </div>
              ))}
            </div>
          ) : null}
          {elsewhere > 0 ? (
            <Type variant="caption">
              {String(elsewhere)} {selected.clinicalUnit} in date in{" "}
              {elsewhereRooms(rooms, roomId) === 1
                ? `another ${words.room.toLowerCase()}`
                : `other ${words.rooms.toLowerCase()}`}
              .
            </Type>
          ) : null}
          <Field
            label="Clinical units"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          {needsWitness ? (
            <SelectField
              label="Confirming staff"
              value={witnessId}
              onChange={(event) => setWitnessId(event.target.value)}
            >
              <option value="">Choose</option>
              {witnesses.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.label}
                </option>
              ))}
            </SelectField>
          ) : null}
          {needsWitness && witnesses.length === 0 ? (
            <Type variant="caption">
              A different staff label has to confirm this item.
            </Type>
          ) : null}
          <Pill disabled={!canCommit} onClick={() => void commit()}>
            Record use
          </Pill>
        </Sheet>
      ) : null}
    </div>
  );
}

function gtinMessage(code: string): string {
  if (code === "check_digit") return "The check digit does not match.";
  if (code === "invalid_length")
    return "A scan needs 13 digits, or 14 digits with a leading zero.";
  return "A scan needs digits only.";
}

function drawFailure(
  code: FifoFailure,
  available: number,
  unit: string,
): string {
  if (code === "none_in_date")
    return "Expired and quarantined lots stay blocked.";
  if (code === "insufficient_in_date")
    return `${String(available)} ${unit} in date. That is short of the quantity.`;
  return "Enter a quantity of clinical units.";
}

function elsewhereUnits(
  selected: CatalogItem | null,
  lots: readonly LotItem[],
  rooms: readonly RoomRecord[],
  roomId: string | null,
  practiceId: string,
  asOf: string,
): number {
  if (selected === null || roomId === null) return 0;
  let total = 0;
  for (const room of rooms) {
    if (room.id === roomId) continue;
    const stock = lots
      .filter(
        (lot) =>
          lot.catalogItemId === selected.id &&
          lot.roomId === room.id &&
          !lot.quarantined,
      )
      .map((lot) => toStockLot(lot, practiceId));
    total += inDateClinicalUnits({
      lots: stock,
      material: selected.id,
      practiceId,
      roomId: room.id,
      asOfDate: asOf,
    });
  }
  return total;
}

function elsewhereRooms(
  rooms: readonly RoomRecord[],
  roomId: string | null,
): number {
  return rooms.filter((room) => room.id !== roomId).length;
}
