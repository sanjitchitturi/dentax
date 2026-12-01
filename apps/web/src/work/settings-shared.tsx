import { type ReactNode } from "react";
import { Sheet, Type } from "../ui";
import { ApiError, messageOf } from "./api";
import type { RoomRecord, SupplierRecord, TaxRateRecord } from "./types";

export type SettingsLists = {
  taxRates: TaxRateRecord[];
  rooms: RoomRecord[];
  suppliers: SupplierRecord[];
  roomsBlocked: string | null;
  suppliersBlocked: string | null;
  reload: () => Promise<void>;
};

export async function runOwned(
  expireOwner: (message: string) => void,
  setLocalError: (message: string | null) => void,
  action: () => Promise<void>,
): Promise<boolean> {
  setLocalError(null);
  try {
    await action();
    return true;
  } catch (caught) {
    if (caught instanceof ApiError && caught.code === "owner_required") {
      expireOwner(caught.message);
      return false;
    }
    setLocalError(messageOf(caught));
    return false;
  }
}

export function SettingsSection({
  id,
  title,
  hint,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <Sheet
      {...(id === undefined ? {} : { id })}
      className="grid gap-5 p-6 md:p-8"
    >
      <div>
        <Type as="h2" variant="section">
          {title}
        </Type>
        {hint ? (
          <Type variant="caption" className="mt-2">
            {hint}
          </Type>
        ) : null}
      </div>
      {children}
    </Sheet>
  );
}
