import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { ApiError, api, messageOf } from "./api";
import { Notice } from "./fields";
import { passphraseError } from "../site/validate";
import { canManageStock, signedInSeesSettings } from "./labels";
import { useWork } from "./session";
import { LocalSettings } from "./settings-local";
import { PeopleSettings } from "./settings-people";
import { PlaceSettings } from "./settings-places";
import { RecordSettings } from "./settings-record";
import {
  parseRooms,
  parseSuppliers,
  parseTaxRates,
  type RoomRecord,
  type SupplierRecord,
  type TaxRateRecord,
} from "./types";

export function WorkSettings() {
  const { workspace } = useWork();
  if (workspace === null) return null;
  const roleId = workspace.session.staff?.roleId ?? null;
  if (roleId !== null && !signedInSeesSettings(roleId)) {
    return (
      <EmptyState
        title="Settings stay closed"
        description="A dental nurse session does not open settings. Lock the screen and use a different label, or the owner passphrase from the lock screen."
      />
    );
  }
  if (!workspace.session.owner) {
    if (canManageStock(workspace.session, workspace.roles)) {
      return <PlacesOnlySettings />;
    }
    return <OwnerPassphrase />;
  }
  return <SettingsBody />;
}

function OwnerPassphrase() {
  const { elevate } = useWork();
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = passphraseError(passphrase);
    if (message) {
      setError(message);
      document.getElementById("owner-passphrase")?.focus();
      return;
    }
    setPending(true);
    setError(null);
    try {
      await elevate(passphrase);
      setPassphrase("");
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet className="grid max-w-reading gap-5 p-6 md:p-8">
      <Type as="h1" variant="title">
        Owner passphrase
      </Type>
      <Type variant="body" tone="secondary">
        Settings, staff, and export stay closed until the practice passphrase is
        accepted. A staff PIN is not enough, including for a principal.
      </Type>
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <Field
          id="owner-passphrase"
          label="Practice passphrase"
          type="password"
          name="passphrase"
          autoComplete="current-password"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={200}
          value={passphrase}
          hint="At least 8 characters."
          onChange={(event) => {
            setPassphrase(event.target.value);
            setError(null);
          }}
        />
        <Pill type="submit" disabled={pending}>
          {pending ? "Checking the passphrase" : "Continue"}
        </Pill>
      </form>
    </Sheet>
  );
}

function PlacesOnlySettings() {
  const { workspace } = useWork();
  const [taxRates, setTaxRates] = useState<TaxRateRecord[] | null>(null);
  const [rooms, setRooms] = useState<RoomRecord[] | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRecord[] | null>(null);
  const [roomsBlocked, setRoomsBlocked] = useState<string | null>(null);
  const [suppliersBlocked, setSuppliersBlocked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reloadLists() {
    const [taxPayload, roomResult, supplierResult] = await Promise.all([
      api<unknown>("/api/tax-rates"),
      loadGuarded("/api/rooms", parseRooms),
      loadGuarded("/api/suppliers", parseSuppliers),
    ]);
    setTaxRates(parseTaxRates(taxPayload));
    setRooms(roomResult.value);
    setSuppliers(supplierResult.value);
    setRoomsBlocked(roomResult.blocked);
    setSuppliersBlocked(supplierResult.blocked);
  }

  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        await reloadLists();
        if (!cancel) setError(null);
      } catch (caught) {
        if (!cancel) setError(messageOf(caught));
      }
    })();
    return () => {
      cancel = true;
    };
  }, [workspace?.practice.id]);

  if (workspace === null) return null;
  if (error && (taxRates === null || rooms === null || suppliers === null)) {
    return <Notice tone="alert">{error}</Notice>;
  }
  if (taxRates === null || rooms === null || suppliers === null) {
    return <Type variant="body">Loading rooms and suppliers.</Type>;
  }

  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <Type as="h1" variant="title">
          Rooms and suppliers
        </Type>
        <Type variant="body" tone="secondary">
          Add depots and rooms for goods-in and orders. Practice record, staff,
          tax, and export stay behind the owner passphrase below.
        </Type>
      </div>
      <PlaceSettings
        lists={{
          taxRates,
          rooms,
          suppliers,
          roomsBlocked,
          suppliersBlocked,
          reload: reloadLists,
        }}
      />
      <OwnerPassphrase />
    </div>
  );
}

async function loadGuarded<T>(
  path: string,
  parse: (payload: unknown) => T,
): Promise<{ value: T; blocked: string | null }> {
  try {
    return { value: parse(await api<unknown>(path)), blocked: null };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 403) {
      return {
        value: parse({ rooms: [], suppliers: [] }),
        blocked: caught.message,
      };
    }
    throw caught;
  }
}

function SettingsBody() {
  const { workspace } = useWork();
  const [taxRates, setTaxRates] = useState<TaxRateRecord[] | null>(null);
  const [rooms, setRooms] = useState<RoomRecord[] | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRecord[] | null>(null);
  const [roomsBlocked, setRoomsBlocked] = useState<string | null>(null);
  const [suppliersBlocked, setSuppliersBlocked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reloadLists() {
    const [taxPayload, roomResult, supplierResult] = await Promise.all([
      api<unknown>("/api/tax-rates"),
      loadGuarded("/api/rooms", parseRooms),
      loadGuarded("/api/suppliers", parseSuppliers),
    ]);
    setTaxRates(parseTaxRates(taxPayload));
    setRooms(roomResult.value);
    setSuppliers(supplierResult.value);
    setRoomsBlocked(roomResult.blocked);
    setSuppliersBlocked(supplierResult.blocked);
  }

  useEffect(() => {
    if (taxRates === null) return;
    const id = window.location.hash.replace("#", "");
    if (id === "") return;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [taxRates]);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        await reloadLists();
        if (!cancel) setError(null);
      } catch (caught) {
        if (!cancel) setError(messageOf(caught));
      }
    })();
    return () => {
      cancel = true;
    };
  }, [workspace?.practice.id, workspace?.session.owner]);

  if (workspace === null) return null;
  if (error && (taxRates === null || rooms === null || suppliers === null)) {
    return <Notice tone="alert">{error}</Notice>;
  }
  if (taxRates === null || rooms === null || suppliers === null) {
    return <Type variant="body">Loading settings.</Type>;
  }

  const lists = {
    taxRates,
    rooms,
    suppliers,
    roomsBlocked,
    suppliersBlocked,
    reload: reloadLists,
  };

  return (
    <div className="grid gap-8">
      <Type as="h1" variant="title">
        Settings
      </Type>
      <RecordSettings lists={lists} />
      <PlaceSettings lists={lists} />
      <PeopleSettings />
      <LocalSettings />
    </div>
  );
}
