import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Dialog, Type } from "../ui";
import { api, messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { loadCatalog, type CatalogItem } from "./clinic";
import { signedInSeesSettings } from "./labels";
import { useWork } from "./session";
import {
  parseRooms,
  parseSuppliers,
  type RoomRecord,
  type SupplierRecord,
} from "./types";

type Target = {
  id: string;
  label: string;
  hint: string;
  to: string;
};

export function CommandPalette({
  open,
  query,
  onQuery,
  onClose,
}: {
  open: boolean;
  query: string;
  onQuery: (value: string) => void;
  onClose: () => void;
}) {
  const { workspace } = useWork();
  const words = useWords();
  const navigate = useNavigate();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const staff = workspace?.session.staff ?? null;
  const canView =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "stock.view");
  const canDispense =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "dispense");
  const canPurchase =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "purchase.list");
  const canManage =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "stock.manage");
  const showSettings = staff !== null && signedInSeesSettings(staff.roleId);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || workspace === null || !canView) return;
    let live = true;
    const jobs: Promise<unknown>[] = [
      api<unknown>("/api/rooms")
        .then(parseRooms)
        .then((next) => {
          if (live) setRooms(next);
        }),
      loadCatalog().then((next) => {
        if (live) setItems(next);
      }),
    ];
    if (canPurchase || showSettings) {
      jobs.push(
        api<unknown>("/api/suppliers")
          .then(parseSuppliers)
          .then((next) => {
            if (live) setSuppliers(next);
          }),
      );
    }
    Promise.all(jobs).catch((caught: unknown) => {
      if (live) setError(messageOf(caught));
    });
    return () => {
      live = false;
    };
  }, [open, workspace, canView, canPurchase, showSettings]);

  const pages: Target[] = [
    { id: "page-home", label: "Home", hint: "Page", to: "/app" },
    ...(canDispense
      ? [
          {
            id: "page-dispense",
            label: words.action,
            hint: "Page",
            to: "/app/dispense",
          },
        ]
      : []),
    ...(canView
      ? [{ id: "page-stock", label: "Stock", hint: "Page", to: "/app/stock" }]
      : []),
    ...(canView
      ? [
          {
            id: "page-receive",
            label: "Receive",
            hint: "Page",
            to: "/app/deliveries",
          },
        ]
      : []),
    ...(canPurchase
      ? [
          {
            id: "page-orders",
            label: "Orders",
            hint: "Page",
            to: "/app/orders",
          },
        ]
      : []),
    ...(canPurchase
      ? [
          {
            id: "page-invoices",
            label: "Invoices",
            hint: "Page",
            to: "/app/invoices",
          },
        ]
      : []),
    ...(canView
      ? [
          {
            id: "page-recall",
            label: "Recall",
            hint: "Page",
            to: "/app/recall",
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            id: "page-transfers",
            label: "Transfers",
            hint: "Page",
            to: "/app/transfers",
          },
        ]
      : []),
    ...(canView
      ? [
          {
            id: "page-reports",
            label: "Reports",
            hint: "Page",
            to: "/app/reports",
          },
        ]
      : []),
    ...(canView
      ? [
          {
            id: "page-activity",
            label: "Activity",
            hint: "Page",
            to: "/app/activity",
          },
        ]
      : []),
    ...(showSettings
      ? [
          {
            id: "page-settings",
            label: "Settings",
            hint: "Page",
            to: "/app/settings",
          },
        ]
      : []),
  ];
  const directory: Target[] = [
    ...(canView
      ? rooms.map((room) => ({
          id: `room-${room.id}`,
          label: room.name,
          hint: words.room,
          to: `/app/stock?room=${encodeURIComponent(room.id)}`,
        }))
      : []),
    ...(canView
      ? items.map((item) => ({
          id: `item-${item.id}`,
          label: item.name,
          hint: "Material",
          to: `/app/stock?item=${encodeURIComponent(item.id)}`,
        }))
      : []),
    ...suppliers.flatMap((supplier) => {
      if (canPurchase) {
        return [
          {
            id: `supplier-${supplier.id}`,
            label: supplier.name,
            hint: words.supplier,
            to: `/app/orders?supplier=${encodeURIComponent(supplier.id)}`,
          },
        ];
      }
      if (showSettings) {
        return [
          {
            id: `supplier-${supplier.id}`,
            label: supplier.name,
            hint: words.supplier,
            to: "/app/settings#settings-suppliers",
          },
        ];
      }
      return [];
    }),
  ];
  const needle = query.trim().toLocaleLowerCase();
  const matches = [...pages, ...directory].filter((target) => {
    if (needle === "") return true;
    return (
      target.label.toLocaleLowerCase().includes(needle) ||
      target.hint.toLocaleLowerCase().includes(needle)
    );
  });
  const shown = matches.slice(0, 40);
  const selectedIndex =
    shown.length === 0 ? 0 : Math.min(active, shown.length - 1);
  const current = shown[selectedIndex] ?? null;

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  function go(target: Target | null) {
    if (target === null) return;
    onClose();
    navigate(target.to);
  }

  return (
    <Dialog open={open} title="Search" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          go(current);
        }}
      >
        <label className="field-label" htmlFor="command-search">
          Search
        </label>
        <input
          id="command-search"
          ref={inputRef}
          className="field-control"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          autoComplete="off"
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) =>
                Math.min(index + 1, Math.max(shown.length - 1, 0)),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            }
          }}
        />
        {error ? <Type variant="caption">{error}</Type> : null}
        <div
          id={listId}
          role="listbox"
          className="grid max-h-80 gap-1 overflow-y-auto"
        >
          {shown.length === 0 ? (
            <Type variant="body">Nothing matches.</Type>
          ) : null}
          {shown.map((target, index) => (
            <button
              key={target.id}
              type="button"
              role="option"
              aria-selected={index === selectedIndex}
              className={
                index === selectedIndex ? "nav-link bg-mist" : "nav-link"
              }
              data-block="true"
              onMouseEnter={() => setActive(index)}
              onClick={() => go(target)}
            >
              <span className="flex w-full items-baseline justify-between gap-3">
                <span>{target.label}</span>
                <Type as="span" variant="caption">
                  {target.hint}
                </Type>
              </span>
            </button>
          ))}
        </div>
      </form>
    </Dialog>
  );
}
