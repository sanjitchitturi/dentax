import { balance, dateAfter } from "./model.js";
export const alertKinds = [
  "Low stock",
  "Out of stock",
  "Near expiry",
  "Expired",
  "Awaiting approval",
  "Late delivery",
  "Delivery discrepancy",
  "Count discrepancy",
];
export function alerts(state) {
  const items = [],
    today = dateAfter(0);
  for (const m of state.materials.filter((x) => x.active)) {
    const n = balance(state, m.id);
    if (n === 0 || n < m.minimum)
      items.push({
        kind: n === 0 ? "Out of stock" : "Low stock",
        form: "Material detail",
        page: "Materials",
        record: m.id,
        text: m.name + " · " + n + " " + m.unit + " available",
      });
  }
  for (const l of state.lots.filter(
    (l) => l.qty > 0 && l.expiry <= dateAfter(90),
  )) {
    items.push({
      kind: l.expiry < today ? "Expired" : "Near expiry",
      form: "Batch detail",
      record: l.id,
      threshold:
        l.expiry < today
          ? 0
          : l.expiry <= dateAfter(30)
            ? 30
            : l.expiry <= dateAfter(60)
              ? 60
              : 90,
      text:
        state.materials.find((m) => m.id === l.material)?.name +
        " · " +
        l.batch +
        " · " +
        l.location +
        " · " +
        l.qty +
        " · " +
        l.expiry,
    });
  }
  for (const o of state.orders) {
    if (
      o.status === "Awaiting approval" ||
      (["Part received", "Sent"].includes(o.status) && o.expected < today)
    )
      items.push({
        kind:
          o.status === "Awaiting approval"
            ? "Awaiting approval"
            : "Late delivery",
        form: "Order detail",
        record: o.id,
        text: o.number + " · " + o.expected,
      });
  }
  for (const d of state.discrepancies || [])
    if (d.status === "Open")
      items.push({
        kind: "Delivery discrepancy",
        page: "Orders",
        form: "Order detail",
        record: d.order,
        text: d.reason,
      });
  for (const c of state.counts)
    if (c.status === "Pending" && c.difference !== 0)
      items.push({
        kind: "Count discrepancy",
        page: "Stock counts",
        form: "Count detail",
        record: c.id,
        text: c.reason + " · " + c.difference,
      });
  return items;
}

export function alertPath(item) {
  const path = {
    "Material detail": "stock",
    "Batch detail": "batches",
    "Order detail": "orders",
    "Count detail": "counts",
  }[item.form];
  return path && item.record
    ? "/app/" + path + "?focus=" + encodeURIComponent(item.record)
    : "/app/alerts";
}
