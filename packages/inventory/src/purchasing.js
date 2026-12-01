import { purchaseAmounts } from "./quantities.js";

const day = 86400000;
const addDays = (date, n) =>
  new Date(Date.parse(date) + day * n).toISOString().slice(0, 10);
const rounded = (n) => Math.round(n * 1000) / 1000;
export function review(s, m, today) {
  const lead = m.leadDays ?? 7,
    interval = m.reviewDays ?? 7,
    horizon = lead + interval;
  const lots = s.lots
    .filter(
      (l) =>
        l.material === m.id && l.qty > 0 && !l.quarantined && l.expiry >= today,
    )
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const events = s.events.filter((e) => e.material === m.id),
    locations = new Set(lots.map((l) => l.location));
  const complete =
    locations.size > 0 &&
    Array.from({ length: 4 }, (_, i) => {
      const end = addDays(today, -7 * i),
        start = addDays(end, -7);
      return [...locations].every((place) =>
        events.some(
          (e) =>
            e.type === "Approve count" &&
            e.location === place &&
            e.time.slice(0, 10) >= start &&
            e.time.slice(0, 10) < end,
        ),
      );
    }).every(Boolean);
  const reversed = new Set(
    events.filter((e) => e.reverses).map((e) => e.reverses),
  );
  const used = events
    .filter(
      (e) =>
        e.type === "Usage" &&
        e.time.slice(0, 10) >= addDays(today, -28) &&
        e.time.slice(0, 10) < today &&
        !reversed.has(e.id),
    )
    .reduce((n, e) => n + e.qty, 0);
  const rate = complete ? used / 28 : 0;
  const need = complete
    ? Math.ceil(rate * horizon + m.minimum)
    : Math.max(m.target || 0, m.minimum);
  let usable = 0,
    risk = 0;
  for (const l of lots) {
    const days = (Date.parse(l.expiry) - Date.parse(today)) / day + 1;
    const eligible =
      complete && days < horizon
        ? Math.min(l.qty, Math.max(0, rate * days - usable))
        : l.qty;
    usable += eligible;
    if (days < horizon) risk += complete ? l.qty - eligible : l.qty;
  }
  const incoming = s.orders.filter(
    (o) =>
      o.material === m.id &&
      ["Sent", "Part received"].includes(o.status) &&
      o.received < o.qty,
  );
  const outstanding = (o) => (o.qty - o.received) * (o.packSize || 1),
    due = addDays(today, lead);
  const inbound = incoming
    .filter((o) => o.expected >= today && o.expected <= due)
    .reduce((n, o) => n + outstanding(o), 0);
  const late = incoming
    .filter((o) => o.expected < today || o.expected > due)
    .reduce((n, o) => n + outstanding(o), 0);
  const short = rounded(Math.max(0, need - usable - inbound)),
    pack = m.packSize || 1,
    packs = Math.ceil(short / pack);
  return {
    need,
    usable: rounded(usable),
    inbound: rounded(inbound),
    late: rounded(late),
    risk: rounded(risk),
    short,
    pack,
    packs,
    surplus: rounded(packs * pack - short),
    due,
    complete,
    rate,
    lead,
    interval,
    essential: !!m.essential,
  };
}
export function quotes(s, m, r, today) {
  const catalog = {
    supplier: m.supplier,
    pack: m.packSize || 1,
    price: m.price,
    vat: m.vat || 0,
    shipping: 0,
    minimum: 0,
    discount: 0,
  };
  return [
    catalog,
    ...(s.offers || []).filter(
      (o) => o.material === m.id && o.validUntil >= today,
    ),
  ]
    .map((o) => {
      const packs = Math.ceil(r.short / o.pack),
        amounts = purchaseAmounts(
          packs,
          o.price,
          o.discount,
          o.vat,
          packs ? o.shipping : 0,
          o.minimum,
        ),
        net = amounts.netPence / 100,
        total = amounts.grossPence / 100;
      return {
        ...o,
        packs,
        net,
        total,
        unitCost: packs ? net / (packs * o.pack) : o.price / o.pack,
        eligible: amounts.meetsMinimum,
      };
    })
    .sort(
      (a, b) => Number(b.eligible) - Number(a.eligible) || a.total - b.total,
    );
}
export function savings(s) {
  const rows = [];
  for (const o of s.orders.filter((o) => o.decision)) {
    const receipts = s.events.filter(
        (e) => e.order === o.id && e.type === "Receive",
      ),
      verified = receipts.filter(
        (e) => e.invoice && Number.isFinite(e.invoiceNet),
      );
    const units = verified.reduce((n, e) => n + e.qty, 0),
      actual = verified.reduce((n, e) => n + e.invoiceNet, 0),
      base = o.decision.baseline;
    const credits = s.events.filter(
        (e) =>
          e.type === "Supplier credit" &&
          verified.some((v) => v.id === e.receipt),
      ),
      returned = credits.reduce((v, e) => v + e.qty, 0),
      credited = credits.reduce((v, e) => v + e.credit, 0);
    const matched =
      base && units > 0 && units === o.qty * o.packSize && o.received === o.qty;
    const references = [
      ...new Set([
        ...verified.map((e) => e.invoice),
        ...credits.map((e) => e.detail),
      ]),
    ];
    const orderLines = new Set(
      s.orders
        .filter((line) => line.number === o.number)
        .map((line) => line.id),
    );
    const documents = (s.docs || []).filter(
      (doc) =>
        orderLines.has(doc.reference) &&
        references.includes(doc.invoice_reference),
    );
    const missing = references.filter(
      (ref) => !documents.some((doc) => doc.invoice_reference === ref),
    );
    const recorded = matched
      ? Math.round(
          ((base.net * (units - returned)) / units - actual + credited) * 100,
        ) / 100
      : null;
    rows.push({
      number: o.number,
      order: o.id,
      material: o.material,
      estimated: o.decision.estimate,
      recorded,
      actual: missing.length ? null : recorded,
      documents,
      missing,
      references: [
        ...verified.map((e) => e.invoice),
        ...credits.map((e) => e.detail),
      ].join(", "),
    });
  }
  return rows;
}
export function transferOptions(s, m, today) {
  const cutoff = addDays(today, -28),
    reversed = new Set(
      s.events.filter((e) => e.reverses).map((e) => e.reverses),
    ),
    uses = s.events.filter(
      (e) =>
        e.material === m.id &&
        e.type === "Usage" &&
        e.time.slice(0, 10) >= cutoff &&
        !reversed.has(e.id),
    );
  const lots = s.lots
    .filter(
      (l) =>
        l.material === m.id && l.expiry >= today && !l.quarantined && l.qty > 0,
    )
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const demand = (room) =>
    uses.filter((e) => e.location === room).reduce((v, e) => v + e.qty, 0) / 28;
  const onHand = (room) =>
    lots.filter((l) => l.location === room).reduce((v, l) => v + l.qty, 0);
  const options = [];
  const interval = m.reviewDays || 7;
  const spareByRoom = new Map(
    s.locations.map((room) => [
      room,
      Math.max(
        0,
        onHand(room) - Math.ceil(demand(room) * interval) - (m.minimum || 0),
      ),
    ]),
  );
  const remainingByLot = new Map(lots.map((lot) => [lot.id, lot.qty]));
  for (const target of s.locations) {
    const rate = demand(target);
    let gap = Math.max(0, Math.ceil(rate * interval) - onHand(target));
    let assigned = 0;
    for (const lot of lots) {
      if (gap <= 0) break;
      if (lot.location === target) continue;
      const spare = spareByRoom.get(lot.location) || 0;
      const untilExpiry =
        (Date.parse(lot.expiry) - Date.parse(today)) / day + 1;
      const capacity = Math.max(0, rate * untilExpiry - assigned);
      const amount = Math.min(spare, remainingByLot.get(lot.id), gap, capacity);
      const qty = lot.serialNumber
        ? Math.floor(amount)
        : Math.floor(amount * 1000) / 1000;
      if (qty <= 0) continue;
      options.push({
        lot: lot.id,
        target,
        qty,
        source: lot.location,
        batch: lot.batch,
      });
      remainingByLot.set(lot.id, rounded(remainingByLot.get(lot.id) - qty));
      spareByRoom.set(lot.location, rounded(spare - qty));
      gap = rounded(gap - qty);
      assigned = rounded(assigned + qty);
    }
  }
  return options;
}
