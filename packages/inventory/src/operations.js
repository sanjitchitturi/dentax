export function periodMetrics(s, month) {
  const events = s.events.filter((e) => e.time.startsWith(month)),
    sum = (rows, f) => rows.reduce((v, x) => v + f(x), 0);
  const originals = new Map(s.events.map((e) => [e.id, e]));
  const net = (t) =>
    sum(
      events.filter((e) => e.type === t),
      (e) => e.qty * e.cost,
    ) -
    sum(
      events.filter(
        (e) => e.type === "Correction" && originals.get(e.reverses)?.type === t,
      ),
      (e) => e.qty * (originals.get(e.reverses).cost || 0),
    );
  const counts = events.filter((e) => e.type === "Stock count");
  return {
    spend:
      sum(
        events.filter((e) => e.type === "Receive"),
        (e) => e.qty * e.cost,
      ) -
      sum(
        events.filter((e) => e.type === "Supplier credit"),
        (e) => e.credit,
      ),
    invoiced: sum(
      events.filter(
        (e) => e.type === "Receive" && Number.isFinite(e.invoiceNet),
      ),
      (e) => e.invoiceNet,
    ),
    awaitingInvoice: sum(
      events.filter(
        (e) => e.type === "Receive" && !Number.isFinite(e.invoiceNet),
      ),
      (e) => e.qty * e.cost,
    ),
    credits: sum(
      events.filter((e) => e.type === "Supplier credit"),
      (e) => e.credit,
    ),
    used: net("Usage"),
    wasted: net("Wastage"),
    emergencies: new Set(
      s.orders
        .filter(
          (o) =>
            o.emergency &&
            o.date.startsWith(month) &&
            !["Draft", "Cancelled", "Awaiting approval"].includes(o.status),
        )
        .map((o) => o.number),
    ).size,
    stockoutDays: new Set(
      events
        .filter((e) => e.type === "Stockout")
        .map((e) => e.time.slice(0, 10)),
    ).size,
    counts: counts.length,
    matches: counts.filter(
      (e) => s.counts.find((c) => c.id === e.id)?.difference === 0,
    ).length,
  };
}

export const baselineStart = "2027-01-01";
export const baselineEnd = "2027-01-31";
const practiceDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function materialsBaseline(state, from, to) {
  const reversed = new Set(
    state.events.filter((e) => e.reverses).map((e) => e.reverses),
  );
  const materials = new Map(state.materials.map((m) => [m.id, m]));
  const activityDays = new Set();
  const items = new Map();
  let invoiced = 0,
    awaiting = 0,
    credits = 0,
    uncosted = 0;
  for (const event of state.events) {
    const timestamp = new Date(event.time);
    if (!Number.isFinite(timestamp.getTime())) continue;
    const date = practiceDate.format(timestamp);
    if ((from && date < from) || (to && date > to)) continue;
    if (event.type === "Receive") {
      if (Number.isFinite(event.invoiceNet)) invoiced += event.invoiceNet;
      else awaiting += event.qty * (event.cost || 0);
    }
    if (event.type === "Supplier credit") credits += event.credit || 0;
    if (reversed.has(event.id) || !["Usage", "Wastage"].includes(event.type))
      continue;
    const item = materials.get(event.material);
    if (!item) continue;
    activityDays.add(date);
    const row = items.get(item.id) ?? {
      item,
      used: 0,
      wasted: 0,
      usedCost: 0,
      wasteCost: 0,
      reasons: new Map(),
      uncosted: 0,
    };
    const cost = Number.isFinite(event.cost) && event.cost > 0 ? event.cost : 0;
    if (!cost) {
      uncosted += 1;
      row.uncosted += 1;
    }
    if (event.type === "Usage") {
      row.used += event.qty;
      row.usedCost += event.qty * cost;
    } else {
      row.wasted += event.qty;
      row.wasteCost += event.qty * cost;
      const reason = event.detail || "Reason not recorded";
      row.reasons.set(reason, (row.reasons.get(reason) || 0) + event.qty);
    }
    items.set(item.id, row);
  }
  const rows = [...items.values()].sort(
    (a, b) =>
      b.wasteCost - a.wasteCost ||
      Number(b.wasted > 0) - Number(a.wasted > 0) ||
      a.item.name.localeCompare(b.item.name),
  );
  return {
    rows,
    invoiced,
    awaiting,
    credits,
    uncosted,
    days: activityDays.size,
    wasteCost: rows.reduce((sum, row) => sum + row.wasteCost, 0),
  };
}
