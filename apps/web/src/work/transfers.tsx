import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { api, messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { Notice, SelectField } from "./fields";
import {
  civilToday,
  loadGroup,
  loadLots,
  postTransfer,
  roomName,
  type GroupView,
  type LotItem,
} from "./clinic";
import { practiceTitle, signedInSeesSettings } from "./labels";
import { parseNonNegativeInt } from "./numbers";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { parseRooms, type RoomRecord } from "./types";

export function TransfersPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [lots, setLots] = useState<LotItem[] | null>(null);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [group, setGroup] = useState<GroupView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadLots(civilToday()),
      api<unknown>("/api/rooms").then(parseRooms),
      loadGroup(),
    ])
      .then(([nextLots, nextRooms, nextGroup]) => {
        if (!live) return;
        setLots(nextLots);
        setRooms(nextRooms);
        setGroup(nextGroup);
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
  }, [workspace, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "stock.manage")) {
    return (
      <EmptyState
        title="Transfers are hidden"
        description="This role cannot move stock."
      />
    );
  }
  if (lots === null && error === null)
    return <Type variant="body">Loading transfers.</Type>;
  if (lots === null)
    return (
      <EmptyState
        title="Transfers did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const available = lots.filter((lot) => lot.clinicalUnits > 0);
  const members = (group?.members ?? []).filter(
    (member) => member.practiceId !== workspace.practice.id,
  );
  const showSettings = signedInSeesSettings(workspace.session.staff.roleId);

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Transfers
        </Type>
        <Type variant="body" tone="secondary">
          A move keeps the {words.lot.toLowerCase()} code, the expiry, and the
          cost per clinical unit.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {status ? <Notice tone="status">{status}</Notice> : null}
      <MoveForm
        title={`Between ${words.rooms.toLowerCase()}`}
        lots={available}
        rooms={rooms}
        destinationRooms={rooms}
        practiceId={null}
        words={words}
        onDone={(message) => {
          setStatus(message);
          setError(null);
          bump();
        }}
        onError={(message) => {
          setError(message);
          setStatus(null);
        }}
      />
      <Sheet className="grid gap-4 p-6">
        <Type as="h2" variant="section">
          Between practices
        </Type>
        {group === null ? (
          <div className="grid gap-3">
            <Type variant="body">
              This practice is not in a group. A group is a record of member
              practices.
            </Type>
            {showSettings ? (
              <Link
                to="/app/settings"
                className="pill w-fit"
                data-variant="quiet"
              >
                Open settings
              </Link>
            ) : null}
          </div>
        ) : (
          <PracticeMove
            lots={available}
            sourceRooms={rooms}
            members={members.map((member) => ({
              id: member.practiceId,
              label: practiceTitle(member),
            }))}
            words={words}
            onDone={(message) => {
              setStatus(message);
              setError(null);
              bump();
            }}
            onError={(message) => {
              setError(message);
              setStatus(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function PracticeMove({
  lots,
  sourceRooms,
  members,
  words,
  onDone,
  onError,
}: {
  lots: LotItem[];
  sourceRooms: RoomRecord[];
  members: { id: string; label: string }[];
  words: ReturnType<typeof useWords>;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const { noteReachable, reportFailure } = useClinical();
  const [practiceId, setPracticeId] = useState(members[0]?.id ?? "");
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);

  useEffect(() => {
    if (practiceId === "") {
      setRooms([]);
      return;
    }
    let live = true;
    api<unknown>(`/api/group/practices/${encodeURIComponent(practiceId)}/rooms`)
      .then(parseRooms)
      .then((next) => {
        if (!live) return;
        setRooms(next);
        setRoomError(null);
        noteReachable();
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setRooms([]);
        setRoomError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [practiceId, noteReachable, reportFailure]);

  if (members.length === 0)
    return <Type variant="body">No other practice is in this group.</Type>;

  return (
    <div className="grid gap-4">
      <SelectField
        label="Receiving practice"
        value={practiceId}
        onChange={(event) => setPracticeId(event.target.value)}
      >
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.label}
          </option>
        ))}
      </SelectField>
      {roomError ? <Notice tone="alert">{roomError}</Notice> : null}
      <MoveForm
        title="Send clinical units"
        lots={lots}
        rooms={sourceRooms}
        destinationRooms={rooms}
        practiceId={practiceId}
        words={words}
        onDone={onDone}
        onError={onError}
      />
    </div>
  );
}

function MoveForm({
  title,
  lots,
  rooms,
  destinationRooms,
  practiceId,
  words,
  onDone,
  onError,
}: {
  title: string;
  lots: LotItem[];
  rooms: RoomRecord[];
  destinationRooms: RoomRecord[];
  practiceId: string | null;
  words: ReturnType<typeof useWords>;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const { noteReachable, reportFailure } = useClinical();
  const [lotId, setLotId] = useState(lots[0]?.id ?? "");
  const [quantity, setQuantity] = useState("1");
  const [roomId, setRoomId] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = lots.find((lot) => lot.id === lotId) ?? null;
  const choices = destinationRooms.filter(
    (room) => practiceId !== null || room.id !== selected?.roomId,
  );
  const choiceKey = choices.map((room) => room.id).join("\n");

  useEffect(() => {
    if (lots.some((lot) => lot.id === lotId)) return;
    setLotId(lots[0]?.id ?? "");
  }, [lots, lotId]);

  useEffect(() => {
    const ids = choiceKey === "" ? [] : choiceKey.split("\n");
    if (ids.includes(roomId)) return;
    setRoomId(ids[0] ?? "");
  }, [choiceKey, roomId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const units = parseNonNegativeInt(quantity);
    if (selected === null || roomId === "" || units === null || units <= 0) {
      onError("Choose a lot, a destination, and a quantity.");
      return;
    }
    setBusy(true);
    try {
      const body =
        practiceId === null
          ? {
              lotId: selected.id,
              quantityClinicalUnits: units,
              destinationRoomId: roomId,
            }
          : {
              lotId: selected.id,
              quantityClinicalUnits: units,
              destinationRoomId: roomId,
              destinationPracticeId: practiceId,
            };
      const result = await postTransfer(body);
      noteReachable();
      onDone(
        `Moved ${String(result.quantityClinicalUnits)} clinical units of ${result.lotCode}. Expiry ${result.expiryDate}. Cost per unit ${String(result.costPerClinicalUnitMinor)}.`,
      );
    } catch (caught) {
      reportFailure(caught);
      onError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet className="grid gap-4 p-6">
      <Type as="h2" variant="section">
        {title}
      </Type>
      {lots.length === 0 ? (
        <Type variant="body">No clinical units are on hand.</Type>
      ) : null}
      {lots.length > 0 ? (
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <SelectField
            label={words.lot}
            value={lotId}
            onChange={(event) => setLotId(event.target.value)}
          >
            {lots.map((lot) => (
              <option key={lot.id} value={lot.id}>
                {lot.itemName} · {lot.lotCode} ·{" "}
                {rooms.length === 0 ? lot.roomId : roomName(rooms, lot.roomId)}{" "}
                · {String(lot.clinicalUnits)}
              </option>
            ))}
          </SelectField>
          <Field
            label="Clinical units"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <SelectField
            label={`Destination ${words.room.toLowerCase()}`}
            value={roomId}
            onChange={(event) => setRoomId(event.target.value)}
          >
            {choices.length === 0 ? <option value="">None</option> : null}
            {choices.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </SelectField>
          <Pill type="submit" disabled={busy || roomId === ""}>
            {busy ? "Moving" : "Move"}
          </Pill>
        </form>
      ) : null}
    </Sheet>
  );
}
