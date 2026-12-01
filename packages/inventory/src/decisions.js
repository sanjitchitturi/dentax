import { balance, dateAfter, round } from "./model.js";
import { localDay } from "./quantities.js";
import { review, transferOptions } from "./purchasing.js";

export function openDraft(state, material) {
  return state.orders.find(
    (o) =>
      o.material === material &&
      ["Draft", "Awaiting approval", "Approved"].includes(o.status),
  );
}

export function stockPicture(state, material, today = dateAfter(0)) {
  const lots = state.lots.filter((l) => l.material === material);
  const onOrder = state.orders
    .filter(
      (o) =>
        o.material === material && ["Sent", "Part received"].includes(o.status),
    )
    .reduce((n, o) => n + (o.qty - o.received) * (o.packSize || 1), 0);
  return {
    physical: round(lots.reduce((n, l) => n + l.qty, 0)),
    usable: balance(state, material, today),
    onOrder: round(onOrder),
    locations: [
      ...new Set(lots.filter((l) => l.qty > 0).map((l) => l.location)),
    ],
  };
}

export function deferredUntil(state, material, calc, today) {
  const latest = state.events.find(
    (e) => e.material === material && e.type === "Buying decision",
  );
  if (latest?.after?.action !== "Defer") return null;
  const previous = latest.after;
  const due =
    previous.reviewOn ||
    dateAfter(
      Math.max(1, previous.interval || 7),
      localDay(latest.time, state.timeZone),
    );
  return due > today &&
    calc.short <= previous.short &&
    calc.usable >= previous.usable &&
    calc.inbound >= previous.inbound
    ? due
    : null;
}

export function decisions(state, today = dateAfter(0)) {
  const items = [];
  for (const material of state.materials.filter((m) => m.active)) {
    const stock = stockPicture(state, material.id, today);
    const calc = review(state, material, today);
    const draft = openDraft(state, material.id);
    const incoming = state.orders
      .filter(
        (o) =>
          o.material === material.id &&
          ["Sent", "Part received"].includes(o.status) &&
          o.received < o.qty &&
          o.expected >= today &&
          o.expected <= calc.due,
      )
      .sort((a, b) => a.expected.localeCompare(b.expected));
    const waiting =
      !draft && calc.short === 0 && calc.inbound > 0 ? incoming[0] : null;
    if (
      (stock.usable < material.minimum || calc.short > 0) &&
      !deferredUntil(state, material.id, calc, today) &&
      draft?.status !== "Awaiting approval"
    ) {
      const room =
        stock.locations.join(", ") || material.defaultLocation || "Practice";
      items.push({
        priority: material.essential ? 1 : 4,
        kind: waiting
          ? "Delivery due"
          : material.essential
            ? "Essential shortage"
            : "Below target",
        title: material.name,
        detail:
          stock.usable +
          " " +
          material.unit +
          " usable · " +
          room +
          (waiting ? " · " + calc.inbound + " due in time" : ""),
        action: draft
          ? "Open " + draft.number
          : waiting
            ? "Track delivery"
            : "Review purchase",
        form: draft || waiting ? "Order detail" : "Buying decision",
        record: draft?.id || waiting?.id || material.id,
      });
    }
    for (const option of transferOptions(state, material, today))
      items.push({
        priority: 2,
        kind: "Stock to move",
        title: material.name,
        detail:
          option.qty +
          " " +
          material.unit +
          " · " +
          option.source +
          " → " +
          option.target,
        action: "Review transfer",
        form: "Transfer",
        record: option.lot,
        destination: option.target,
        qty: option.qty,
      });
  }
  for (const lot of state.lots.filter(
    (l) => l.qty > 0 && (l.quarantined || l.expiry < today),
  )) {
    const material = state.materials.find((m) => m.id === lot.material);
    items.push({
      priority: 0,
      kind: lot.quarantined ? "Quarantined" : "Expired",
      title: material?.name || lot.batch,
      detail:
        lot.qty +
        " " +
        (material?.unit || "units") +
        " · " +
        lot.location +
        " · " +
        lot.batch,
      action: "View batch",
      form: "Batch detail",
      record: lot.id,
    });
  }
  for (const o of state.orders) {
    const late =
      ["Sent", "Part received"].includes(o.status) && o.expected < today;
    if (!late && o.status !== "Awaiting approval") continue;
    const material = state.materials.find((m) => m.id === o.material);
    items.push({
      priority: late ? 3 : 5,
      kind: late ? "Late delivery" : "Awaiting approval",
      title: material?.name || o.number,
      detail:
        o.number +
        " · " +
        round((o.qty - o.received) * (o.packSize || 1)) +
        " " +
        (material?.unit || "units") +
        " · " +
        (state.suppliers.find((s) => s.id === o.supplier)?.name || "Supplier"),
      action: "Open order",
      form: "Order detail",
      record: o.id,
    });
  }
  return items.sort(
    (a, b) => a.priority - b.priority || a.title.localeCompare(b.title),
  );
}
