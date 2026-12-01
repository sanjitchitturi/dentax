import { useEffect, useState, type FormEvent } from "react";
import { Dialog, Field, Pill, Type } from "../ui";
import { roomFieldError } from "../site/validate";
import { api, resourcePath } from "./api";
import { SelectField, Notice } from "./fields";
import { canManageStock, roomHeading, supplierHeading } from "./labels";
import { currencyCodeError } from "./numbers";
import {
  SettingsSection,
  runOwned,
  type SettingsLists,
} from "./settings-shared";
import { useWork } from "./session";
import type { RoomRecord, SupplierRecord } from "./types";

export function PlaceSettings({ lists }: { lists: SettingsLists }) {
  const { workspace, preferences } = useWork();
  if (workspace === null) return null;
  const canEdit = canManageStock(workspace.session, workspace.roles);
  return (
    <>
      {lists.roomsBlocked ? (
        <SettingsSection
          title={roomHeading(preferences.roomWord)}
          hint={lists.roomsBlocked}
        >
          <Type variant="body">This label cannot read rooms.</Type>
        </SettingsSection>
      ) : (
        <RoomsEditor
          rooms={lists.rooms}
          reload={lists.reload}
          canEdit={canEdit}
          heading={roomHeading(preferences.roomWord)}
        />
      )}
      {lists.suppliersBlocked ? (
        <SettingsSection
          title={supplierHeading(preferences.supplierWord)}
          hint={lists.suppliersBlocked}
        >
          <Type variant="body">This label cannot read suppliers.</Type>
        </SettingsSection>
      ) : (
        <SuppliersEditor
          suppliers={lists.suppliers}
          reload={lists.reload}
          canEdit={canEdit}
          heading={supplierHeading(preferences.supplierWord)}
          currency={workspace.practice.currency}
        />
      )}
    </>
  );
}

function RoomsEditor({
  rooms,
  reload,
  canEdit,
  heading,
}: {
  rooms: readonly RoomRecord[];
  reload: () => Promise<void>;
  canEdit: boolean;
  heading: string;
}) {
  const { expireOwner } = useWork();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = roomFieldError(name);
    if (message) {
      setError(message);
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/rooms", { method: "POST", body: { name: name.trim() } });
      setName("");
      await reload();
    });
    setPending(false);
    if (!ok) return;
  }

  return (
    <SettingsSection
      title={heading}
      hint={
        canEdit
          ? "Each name is a stock location."
          : "This label can read rooms and cannot change them."
      }
    >
      <div className="grid gap-4">
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {rooms.length === 0 ? <Type variant="body">No rooms yet.</Type> : null}
        {rooms.map((room) => (
          <RoomRow
            key={room.id}
            room={room}
            canEdit={canEdit}
            reload={reload}
          />
        ))}
        {canEdit ? (
          <form className="grid gap-4" noValidate onSubmit={onAdd}>
            <Field
              id="settings-new-room"
              label="New room"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Pill type="submit" disabled={pending}>
              Add room
            </Pill>
          </form>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function RoomRow({
  room,
  canEdit,
  reload,
}: {
  room: RoomRecord;
  canEdit: boolean;
  reload: () => Promise<void>;
}) {
  const { expireOwner } = useWork();
  const [name, setName] = useState(room.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setName(room.name), [room.name]);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = roomFieldError(name);
    if (message) {
      setError(message);
      return;
    }
    setPending(true);
    await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/rooms", room.id), {
        method: "PATCH",
        body: { name: name.trim() },
      });
      await reload();
    });
    setPending(false);
  }

  async function onDelete() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/rooms", room.id), { method: "DELETE" });
      await reload();
    });
    setPending(false);
    if (ok) setConfirming(false);
  }

  if (!canEdit) {
    return <Type variant="body">{room.name}</Type>;
  }

  return (
    <form
      className="grid gap-3 border-t border-hairline pt-4"
      noValidate
      onSubmit={onSave}
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Field
        id={`room-${room.id}`}
        label="Room name"
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="flex flex-wrap gap-3">
        <Pill type="submit" variant="quiet" disabled={pending}>
          Save room
        </Pill>
        <Pill
          variant="ghost"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Remove room
        </Pill>
      </div>
      <Dialog
        open={confirming}
        title="Remove this room"
        onClose={() => setConfirming(false)}
      >
        <div className="grid gap-5">
          <Type variant="body">
            Remove {room.name}. A room that still holds stock cannot be removed.
          </Type>
          <Pill disabled={pending} onClick={() => void onDelete()}>
            Remove room
          </Pill>
        </div>
      </Dialog>
    </form>
  );
}

function SuppliersEditor({
  suppliers,
  reload,
  canEdit,
  heading,
  currency,
}: {
  suppliers: readonly SupplierRecord[];
  reload: () => Promise<void>;
  canEdit: boolean;
  heading: string;
  currency: string;
}) {
  const { expireOwner } = useWork();
  const [name, setName] = useState("");
  const [supplierCurrency, setSupplierCurrency] = useState(currency);
  const [category, setCategory] = useState<"" | "medicine" | "standard">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === "" || name.trim().length > 80) {
      setError("Enter a name of 80 characters or fewer.");
      return;
    }
    const currencyMessage = currencyCodeError(supplierCurrency);
    if (currencyMessage) {
      setError(currencyMessage);
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/suppliers", {
        method: "POST",
        body: {
          name: name.trim(),
          currency: supplierCurrency.trim().toUpperCase(),
          defaultTaxCategory: category === "" ? null : category,
        },
      });
      setName("");
      setCategory("");
      await reload();
    });
    setPending(false);
    if (!ok) return;
  }

  return (
    <SettingsSection
      id="settings-suppliers"
      title={heading}
      hint={
        canEdit
          ? "Each one keeps a currency and a default tax category."
          : "This label can read suppliers and cannot change them."
      }
    >
      <div className="grid gap-4">
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {suppliers.length === 0 ? <Type variant="body">None yet.</Type> : null}
        {suppliers.map((supplier) => (
          <SupplierRow
            key={supplier.id}
            supplier={supplier}
            canEdit={canEdit}
            reload={reload}
          />
        ))}
        {canEdit ? (
          <form className="grid gap-4" noValidate onSubmit={onAdd}>
            <Field
              id="settings-new-supplier"
              label="Name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              id="settings-new-supplier-currency"
              label="Currency"
              maxLength={3}
              mono
              value={supplierCurrency}
              onChange={(event) =>
                setSupplierCurrency(event.target.value.toUpperCase())
              }
            />
            <CategorySelect
              id="settings-new-supplier-tax"
              value={category}
              onChange={setCategory}
            />
            <Pill type="submit" disabled={pending}>
              Add {heading === "Depots" ? "depot" : "supplier"}
            </Pill>
          </form>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function SupplierRow({
  supplier,
  canEdit,
  reload,
}: {
  supplier: SupplierRecord;
  canEdit: boolean;
  reload: () => Promise<void>;
}) {
  const { expireOwner } = useWork();
  const [name, setName] = useState(supplier.name);
  const [currency, setCurrency] = useState(supplier.currency);
  const [category, setCategory] = useState<"" | "medicine" | "standard">(
    supplier.defaultTaxCategory === "medicine" ||
      supplier.defaultTaxCategory === "standard"
      ? supplier.defaultTaxCategory
      : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setName(supplier.name);
    setCurrency(supplier.currency);
    setCategory(
      supplier.defaultTaxCategory === "medicine" ||
        supplier.defaultTaxCategory === "standard"
        ? supplier.defaultTaxCategory
        : "",
    );
  }, [supplier.currency, supplier.defaultTaxCategory, supplier.name]);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === "" || name.trim().length > 80) {
      setError("Enter a name of 80 characters or fewer.");
      return;
    }
    const currencyMessage = currencyCodeError(currency);
    if (currencyMessage) {
      setError(currencyMessage);
      return;
    }
    setPending(true);
    await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/suppliers", supplier.id), {
        method: "PATCH",
        body: {
          name: name.trim(),
          currency: currency.trim().toUpperCase(),
          defaultTaxCategory: category === "" ? null : category,
        },
      });
      await reload();
    });
    setPending(false);
  }

  async function onDelete() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/suppliers", supplier.id), {
        method: "DELETE",
      });
      await reload();
    });
    setPending(false);
    if (ok) setConfirming(false);
  }

  if (!canEdit) {
    return (
      <Type variant="body">
        {supplier.name} ({supplier.currency}
        {supplier.defaultTaxCategory ? `, ${supplier.defaultTaxCategory}` : ""})
      </Type>
    );
  }

  return (
    <form
      className="grid gap-3 border-t border-hairline pt-4"
      noValidate
      onSubmit={onSave}
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Field
        id={`supplier-${supplier.id}-name`}
        label="Name"
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        id={`supplier-${supplier.id}-currency`}
        label="Currency"
        maxLength={3}
        mono
        value={currency}
        onChange={(event) => setCurrency(event.target.value.toUpperCase())}
      />
      <CategorySelect
        id={`supplier-${supplier.id}-tax`}
        value={category}
        onChange={setCategory}
      />
      <div className="flex flex-wrap gap-3">
        <Pill type="submit" variant="quiet" disabled={pending}>
          Save
        </Pill>
        <Pill
          variant="ghost"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Remove
        </Pill>
      </div>
      <Dialog
        open={confirming}
        title="Remove this supplier"
        onClose={() => setConfirming(false)}
      >
        <div className="grid gap-5">
          <Type variant="body">Remove {supplier.name}.</Type>
          <Pill disabled={pending} onClick={() => void onDelete()}>
            Remove
          </Pill>
        </div>
      </Dialog>
    </form>
  );
}

function CategorySelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: "" | "medicine" | "standard";
  onChange: (value: "" | "medicine" | "standard") => void;
}) {
  return (
    <SelectField
      id={id}
      label="Default tax"
      value={value}
      onChange={(event) => {
        const next = event.target.value;
        onChange(next === "medicine" || next === "standard" ? next : "");
      }}
    >
      <option value="">None</option>
      <option value="medicine">Medicine</option>
      <option value="standard">Standard</option>
    </SelectField>
  );
}
