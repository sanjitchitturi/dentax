import { useEffect, useState } from "react";
import { EmptyState, Type } from "../ui";
import { api, messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { Notice } from "./fields";
import {
  civilToday,
  loadCatalog,
  loadDeliveries,
  loadDispenses,
  loadLots,
  loadOrders,
  loadWriteOffs,
  type CatalogItem,
  type Delivery,
  type Dispense,
  type LotItem,
  type PurchaseOrder,
  type WriteOffItem,
} from "./clinic";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { StockPictureView } from "./stock-picture";
import {
  parseRooms,
  parseSuppliers,
  type RoomRecord,
  type SupplierRecord,
} from "./types";

type Dash = {
  lots: LotItem[];
  catalog: CatalogItem[];
  rooms: RoomRecord[];
  deliveries: Delivery[];
  dispenses: Dispense[];
  orders: PurchaseOrder[];
  suppliers: SupplierRecord[];
  writeOffs: WriteOffItem[];
};

const emptyDash = (): Dash => ({
  lots: [],
  catalog: [],
  rooms: [],
  deliveries: [],
  dispenses: [],
  orders: [],
  suppliers: [],
  writeOffs: [],
});

export function WorkHome() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, noteReachable, reportFailure } = useClinical();
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = civilToday();

  const staff = workspace?.session.staff ?? null;
  const canView =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "stock.view");
  const canPurchase =
    workspace !== null &&
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "purchase.list");

  useEffect(() => {
    if (workspace === null || staff === null) return;
    let live = true;
    const next = emptyDash();
    const jobs: Promise<unknown>[] = [];
    if (canView) {
      jobs.push(
        loadLots(today).then((lots) => {
          next.lots = lots;
        }),
      );
      jobs.push(
        loadCatalog().then((catalog) => {
          next.catalog = catalog;
        }),
      );
      jobs.push(
        api<unknown>("/api/rooms")
          .then(parseRooms)
          .then((rooms) => {
            next.rooms = rooms;
          }),
      );
      jobs.push(
        loadDeliveries().then((deliveries) => {
          next.deliveries = deliveries;
        }),
      );
      jobs.push(
        loadDispenses().then((dispenses) => {
          next.dispenses = dispenses;
        }),
      );
      jobs.push(
        loadWriteOffs().then((writeOffs) => {
          next.writeOffs = writeOffs;
        }),
      );
      jobs.push(
        api<unknown>("/api/suppliers")
          .then(parseSuppliers)
          .then((suppliers) => {
            next.suppliers = suppliers;
          }),
      );
    }
    if (canPurchase) {
      jobs.push(
        loadOrders().then((orders) => {
          next.orders = orders;
        }),
      );
    }
    Promise.all(jobs)
      .then(() => {
        if (!live) return;
        setData(next);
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
  }, [
    workspace,
    staff,
    canView,
    canPurchase,
    today,
    revision,
    noteReachable,
    reportFailure,
  ]);

  if (workspace === null || staff === null) return null;
  if (!canView)
    return (
      <EmptyState
        title="Stock is hidden"
        description="This role cannot view materials."
      />
    );
  if (data === null && error === null)
    return <Type variant="body">Loading the stock picture.</Type>;
  if (data === null)
    return (
      <EmptyState
        title="The stock picture did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  return (
    <div className="grid gap-4">
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <StockPictureView
        currency={workspace.practice.currency}
        catalog={data.catalog}
        lots={data.lots}
        rooms={data.rooms}
        deliveries={data.deliveries}
        dispenses={data.dispenses}
        orders={data.orders}
        suppliers={data.suppliers}
        writeOffs={data.writeOffs}
        showOrders={canPurchase}
        roomWord={words.room}
        lotWord={words.lot}
      />
    </div>
  );
}
