import { openCamera } from "./camera.js";
import { parseBarcodeInput } from "./gs1.js";
import { purchaseAmounts } from "./quantities.js";
import {
  decisions,
  deferredUntil,
  openDraft,
  stockPicture,
} from "./decisions.js";
import { alerts } from "./alerts.js";
import {
  baselineStart,
  baselineEnd,
  materialsBaseline,
  periodMetrics,
} from "./operations.js";
import { parseCatalogue, columns } from "./catalogue.js";
import { review, quotes, savings, transferOptions } from "./purchasing.js";
import "./style.css";
import { alertKinds } from "./alerts.js";
import { queued, saveQueue, serial } from "./offline.js";
let conflict = null;
let pendingCount = 0;
import { reportTypes, report, download } from "./reports.js";
let reportType = "Stock valuation",
  reportPeriod = "Monthly",
  from = "",
  to = "",
  reportSearch = "",
  chairQuery = "",
  showEmptyLots = false,
  activityQuery = "",
  activityType = "",
  activityLocation = "",
  activityStaff = "",
  activityFrom = "",
  activityTo = "";
import {
  apply,
  balance,
  dateAfter,
  canApproveOrder,
  defaultCategories,
  discrepancyKinds,
  orderLinePence,
  unitValue,
  operational,
  roles,
  sampleWorkspace,
  wastageReasons,
} from "./model.js";
const root =
  document.querySelector("#root") ||
  document.body.appendChild(document.createElement("main"));
const invitation =
  new URLSearchParams(location.hash.slice(1)).get("invite") || "";
const ksdPreview = /^\/demo\/ksd(?:\/|$)/.test(location.pathname);
const demoPath = /^\/demo(?:\/|$)/.test(location.pathname);
const demoRoot = ksdPreview ? "/demo/ksd" : "/demo";
const ksdEntry = "/practice-preview/ksd-7f4d2c1a";
const ksdSignIn =
  new URLSearchParams(location.search).get("practice") === "ksd";
if (ksdPreview) {
  const robots = document.createElement("meta");
  robots.name = "robots";
  robots.content = "noindex, nofollow";
  document.head.append(robots);
}
const paths = {
  Overview: "",
  Materials: "stock",
  Batches: "batches",
  Buying: "buying",
  Orders: "orders",
  Suppliers: "suppliers",
  "Stock counts": "counts",
  Activity: "activity",
  Reports: "reports",
  Settings: "settings",
  Chairside: "use",
  Alerts: "alerts",
};
const requestedPage = () =>
  Object.keys(paths).find(
    (k) => paths[k] === location.pathname.split("/")[ksdPreview ? 3 : 2],
  ) || "Overview";
function restoreReport() {
  if (requestedPage() !== "Reports") return;
  if (
    new URLSearchParams(location.search).get("report") === "materials-baseline"
  ) {
    reportType = "Materials baseline";
    from = baselineStart;
    to = baselineEnd;
    reportSearch = "";
  } else if (reportType === "Materials baseline") {
    reportType = "Stock valuation";
    from = "";
    to = "";
    reportSearch = "";
  }
}
restoreReport();
const currentRoot = () => (demo ? demoRoot : "/app");
const preset = () => {
  const workspace = sampleWorkspace();
  if (ksdPreview) workspace.name = "King’s Street Dental";
  return workspace;
};
const loadDemo = () => {
  try {
    return JSON.parse(localStorage.getItem(demoKey)) || preset();
  } catch {
    return preset();
  }
};
const demoActor = {
  id: "demo",
  name: ksdPreview ? "Dr. Kalyan" : "Alex Morgan",
  role: "Owner",
};
const demoKey = ksdPreview ? "dentax-ksd-preview-v1" : "dentax-v2-example";
let demo = true,
  actor = demoActor,
  state = demoPath ? loadDemo() : sampleWorkspace(),
  page = requestedPage(),
  query = "",
  filter = "",
  notice = "";
const money = (n) =>
  new Intl.NumberFormat(state.locale || "en-GB", {
    style: "currency",
    currency: state.currency || "GBP",
  }).format(n);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (v) =>
  new Date(v + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const m = (id) => state.materials.find((x) => x.id === id),
  supplier = (id) =>
    state.suppliers.find((x) => x.id === id)?.name || "Not recorded";
const manager = () => operational.includes(actor.role);
async function persistQueue(user, entries) {
  await saveQueue(user, entries);
  if (user === actor.id) pendingCount = entries.length;
}
const allCategories = () => [
  ...new Set([
    ...defaultCategories,
    ...(state.categories || []),
    ...state.materials.map((x) => x.category).filter(Boolean),
  ]),
];
const brandMark =
  '<img class="dentax-mark" src="/dentax-192.png" alt="" width="36" height="36">';
const svgPaths = {
  Overview:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  Chairside:
    '<path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/><path d="m14 4 6 6"/>',
  Materials:
    '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  Batches:
    '<path d="m12 2 9 4.5-9 4.5L3 6.5 12 2Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 17.5 9 4.5 9-4.5"/>',
  Buying:
    '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h4"/>',
  Orders:
    '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  Suppliers:
    '<path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9v.01"/><path d="M9 12v.01"/><path d="M9 15v.01"/>',
  Alerts:
    '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  "Stock counts":
    '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  Activity:
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  Reports:
    '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  Settings:
    '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  hide: '<path d="m3 3 18 18M10.6 6.1c.5-.1.9-.1 1.4-.1 6.4 0 10 6 10 6a17 17 0 0 1-3.4 3.7M6.3 7.7A16.8 16.8 0 0 0 2 12s3.6 6 10 6c1.3 0 2.6-.3 3.8-.8"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8v8"/><path d="M12 8v8"/><path d="M17 8v8"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  print:
    '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
};
const navIcon = (name, size = 18) =>
  '<svg class="ico" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  (svgPaths[name] || '<circle cx="12" cy="12" r="4"/>') +
  "</svg>";
const closeControl =
  '<button class="glass-control dismiss" type="button" data-close aria-label="Close">' +
  navIcon("close", 18) +
  "</button>";
const button = (title, form, primary = false) =>
  '<button class="' +
  (primary ? "primary" : "") +
  '" data-form="' +
  esc(form) +
  '">' +
  esc(title) +
  "</button>";
const go = (label, dest) =>
  '<button class="link" data-page="' +
  esc(dest) +
  '">' +
  esc(label) +
  "</button>";
const pill = (s, t = "") =>
  '<span class="pill ' + t + '">' + esc(s) + "</span>";
const table = (heads, rows) =>
  '<div class="scroll" tabindex="0" role="region" aria-label="Scrollable results"><table><thead><tr>' +
  heads.map((h) => "<th>" + esc(h) + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>")
    .join("") +
  "</tbody></table>" +
  (rows.length ? "" : '<p class="empty">No records to show.</p>') +
  "</div>";
const section = (title, body, action = "") =>
  "<section><header><h2>" +
  esc(title) +
  "</h2>" +
  action +
  "</header>" +
  body +
  "</section>";
function actionLink(label, type, record, extra = "") {
  return (
    '<button type="button" class="link" data-form="' +
    esc(type) +
    '" data-record="' +
    esc(record) +
    '" ' +
    extra +
    ">" +
    esc(label) +
    "</button>"
  );
}
function transferLink(label, lot, destination, qty) {
  return actionLink(
    label,
    "Transfer",
    lot,
    'data-destination="' + esc(destination) + '" data-qty="' + esc(qty) + '"',
  );
}
function dashboard() {
  const today = dateAfter(0);
  const rows = decisions(state);
  const values = periodMetrics(state, today.slice(0, 7));
  const value = state.lots
    .filter((l) => !l.quarantined && l.expiry >= today)
    .reduce((v, l) => v + l.qty * unitValue(state, l), 0);
  const activeMaterials = state.materials.filter((x) => x.active);
  const lowCount = activeMaterials.filter(
    (x) => balance(state, x.id, today) < x.minimum,
  ).length;
  const expiringLots = state.lots.filter(
    (l) => l.qty > 0 && l.expiry <= dateAfter(90, today),
  );
  const expiring30 = expiringLots.filter(
    (l) => l.expiry <= dateAfter(30, today),
  ).length;
  const pendingOrders = new Set(
    state.orders
      .filter((o) => ["Sent", "Part received"].includes(o.status))
      .map((o) => o.number),
  ).size;
  const queue = rows
    .map(
      (r) =>
        '<div class="decision"><div>' +
        pill(r.kind, r.priority < 2 ? "amber" : "") +
        "<b>" +
        esc(r.title) +
        "</b><small>" +
        esc(r.detail) +
        "</small></div>" +
        (r.form === "Transfer"
          ? transferLink(r.action, r.record, r.destination, r.qty)
          : actionLink(r.action, r.form, r.record)) +
        "</div>",
    )
    .join("");
  return (
    section(
      "Decisions due",
      queue ||
        '<p class="empty">No outstanding decisions. Stock and deliveries are up to date.</p>',
    ) +
    '<div class="metrics">' +
    [
      ["Active materials", String(activeMaterials.length), "Materials", ""],
      ["Usable stock value", money(value), "Reports", "Stock valuation"],
      ["Low or out of stock", String(lowCount), "Reports", "Low stock"],
      [
        "Expiring within 90 days",
        expiringLots.length + (expiring30 ? " (" + expiring30 + " ≤30d)" : ""),
        "Reports",
        "Expiry",
      ],
      ["Pending deliveries", String(pendingOrders), "Orders", ""],
      [
        "Invoiced this month, ex VAT",
        money(values.invoiced),
        "Reports",
        "Purchase expenditure",
      ],
      [
        "Awaiting invoice, est.",
        money(values.awaitingInvoice),
        "Reports",
        "Purchase expenditure",
      ],
      ["Waste this month", money(values.wasted), "Reports", "Wastage"],
    ]
      .map(
        ([name, v, p, r]) =>
          '<button data-page="' +
          esc(p) +
          (r ? '" data-report="' + esc(r) : "") +
          '"><small>' +
          esc(name) +
          "</small><strong>" +
          esc(v) +
          "</strong></button>",
      )
      .join("") +
    "</div>" +
    section(
      "Recent activity",
      activity(state.events.slice(0, 5)),
      go("View history", "Activity"),
    )
  );
}
function chairside() {
  const saved = localStorage.getItem("dentax-room-" + actor.id);
  const room = state.locations.includes(saved)
    ? saved
    : state.locations.find((r) => r.startsWith("Surgery")) ||
      state.locations[0];
  const list = state.lots
    .filter(
      (l) =>
        l.location === room &&
        l.qty > 0 &&
        l.expiry >= dateAfter(0) &&
        !l.quarantined,
    )
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const recent = state.events
    .filter(
      (e) =>
        e.type === "Usage" && e.actorId === actor.id && e.location === room,
    )
    .map((e) => e.material);
  const q = chairQuery.trim().toLowerCase();
  const items = [...new Set([...recent, ...list.map((l) => l.material)])]
    .map((id) => list.find((l) => l.material === id))
    .filter(Boolean)
    .filter((l) => {
      if (!q) return true;
      const mat = m(l.material);
      return [mat?.name, mat?.code, mat?.gtin, l.batch].some((v) =>
        String(v || "")
          .toLowerCase()
          .includes(q),
      );
    });
  return (
    section(
      "Materials in this surgery",
      '<div class="filters"><label class="room-label">Current surgery<select id="chair-room">' +
        options(
          state.locations.map((l) => [l, l]),
          room,
        ) +
        '</select></label><label>Filter surgery stock<input id="chairSearch" type="search" placeholder="Name, ID, batch or barcode" value="' +
        esc(chairQuery) +
        '"></label></div>' +
        (items.length
          ? items
              .map(
                (l) =>
                  '<div class="item"><span><b>' +
                  esc(m(l.material)?.name) +
                  "</b><small>" +
                  esc(l.batch) +
                  " · " +
                  esc(l.qty) +
                  " " +
                  esc(m(l.material)?.unit) +
                  " · expires " +
                  date(l.expiry) +
                  "</small></span>" +
                  actionLink("Record use", "Usage", l.id) +
                  "</div>",
              )
              .join("")
          : '<p class="empty">No matching usable batches in this surgery.</p>'),
      button("Saved procedure", "Procedure"),
    ) +
    section(
      "Other entries",
      button("Record waste", "Wastage") +
        " " +
        button("Log a stockout", "Stockout"),
    )
  );
}
function detail(type, record) {
  let title, body;
  if (type === "Material detail") {
    const material = m(record);
    if (!material) return;
    const picture = stockPicture(state, record);
    title = material.name;
    const details = [
      ["Material ID", material.code || material.id],
      ["Category", material.category],
      ["Brand", material.brand || "Not recorded"],
      ["Preferred supplier", supplier(material.supplier)],
      ["Supplier code", material.supplierCode || "Not recorded"],
      ["Manufacturer ref", material.manufacturerCode || "Not recorded"],
      ["Barcode (GTIN)", material.gtin || "Not recorded"],
      [
        "Purchasing unit",
        (material.purchaseUnit || "Pack") +
          " (" +
          (material.packSize || 1) +
          " " +
          material.unit +
          ")",
      ],
      ["Default location", material.defaultLocation || "Not recorded"],
      ["Storage requirements", material.storage || "Not recorded"],
      [
        "Controls",
        [
          material.serialised ? "Serialised" : "",
          material.highRisk ? "Witness required" : "",
          material.essential ? "Essential" : "",
        ]
          .filter(Boolean)
          .join(", ") || "Standard",
      ],
    ];
    body =
      table(
        [
          "Physically present",
          "Usable",
          ...(manager() || actor.receive ? ["On order"] : []),
        ],
        [
          [
            picture.physical,
            picture.usable,
            ...(manager() || actor.receive ? [picture.onOrder] : []),
          ],
        ],
      ) +
      table(
        ["Attribute", "Value"],
        details.map(([k, v]) => [esc(k), esc(v)]),
      ) +
      table(
        ["Batch", "Location", "Expiry", "Quantity", "Status"],
        state.lots
          .filter((l) => l.material === record && l.qty > 0)
          .map((l) => [
            actionLink(l.batch, "Batch detail", l.id),
            esc(l.location),
            date(l.expiry),
            l.qty,
            pill(
              l.quarantined
                ? "Quarantined"
                : l.expiry < dateAfter(0)
                  ? "Expired"
                  : "Usable",
            ),
          ]),
      ) +
      (manager() ? actionLink("Edit material", "Material", record) : "");
  } else if (type === "Supplier detail") {
    const sup = state.suppliers.find((s) => s.id === record);
    if (!sup) return;
    title = sup.name;
    const supplied = state.materials.filter((x) => x.supplier === sup.id);
    const quotesList = (state.offers || []).filter(
      (q) => q.supplier === sup.id,
    );
    const ordersList = state.orders.filter((o) => o.supplier === sup.id);
    const orderIds = new Set(ordersList.map((o) => o.id));
    const receiptPrices = state.events
      .filter((e) => e.type === "Receive" && orderIds.has(e.order))
      .slice(0, 20);
    const info = [
      ["Status", sup.preferred ? "Preferred supplier" : "Standard supplier"],
      ["Contact", sup.contact || "Not recorded"],
      ["Email", sup.email || "Not recorded"],
      ["Telephone", sup.telephone || "Not recorded"],
      ["Billing address", sup.address || "Not recorded"],
      ["Website", sup.website || "Not recorded"],
      ["Account reference", sup.account || "Not recorded"],
      ["Payment terms", sup.terms || "Not recorded"],
    ];
    body =
      table(
        ["Field", "Details"],
        info.map(([k, v]) => [esc(k), esc(v)]),
      ) +
      "<h3>Supplied materials</h3>" +
      table(
        ["Material ID", "Material", "Pack price", "Unit"],
        supplied.map((x) => [
          esc(x.code || x.id),
          actionLink(x.name, "Material detail", x.id),
          money(x.price),
          esc(x.unit),
        ]),
      ) +
      (quotesList.length
        ? "<h3>Quotes</h3>" +
          table(
            ["Material", "Reference", "Pack price", "Valid until"],
            quotesList.map((q) => [
              esc(m(q.material)?.name),
              esc(q.reference),
              money(q.price),
              date(q.validUntil),
            ]),
          )
        : "") +
      (receiptPrices.length
        ? "<h3>Historical purchase prices</h3>" +
          table(
            ["Date", "Material", "Order", "Unit cost", "Invoice"],
            receiptPrices.map((e) => [
              date(e.time.slice(0, 10)),
              esc(m(e.material)?.name),
              esc(
                ordersList.find((o) => o.id === e.order)?.number ||
                  "Not recorded",
              ),
              money(e.cost),
              esc(e.invoice || "Not recorded"),
            ]),
          )
        : "") +
      "<h3>Purchase orders</h3>" +
      orderTable(ordersList.slice().reverse()) +
      (manager() ? actionLink("Edit supplier", "Supplier", record) : "");
  } else if (type === "Count detail") {
    const count = state.counts.find((c) => c.id === record);
    if (!count) return;
    const lot = state.lots.find((l) => l.id === count.lot);
    title = "Stock count";
    body =
      "<p>" +
      esc(m(lot?.material)?.name) +
      " · " +
      esc(lot?.location) +
      " · " +
      esc(lot?.batch) +
      "</p>" +
      table(
        ["Expected", "Counted", "Difference", "Status"],
        [[count.expected, count.counted, count.difference, pill(count.status)]],
      ) +
      "<p>" +
      esc(count.reason) +
      "</p>" +
      (manager() && count.status === "Pending"
        ? '<button type="button" data-approve="' +
          esc(count.id) +
          '">Approve count</button>'
        : "");
  } else if (type === "Order detail") {
    const line = state.orders.find((o) => o.id === record);
    if (!line) return;
    const lines = state.orders.filter((o) => o.number === line.number);
    const placedEvent = state.events.find((e) => e.id === lines[0]?.id);
    const totalValue =
      lines.reduce((sum, item) => sum + orderLinePence(item), 0) / 100;
    const deliveryTotal = lines.reduce(
      (sum, item) => sum + (item.shipping || 0),
      0,
    );
    title = line.number;
    body =
      "<p>" +
      [
        line.date ? "Ordered " + date(line.date) : "",
        placedEvent?.staff ? "by " + esc(placedEvent.staff) : "",
        line.expected ? "Expected " + date(line.expected) : "",
        manager()
          ? "Total incl. VAT" +
            (deliveryTotal ? " & delivery" : "") +
            ": " +
            money(totalValue)
          : "",
      ]
        .filter(Boolean)
        .join(" · ") +
      "</p>" +
      (line.notes ? "<p>Notes: " + esc(line.notes) + "</p>" : "") +
      orderTable(lines) +
      (manager() && line.decision
        ? table(
            [
              "Quote basis",
              "Packs",
              "Units per pack",
              "Delivered net",
              "Reference",
            ],
            [
              [
                "Selected",
                line.decision.offer?.packs ?? "Not recorded",
                line.decision.offer?.pack ?? "Not recorded",
                money(line.decision.offer?.net || 0),
                esc(line.decision.offer?.reference || "Catalogue"),
              ],
              ...(line.decision.baseline
                ? [
                    [
                      "Comparison",
                      line.decision.baseline.packs,
                      line.decision.baseline.pack,
                      money(line.decision.baseline.net),
                      esc(line.decision.baseline.reference || "Catalogue"),
                    ],
                  ]
                : []),
            ],
          )
        : "") +
      (manager()
        ? (state.docs || [])
            .filter((doc) => lines.some((l) => l.id === doc.reference))
            .map(
              (doc) =>
                '<button type="button" data-doc="' +
                esc(doc.id) +
                '">' +
                esc(doc.name) +
                "</button>",
            )
            .join(" ")
        : "") +
      lines
        .map(
          (o) =>
            '<div class="item"><b>' +
            esc(m(o.material)?.name) +
            "</b>" +
            (["Sent", "Part received"].includes(o.status)
              ? actionLink("Receive delivery", "Receive", o.id) +
                (o.status === "Part received" && manager()
                  ? " " + actionLink("Close order", "Order status", o.id)
                  : "")
              : ["Draft", "Awaiting approval", "Approved"].includes(o.status) &&
                  manager()
                ? actionLink("Update order", "Order status", o.id)
                : pill(o.status)) +
            "</div>",
        )
        .join("");
  } else {
    const l = state.lots.find((l) => l.id === record);
    if (!l) return;
    title = (m(l.material)?.name || "Material") + " · " + l.batch;
    const affected = state.lots.filter(
      (x) => x.material === l.material && x.batch === l.batch,
    );
    const recalls = (state.recalls || []).filter(
      (r) => r.material === l.material && r.batch === l.batch,
    );
    body =
      table(
        ["Location", "Physical units", "Expiry", "Serial", "Status"],
        affected.map((x) => [
          esc(x.location),
          x.qty,
          date(x.expiry),
          esc(x.serialNumber || "Not recorded"),
          pill(
            x.quarantined
              ? "Quarantined"
              : x.expiry < dateAfter(0)
                ? "Expired"
                : "Usable",
          ),
        ]),
      ) +
      (recalls.length
        ? table(
            ["Recall notice", "Action"],
            recalls.map((r) => [esc(r.reason), esc(r.resolution || "Open")]),
          )
        : "") +
      (manager()
        ? actionLink("Review quarantine", "Quarantine", l.id) +
          " " +
          (recalls.some((r) => r.active)
            ? actionLink(
                "Resolve recall",
                "Close recall",
                recalls.find((r) => r.active).id,
              )
            : actionLink("Record recall", "Recall", l.id))
        : "") +
      activity(
        state.events.filter(
          (e) => e.material === l.material && e.batch === l.batch,
        ),
      );
  }
  const dialog = root.querySelector("dialog");
  dialog.querySelector("form").innerHTML =
    '<header><h2 id="dialog-title">' +
    esc(title) +
    "</h2>" +
    closeControl +
    '</header><div class="fields">' +
    body +
    "</div>";
  if (!dialog.open) dialog.showModal();
}
function activity(rows) {
  return table(
    ["Transaction", "Material or reference", "Quantity", "Recorded by", "Date"],
    rows.map((e) => [
      pill(e.type),
      esc(
        m(e.material)?.name ||
          (e.type === "Order status" && e.after
            ? e.detail + " · " + e.after
            : e.detail),
      ),
      !e.qty &&
      ["Order status", "Chairside entry", "Correction"].includes(e.type)
        ? "—"
        : String(e.qty),
      esc(e.staff),
      date(e.time.slice(0, 10)),
    ]),
  );
}
function orderTable(rows) {
  return table(
    [
      "Order",
      "Material",
      "Supplier",
      "Received / ordered",
      "Expected",
      "Status",
    ],
    rows.map((o) => [
      actionLink(o.number, "Order detail", o.id),
      esc(m(o.material)?.name),
      esc(supplier(o.supplier)),
      o.received + " / " + o.qty,
      date(o.expected),
      pill(
        o.status ||
          (o.received === o.qty
            ? "Received"
            : o.received
              ? "Part received"
              : "Sent"),
        o.received === o.qty ? "green" : "amber",
      ),
    ]),
  );
}
const textFields = (names, obj = {}) =>
  names
    .map(
      ([key, label]) =>
        "<label>" +
        label +
        '<input name="' +
        key +
        '" value="' +
        esc(obj[key]) +
        '"></label>',
    )
    .join("");
const edit = (form, id) =>
  '<button class="link" data-form="' +
  form +
  '" data-record="' +
  esc(id) +
  '">Edit</button>';
function ownerMeasures() {
  const month = dateAfter(0).slice(0, 7),
    v = periodMetrics(state, month);
  return section(
    "Practice outcomes · " + month,
    table(
      [
        "Invoiced, ex VAT",
        "Awaiting invoice, estimated",
        "Supplier credits",
        "Usage cost",
        "Waste cost",
        "Emergency orders",
        "Reported stockout days",
        "Counts matched",
      ],
      [
        [
          money(v.invoiced),
          money(v.awaitingInvoice),
          money(v.credits),
          money(v.used),
          money(v.wasted),
          v.emergencies,
          v.stockoutDays,
          v.counts ? v.matches + " / " + v.counts : "No counts recorded",
        ],
      ],
    ),
    go("View transactions", "Activity"),
  );
}
function content() {
  if (page === "Chairside") return chairside();
  if (page === "Alerts")
    return section(
      "Current alerts",
      alerts(state)
        .map(
          (a) =>
            '<div class="item"><span><b>' +
            esc(a.kind) +
            "</b><small>" +
            esc(a.text) +
            "</small></span>" +
            (a.form
              ? actionLink("Review", a.form, a.record)
              : go("View", a.page || "Materials")) +
            "</div>",
        )
        .join("") || '<p class="empty">No active stock alerts.</p>',
    );
  if (page === "Buying") {
    const today = dateAfter(0),
      rows = state.materials
        .filter((m) => m.active)
        .map((m) => ({ m, r: review(state, m, today) }))
        .sort(
          (a, b) =>
            Number(b.r.essential && b.r.short > 0) -
              Number(a.r.essential && a.r.short > 0) || b.r.short - a.r.short,
        );
    return (
      section(
        "Materials to review",
        table(
          ["Material", "Required", "Usable", "Inbound in time", "Review"],
          rows.map(({ m, r }) => [
            esc(m.name) + (r.essential ? pill("Essential") : ""),
            r.need + " " + esc(m.unit),
            r.usable,
            r.inbound,
            openDraft(state, m.id)
              ? actionLink(
                  "Open " + openDraft(state, m.id).number,
                  "Order detail",
                  openDraft(state, m.id).id,
                )
              : actionLink(
                  deferredUntil(state, m.id, r, today)
                    ? "Deferred to " +
                        date(deferredUntil(state, m.id, r, today))
                    : r.packs
                      ? "Review " + r.packs + " packs"
                      : "Review stock",
                  "Buying decision",
                  m.id,
                ),
          ]),
        ),
        button("Add supplier quote", "Supplier quote"),
      ) +
      section(
        "Savings evidence",
        table(
          [
            "Order",
            "Material",
            "Estimated difference",
            "Recorded difference excl. VAT",
            "Invoice-backed difference excl. VAT",
            "Invoice references",
          ],
          savings(state).map((r) => [
            actionLink(r.number, "Order detail", r.order),
            esc(m(r.material)?.name),
            r.estimated == null
              ? "Different pack coverage"
              : money(r.estimated),
            r.recorded == null
              ? "Awaiting complete invoiced receipt"
              : money(r.recorded),
            r.actual == null
              ? r.missing.length
                ? "Attach " + esc(r.missing.join(", "))
                : "Awaiting evidence"
              : money(r.actual),
            r.documents
              .map(
                (doc) =>
                  '<button type="button" data-doc="' +
                  esc(doc.id) +
                  '">' +
                  esc(doc.invoice_reference) +
                  "</button>",
              )
              .join(" ") ||
              esc(r.references) ||
              "Not recorded",
          ]),
        ),
      )
    );
  }

  if (page === "Overview") return dashboard();
  if (page === "Materials")
    return section(
      "Material catalogue",
      table(
        [
          "ID",
          "Material",
          "Category",
          "Physically here",
          "Usable",
          ...(manager() || actor.receive ? ["On order"] : []),
          "Locations",
          "Minimum",
          "Status",
          ...(manager() ? [""] : []),
        ],
        state.materials
          .filter((x) => {
            const q = query.trim().toLowerCase();
            if (!q) return true;
            return [x.code, x.name, x.category, x.gtin].some((v) =>
              String(v || "")
                .toLowerCase()
                .includes(q),
            );
          })
          .map((x) => [
            esc(x.code || x.id),
            actionLink(x.name, "Material detail", x.id),
            esc(x.category),
            stockPicture(state, x.id).physical + " " + esc(x.unit),
            balance(state, x.id) + " " + esc(x.unit),
            ...(manager() || actor.receive
              ? [stockPicture(state, x.id).onOrder]
              : []),
            state.lots
              .filter((l) => l.material === x.id && l.qty > 0)
              .map((l) =>
                actionLink(l.location + " · " + l.batch, "Batch detail", l.id),
              )
              .join(" ") || "Not recorded",
            String(x.minimum),
            pill(
              !x.active
                ? "Inactive"
                : balance(state, x.id) === 0
                  ? "Out of stock"
                  : balance(state, x.id) < x.minimum
                    ? "Low stock"
                    : "In stock",
              !x.active
                ? ""
                : balance(state, x.id) === 0
                  ? "red"
                  : balance(state, x.id) < x.minimum
                    ? "amber"
                    : "green",
            ),
            ...(manager() ? [edit("Material", x.id)] : []),
          ]),
      ),
      '<input aria-label="Search materials" id="search" placeholder="Search name, ID or barcode" value="' +
        esc(query) +
        '">',
    );
  if (page === "Batches")
    return section(
      "Stock by location",
      table(
        ["Material", "Batch", "Location", "Quantity", "Expiry", "Status"],
        state.lots
          .filter(
            (l) =>
              (showEmptyLots || l.qty > 0) &&
              (!filter || l.location === filter),
          )
          .sort((a, b) => a.expiry.localeCompare(b.expiry))
          .map((l) => [
            esc(m(l.material)?.name),
            actionLink(l.batch, "Batch detail", l.id),
            esc(l.location),
            l.qty + " " + esc(m(l.material)?.unit),
            date(l.expiry),
            pill(
              l.quarantined
                ? "Quarantined"
                : l.expiry < dateAfter(0)
                  ? "Expired"
                  : l.expiry <= dateAfter(30)
                    ? "Within 30 days"
                    : l.expiry <= dateAfter(60)
                      ? "Within 60 days"
                      : l.expiry <= dateAfter(90)
                        ? "Within 90 days"
                        : "In date",
              l.quarantined || l.expiry < dateAfter(0)
                ? "red"
                : l.expiry <= dateAfter(90)
                  ? "amber"
                  : "green",
            ),
          ]),
      ),
      '<div class="actions">' +
        (manager() ? button("Review batch", "Quarantine") : "") +
        '<select id="location" aria-label="Filter location">' +
        options(
          [["", "All locations"], ...state.locations.map((x) => [x, x])],
          filter,
        ) +
        '</select><label class="check inline-check"><input type="checkbox" id="showEmptyLots" ' +
        (showEmptyLots ? "checked" : "") +
        ">Show empty batches</label></div>",
    );
  if (page === "Orders")
    return (
      section(
        "Purchase orders",
        orderTable(state.orders.slice().reverse()) +
          '<div class="buy-tools">' +
          [...new Set((manager() ? state.orders : []).map((o) => o.number))]
            .filter((n) =>
              state.orders
                .filter((o) => o.number === n)
                .every((o) =>
                  ["Approved", "Sent", "Part received", "Received"].includes(
                    o.status,
                  ),
                ),
            )
            .map(
              (n) =>
                '<button data-po="' +
                esc(n) +
                '">Export ' +
                esc(n) +
                "</button>",
            )
            .join("") +
          "</div>",
        (manager()
          ? button("Record supplier credit", "Supplier credit") + " "
          : "") +
          button("Report discrepancy", "Delivery discrepancy") +
          " " +
          (manager() ? button("Update order", "Order status") + " " : "") +
          button("Receive stock", "Receive"),
      ) +
      ((state.discrepancies || []).length
        ? section(
            "Delivery discrepancies",
            table(
              ["Order", "Quantity", "Reason", "Status"],
              state.discrepancies.map((d) => [
                esc(state.orders.find((o) => o.id === d.order)?.number),
                d.qty,
                esc(d.reason),
                pill(d.status),
              ]),
            ),
            button("Resolve", "Resolve discrepancy"),
          )
        : "") +
      (!demo && manager()
        ? section(
            "Supplier documents",
            (state.docs || [])
              .map(
                (doc) =>
                  '<div class="item">' +
                  esc(
                    state.orders.find((o) => o.id === doc.reference)?.number,
                  ) +
                  '<button data-doc="' +
                  esc(doc.id) +
                  '">' +
                  esc(doc.name) +
                  "</button></div>",
              )
              .join("") || '<p class="empty">No documents attached.</p>',
            button("Attach PDF", "document"),
          )
        : "")
    );
  if (page === "Suppliers")
    return section(
      "Supplier directory",
      table(
        ["Supplier", "Contact", "Telephone", "Terms", "Status", ""],
        state.suppliers.map((x) => [
          actionLink(x.name, "Supplier detail", x.id),
          esc(x.contact || "Not recorded"),
          esc(x.telephone || "Not recorded"),
          esc(x.terms || "Not recorded"),
          x.preferred ? pill("Preferred", "green") : pill("Standard"),
          edit("Supplier", x.id),
        ]),
      ),
    );
  if (page === "Stock counts")
    return section(
      "Count reviews",
      table(
        [
          "Material and batch",
          "Expected",
          "Counted",
          "Difference",
          "Reason",
          "Review",
        ],
        state.counts.map((c) => {
          let l = state.lots.find((l) => l.id === c.lot);
          return [
            esc(m(l.material)?.name) + " · " + esc(l.batch),
            String(c.expected),
            String(c.counted),
            String(c.difference),
            esc(c.reason),
            c.status === "Pending" && manager()
              ? '<button data-approve="' + esc(c.id) + '">Approve</button>'
              : pill(c.status),
          ];
        }),
      ),
    );
  if (page === "Activity") {
    const eventTypes = [...new Set(state.events.map((e) => e.type))];
    const staffNames = [
      ...new Set(state.events.map((e) => e.staff).filter(Boolean)),
    ];
    const filteredEvents = state.events.filter((e) => {
      const day = e.time.slice(0, 10);
      if (activityFrom && day < activityFrom) return false;
      if (activityTo && day > activityTo) return false;
      if (activityType && e.type !== activityType) return false;
      if (activityLocation && e.location !== activityLocation) return false;
      if (activityStaff && e.staff !== activityStaff) return false;
      const q = activityQuery.trim().toLowerCase();
      if (!q) return true;
      return [
        e.type,
        m(e.material)?.name,
        m(e.material)?.code,
        m(e.material)?.category,
        e.batch,
        e.location,
        e.staff,
        e.detail,
        e.id,
      ].some((v) =>
        String(v || "")
          .toLowerCase()
          .includes(q),
      );
    });
    return section(
      "Transaction history",
      '<div class="filters"><label>Search<input id="activityQuery" placeholder="Material, category, batch or staff" value="' +
        esc(activityQuery) +
        '"></label><label>Type<select id="activityType">' +
        options(
          [["", "All types"], ...eventTypes.map((t) => [t, t])],
          activityType,
        ) +
        '</select></label><label>Location<select id="activityLocation">' +
        options(
          [["", "All locations"], ...state.locations.map((l) => [l, l])],
          activityLocation,
        ) +
        '</select></label><label>Staff<select id="activityStaff">' +
        options(
          [["", "All staff"], ...staffNames.map((s) => [s, s])],
          activityStaff,
        ) +
        '</select></label><label>From<input type="date" id="activityFrom" value="' +
        esc(activityFrom) +
        '"></label><label>To<input type="date" id="activityTo" value="' +
        esc(activityTo) +
        '"></label></div>' +
        table(
          [
            "Date",
            "Transaction",
            "Material",
            "Batch / location",
            "Quantity",
            "Recorded by",
            "Details",
          ],
          filteredEvents.map((e) => [
            date(e.time.slice(0, 10)) +
              " " +
              esc(e.time.slice(11, 16)) +
              " UTC",
            esc(e.type),
            esc(m(e.material)?.name),
            esc([e.batch, e.location].filter(Boolean).join(" / ")),
            !e.qty &&
            ["Order status", "Chairside entry", "Correction"].includes(e.type)
              ? "—"
              : String(e.qty),
            esc(e.staff),
            esc(
              e.type === "Order status" && e.after
                ? e.detail + " · " + e.after
                : e.detail,
            ) +
              (["Usage", "Wastage"].includes(e.type) &&
              e.actorId === actor.id &&
              Date.now() - Date.parse(e.time) <= 300000 &&
              !state.events.some((r) => r.reverses === e.id)
                ? actionLink("Undo", "Undo", e.id)
                : "") +
              (e.before != null
                ? "<details><summary>Change details</summary><p>" +
                  esc(JSON.stringify(e.before)) +
                  " → " +
                  esc(JSON.stringify(e.after)) +
                  "</p></details>"
                : "") +
              '<small class="ref">' +
              esc(e.id) +
              "</small>",
          ]),
        ),
      manager() ? button("Correct an entry", "Correction") : "",
    );
  }
  if (page === "Reports") {
    const { heads, rows } = report(
        state,
        reportType,
        from,
        to,
        reportSearch,
        reportPeriod,
      ),
      historical = [
        "Materials baseline",
        "Purchases",
        "Purchase expenditure",
        "Spending by supplier",
        "Usage",
        "Usage summary",
        "Product usage",
        "Surgery usage",
        "Wastage",
        "Wastage summary",
        "Movement history",
        "Cost per treatment category",
        "Count discrepancies",
        "Supplier credits",
      ].includes(reportType);
    let baselineSummary = "";
    if (reportType === "Materials baseline") {
      const baseline = materialsBaseline(state, from, to);
      baselineSummary = section(
        "Baseline evidence",
        "<p>Record use and waste as separate entries. Start with January 2027, then change the dates to review another period. Sort priority follows recorded waste cost.</p>" +
          '<p class="notice">' +
          baseline.days +
          " days with use or waste recorded · " +
          baseline.uncosted +
          " entries without a usable cost</p>" +
          "<p>Recorded waste cost: <strong>" +
          money(baseline.wasteCost) +
          "</strong> · Invoiced purchases (ex VAT): " +
          money(baseline.invoiced) +
          " · Receipts awaiting invoice (estimated): " +
          money(baseline.awaiting) +
          " · Supplier credits: " +
          money(baseline.credits) +
          "</p>" +
          "<p>Days without entries may reflect closure or missing records. Check costs, stock counts and the reasons for waste before changing order quantities. Recorded waste cost is a review opportunity rather than a savings figure.</p>",
      );
    }
    const totalCol = heads.findLastIndex((h) =>
      /(?:net expenditure|total consumed|available value|consumption|wastage cost|order total|net credit|value|invoiced, ex vat)[^a-z]*gbp/i.test(
        h,
      ),
    );
    const totalAmount =
      totalCol >= 0
        ? rows.reduce(
            (sum, row) =>
              sum + (typeof row[totalCol] === "number" ? row[totalCol] : 0),
            0,
          )
        : null;
    return (
      section(
        "Report settings",
        '<div class="filters"><label>Report<select id="reportType">' +
          options(
            reportTypes.map((v) => [v, v]),
            reportType,
          ) +
          "</select></label>" +
          (reportType === "Usage summary"
            ? '<label>Period grouping<select id="reportPeriod">' +
              options(
                ["Daily", "Weekly", "Monthly"].map((v) => [v, v]),
                reportPeriod,
              ) +
              "</select></label>"
            : "") +
          (historical
            ? '<label>From<input type="date" id="from" value="' +
              esc(from) +
              '"></label><label>To<input type="date" id="to" value="' +
              esc(to) +
              '"></label>'
            : "") +
          '<label>Filter results<input id="reportSearch" placeholder="Name, location or batch" value="' +
          esc(reportSearch) +
          '"></label></div>',
      ) +
      baselineSummary +
      section(
        reportType,
        '<p class="notice">' +
          rows.length +
          " records" +
          (totalAmount !== null
            ? " · Total (" + esc(heads[totalCol]) + "): " + money(totalAmount)
            : "") +
          "</p>" +
          table(
            heads,
            rows.map((r) => r.map(esc)),
          ),
        '<div class="actions"><button class="btn-icon" data-export="xlsx">' +
          navIcon("download", 16) +
          'Excel</button><button class="btn-icon" data-export="csv">' +
          navIcon("download", 16) +
          'CSV</button><button class="btn-icon" data-export="pdf">' +
          navIcon("download", 16) +
          'PDF</button><button class="btn-icon" id="print">' +
          navIcon("print", 16) +
          "Print</button></div>",
      )
    );
  }
  return (
    (actor.role === "Owner"
      ? section(
          "Stock valuation",
          '<div class="item">' +
            esc(state.costing || "Receipt cost") +
            "</div>",
          button("Change method", "Costing"),
        ) +
        section(
          "Purchase approval",
          state.managerApprovalPence > 0
            ? "Managers can approve orders up to " +
                money(state.managerApprovalPence / 100) +
                ", including VAT and delivery."
            : "The owner approves all purchase orders.",
          button("Set manager limit", "Approval limit"),
        )
      : "") +
    (!demo
      ? section(
          "Offline stock entry",
          state.offlineDevice
            ? "This browser is authorised to save pending stock entries."
            : "This browser needs a connection to record stock.",
          "<button data-offline-device>" +
            (state.offlineDevice
              ? "Remove device authorisation"
              : "Authorise this device") +
            "</button>",
        )
      : "") +
    section(
      "Practice locations",
      state.locations
        .map((x) => '<div class="item">' + esc(x) + "</div>")
        .join(""),
      button("Add location", "Location"),
    ) +
    section(
      "Material categories",
      allCategories()
        .map((x) => '<div class="item">' + esc(x) + "</div>")
        .join(""),
      actor.role === "Owner" ? button("Add category", "Category") : "",
    ) +
    section(
      "Staff access",
      (state.staff?.length ? state.staff : [actor])
        .map(
          (u) =>
            '<div class="item"><span><b>' +
            esc(u.name) +
            "</b><small>" +
            esc(
              [
                u.email,
                u.receive ? "Can receive deliveries" : "",
                u.transfer ? "Can transfer stock" : "",
                u.allowed_locations?.length
                  ? "Rooms: " + u.allowed_locations.join(", ")
                  : "",
              ]
                .filter(Boolean)
                .join(" · ") || u.role,
            ) +
            "</small></span>" +
            pill(
              u.suspended ? "Suspended" : u.role,
              u.suspended ? "red" : "green",
            ) +
            "</div>",
        )
        .join(""),
      actor.role === "Owner" && !demo
        ? '<div class="actions">' +
            button("Add staff", "staff", true) +
            button("Invite staff", "invite") +
            button("Nurse permissions", "delegation") +
            button("Location access", "locations") +
            button("Email alerts", "preferences") +
            button("Suspend access", "suspend") +
            ((state.staff || []).some((u) => u.suspended)
              ? button("Reactivate access", "unsuspend")
              : "") +
            "</div>"
        : "",
    )
  );
}
const titles = {
  Buying: "Weekly buying review",
  Overview: "Practice overview",
  Chairside: "Record use",
  Alerts: "Stock alerts",
  Materials: "Materials",
  Orders: "Purchase orders",
  Batches: "Batch inventory",
  Activity: "Audit history",
  Reports: "Reports",
  Settings: "Practice settings",
  "Stock counts": "Physical stock counts",
  Suppliers: "Suppliers",
};
const brand =
  '<a class="brand" href="/" aria-label="Dentax home">' +
  brandMark +
  "Dentax</a>";
const authRoute = () =>
  location.pathname.replace(/\/$/, "") === "/signup"
    ? "register"
    : location.pathname.replace(/\/$/, "") === "/recover"
      ? "recover"
      : "login";

async function registrationOpen() {
  try {
    const response = await fetch("/api/plan");
    return response.ok && (await response.json()).available === true;
  } catch {
    return false;
  }
}

const overviewActions = () =>
  [
    button("Receive stock", "Receive"),
    button("Create order", "Order"),
    button("Stock count", "Count sheet"),
  ].join("");

function render() {
  if (demo && !demoPath) {
    const type = authRoute();
    const authText = {
      login: [
        "Sign in to Dentax",
        ksdSignIn
          ? "Sign in with your King’s Street Dental account. Owners and managers also need a code from their authenticator."
          : "Use your practice email and password to open your workspace.",
      ],
      recover: [
        "Recover access",
        "Use your recovery code to set a new password for your account.",
      ],
      register: invitation
        ? [
            "Set up your account",
            "Complete the invitation to join your practice.",
          ]
        : [
            "Register a practice",
            "Create the owner account for your practice.",
          ],
    }[type];
    document.title =
      (type === "login" ? "Sign in" : authText[0]) +
      (type === "login" && ksdSignIn ? " at King’s Street Dental" : "") +
      " | Dentax";
    root.innerHTML = `
      <a class="skip" href="#auth-content">Skip to content</a>
      <header class="auth-header">${brand}<a class="auth-nav" href="/help">Help</a></header>
      <main id="auth-content" class="auth-shell" tabindex="-1">
        <div class="auth-intro">
          <h1>${authText[0]}</h1>
          <p>${authText[1]}</p>
        </div>
        <form class="auth-form"></form>
        ${notice ? '<p role="status" class="notice">' + esc(notice) + "</p>" : ""}
        <div class="auth-links">
          ${type === "login" ? '<a href="/signup" id="signup-link" hidden>Register a practice</a>' : '<a href="/login">Back to sign in</a>'}
          <a href="/demo">Explore sample practice</a>
          ${type === "login" ? '<a class="customer-access glass-control" href="' + ksdEntry + '">KSD</a>' : ""}
        </div>
      </main>`;
    const authForm = root.querySelector(".auth-form");
    if (type === "register" && !invitation) {
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      status.textContent = "Checking whether practice registration is open.";
      authForm.before(status);
      void registrationOpen().then((available) => {
        if (!authForm.isConnected) return;
        if (available) {
          status.remove();
          form(type);
        } else {
          status.textContent =
            "Public registration is closed. If you’ve been invited, use the link from your practice owner.";
          authForm.remove();
        }
      });
    } else {
      form(type);
      if (type === "login") {
        const link = root.querySelector("#signup-link");
        void registrationOpen().then((available) => {
          link.hidden = !available;
        });
      }
    }
    return;
  }

  if (
    !manager() &&
    ["Overview", "Buying", "Suppliers", "Settings", "Reports"].includes(page)
  )
    page = "Chairside";
  if (!manager() && !actor.receive && page === "Orders") page = "Chairside";
  document.title = titles[page] + " | Dentax";
  const alertCount = alerts(state).length;
  let groups = [
    [
      "Workspace",
      [
        ...(manager() ? ["Overview"] : []),
        "Chairside",
        "Materials",
        "Batches",
        ...(manager()
          ? ["Buying", "Orders", "Suppliers"]
          : actor.receive
            ? ["Orders"]
            : []),
        "Alerts",
      ],
    ],
    [
      "Management",
      [
        ...(actor.role !== "Dentist" ? ["Stock counts"] : []),
        "Activity",
        ...(manager() ? ["Reports", "Settings"] : []),
      ],
    ],
  ];
  let mainAction = {
    Chairside: ["Record use", "Usage"],
    Materials: ["Add material", "Material"],
    Batches: ["Transfer stock", "Transfer"],
    Orders: ["Create order", "Order"],
    Suppliers: ["Add supplier", "Supplier"],
    "Stock counts": ["Start count", "Count sheet"],
  }[page];
  root.innerHTML =
    '<a class="skip" href="#workspace">Skip to content</a><div class="layout"><header class="workspace-bar">' +
    brand +
    '<button type="button" id="workspace-menu-button" aria-expanded="false" aria-controls="workspace-sidebar">' +
    navIcon("menu") +
    ' Workspace menu</button></header><aside id="workspace-sidebar">' +
    brand +
    '<div class="practice">' +
    esc(state.name) +
    '</div><nav aria-label="Workspace">' +
    groups
      .map(
        ([name, items]) =>
          "<small>" +
          name +
          "</small>" +
          items
            .map(
              (p) =>
                '<button data-page="' +
                p +
                '" class="' +
                (p === page ? "selected" : "") +
                '" aria-current="' +
                (p === page ? "page" : "false") +
                '">' +
                navIcon(p) +
                "<span>" +
                ({
                  Chairside: "Record use",
                  Materials: "Stock",
                  Buying: "Buying review",
                }[p] || p) +
                "</span>" +
                (p === "Alerts" && alertCount
                  ? '<span class="nav-badge">' + alertCount + "</span>"
                  : "") +
                "</button>",
            )
            .join(""),
      )
      .join("") +
    '</nav><div class="account"><b>' +
    esc(actor.name) +
    "</b><small>" +
    esc(actor.role) +
    "</small>" +
    (demo
      ? '<label class="demo-role">Preview role<select id="demo-role">' +
        options(
          roles.map((r) => [r, r]),
          actor.role,
        ) +
        "</select></label>"
      : "") +
    '<button data-form="' +
    (demo ? "login" : "logout") +
    '">' +
    (demo ? "Sign in to practice" : "Sign out") +
    '</button></div></aside><main id="workspace" tabindex="-1"><div class="top"><span>Practice inventory</span><span>' +
    (demo
      ? ksdPreview
        ? "King’s Street Dental preview · sample data"
        : "Sample practice · saved on this device"
      : esc(state.name)) +
    '</span></div><article><div class="title"><div><small>' +
    date(dateAfter(0)) +
    "</small><h1>" +
    titles[page] +
    '</h1></div><div class="actions">' +
    (page === "Overview"
      ? '<button class="primary" data-page="Buying">Review purchasing</button>' +
        button("Record use", "Usage") +
        '<button data-page="Reports" data-report="Materials baseline">Materials baseline</button>' +
        '<div class="overview-actions">' +
        overviewActions() +
        "</div>" +
        '<details class="overview-more"><summary>More actions</summary><div class="actions">' +
        overviewActions() +
        "</div></details>"
      : mainAction &&
          (manager() ||
            (actor.transfer && mainAction[1] === "Transfer") ||
            ["Usage", "Stock count", "Count sheet"].includes(mainAction[1]))
        ? button(...mainAction, true)
        : "") +
    "</div></div>" +
    (pendingCount && !demo
      ? '<p class="notice" role="status">Pending stock entries on this device: ' +
        pendingCount +
        (conflict
          ? ' <button data-form="resolveOffline">Review queued entry</button>'
          : "") +
        "</p>"
      : "") +
    (notice
      ? '<p role="status" class="notice">' +
        esc(notice) +
        (conflict && !pendingCount
          ? ' <button data-form="resolveOffline">Review queued entry</button>'
          : "") +
        "</p>"
      : "") +
    (page === "Materials" && manager()
      ? section(
          "Opening stock",
          "<p>Verify the opening quantity for each batch and location.</p>",
          button("Import CSV", "Catalogue import") +
            " " +
            button("Enter opening batch", "Opening balance"),
        )
      : "") +
    (page === "Settings" && !demo && actor.role === "Owner" && state.billing
      ? section(
          "Practice plan",
          "<p>" +
            (state.billing.status === "active"
              ? "Active practice account"
              : state.billing.status === "trial"
                ? "Evaluation period · ends " +
                  date(state.billing.trialEnd.slice(0, 10))
                : esc(state.billing.status)) +
            "</p>" +
            (state.billing.configured
              ? '<button data-billing="' +
                (["active", "past_due", "trialing"].includes(
                  state.billing.status,
                )
                  ? "portal"
                  : "checkout") +
                '">Manage subscription</button>'
              : ""),
        )
      : "") +
    (page === "Reports" && manager() ? ownerMeasures() : "") +
    content() +
    '</article></main></div><dialog aria-labelledby="dialog-title"><form method="dialog"></form></dialog>';
}
function options(rows, selected) {
  return rows
    .map(
      ([v, l]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (v === selected ? "selected" : "") +
        ">" +
        esc(l) +
        "</option>",
    )
    .join("");
}
function form(type, record, suggestion = {}) {
  if (
    [
      "Material detail",
      "Supplier detail",
      "Count detail",
      "Order detail",
      "Batch detail",
    ].includes(type)
  )
    return detail(type, record);
  const d = root.querySelector("dialog"),
    f = d ? d.querySelector("form") : root.querySelector(".auth-form"),
    inline = !d,
    obj =
      state.materials.find((x) => x.id === record) ||
      state.suppliers.find((x) => x.id === record) ||
      {};
  const field = (key, label, kind = "text", value = "", extra = "") =>
    "<label>" +
    label +
    '<input name="' +
    key +
    '" type="' +
    kind +
    '" value="' +
    esc(value) +
    '" ' +
    extra +
    " required></label>";
  const qty = (label = "Quantity", key = "qty", v = "", min = ".001") =>
    field(key, label, "number", v, 'step=".001" min="' + min + '"');
  const list = (key, label, rows, val) =>
    "<label>" +
    label +
    '<select required name="' +
    key +
    '">' +
    options(rows, val) +
    "</select></label>";
  const loc = (key) =>
    list(
      key,
      key === "destination" ? "Destination" : "Location",
      state.locations.map((x) => [x, x]),
    );
  const mats = list(
      "material",
      "Material",
      state.materials.filter((x) => x.active).map((x) => [x.id, x.name]),
    ),
    sup = list(
      "supplier",
      "Supplier",
      state.suppliers.map((x) => [x.id, x.name]),
      obj.supplier,
    );
  const lots = list(
    "lot",
    "Material, batch and location",
    state.lots
      .filter(
        (l) =>
          type === "Stock count" ||
          (l.qty > 0 &&
            (!["Usage", "Transfer"].includes(type) ||
              (l.expiry >= dateAfter(0) && !l.quarantined))),
      )
      .sort((a, b) => a.expiry.localeCompare(b.expiry))
      .map((l) => [
        l.id,
        m(l.material)?.name +
          " · " +
          l.batch +
          " · " +
          l.location +
          " · " +
          l.qty +
          " " +
          m(l.material)?.unit,
      ]),
  );
  const auth =
    field(
      "email",
      "Practice email",
      "email",
      "",
      'autocomplete="username" autocapitalize="none" spellcheck="false"',
    ) +
    field(
      "password",
      type === "recover" ? "New password" : "Password",
      "password",
      "",
      'autocomplete="' +
        (type === "login" ? "current-password" : "new-password") +
        '"',
    );
  const calc =
    type === "Buying decision" ? review(state, obj, dateAfter(0)) : null;
  const offers = calc ? quotes(state, obj, calc, dateAfter(0)) : [];
  const fields = {
    invite:
      field("email", "Staff email", "email") +
      list(
        "role",
        "Staff role",
        roles.map((r) => [r, r]),
      ),
    Stockout:
      mats +
      loc("location") +
      qty("Quantity unavailable") +
      field("reason", "Impact on the surgery"),
    "Supplier credit":
      list(
        "receipt",
        "Invoiced receipt",
        state.events
          .filter(
            (e) =>
              e.type === "Receive" && e.lot && Number.isFinite(e.invoiceNet),
          )
          .map((e) => [
            e.id,
            e.invoice + " · " + m(e.material)?.name + " · " + e.qty,
          ]),
      ) +
      qty("Units returned", "qty", 0, "0") +
      qty("Net credit (£)", "credit", 0, "0") +
      field("reference", "Credit note reference"),
    "Catalogue import":
      "<p>Choose a CSV with the column headings below. Enter pack prices in GBP and minimum stock in usage units.</p><code>" +
      columns.join(", ") +
      '</code><label>Catalogue CSV<input type="file" name="catalogue" accept=".csv,text/csv" required></label><div id="preview"></div>',
    Procedure:
      loc("source") +
      field("reason", "Procedure name") +
      '<div id="procedureLines" class="fields"></div><button type="button" id="addUse">Add material</button><label class="check"><input name="favourite" type="checkbox">Save material list on this device</label>',

    "Buying decision": calc
      ? "<p><b>" +
        esc(obj.name) +
        "</b> · " +
        esc(obj.unit) +
        "</p><p>" +
        calc.need +
        " required − " +
        calc.usable +
        " usable − " +
        calc.inbound +
        " arriving in time = " +
        calc.short +
        " short. " +
        calc.packs +
        " catalogue packs of " +
        calc.pack +
        " cover the gap.</p><p>" +
        (calc.complete
          ? "Based on four reconciled weeks of usage."
          : "Based on the configured target or minimum. Four reconciled weeks of usage are required for forecasting.") +
        " Lead time " +
        calc.lead +
        " days. Review interval " +
        calc.interval +
        " days. " +
        calc.late +
        " inbound units outside the delivery window. " +
        calc.risk +
        " short-dated units to review.</p>" +
        (transferOptions(state, obj, dateAfter(0)).length
          ? '<div class="notice"><b>Transfer options before buying</b>' +
            transferOptions(state, obj, dateAfter(0))
              .map(
                (t) =>
                  "<p>" +
                  esc(t.source) +
                  " → " +
                  esc(t.target) +
                  " · " +
                  t.qty +
                  " " +
                  esc(obj.unit) +
                  " · " +
                  esc(t.batch) +
                  " " +
                  transferLink("Review transfer", t.lot, t.target, t.qty) +
                  "</p>",
              )
              .join("") +
            "</div>"
          : "") +
        table(
          ["Location", "Batch", "Expiry", "Available"],
          state.lots
            .filter(
              (l) =>
                l.material === obj.id &&
                l.qty > 0 &&
                !l.quarantined &&
                l.expiry >= dateAfter(0),
            )
            .map((l) => [esc(l.location), esc(l.batch), date(l.expiry), l.qty]),
        ) +
        list(
          "action",
          "Decision",
          ["Draft order", "Defer", "Use existing stock"].map((x) => [x, x]),
          calc.short > 0
            ? "Draft order"
            : calc.inbound > 0
              ? "Defer"
              : "Use existing stock",
        ) +
        '<label id="review-date" hidden>Review again on<input type="date" name="reviewOn" min="' +
        dateAfter(1) +
        '" value="' +
        dateAfter(Math.max(1, calc.interval)) +
        '"></label>' +
        list(
          "offer",
          "Supplier and delivered total incl. tax",
          offers.map((o) => [
            o.id || "catalogue",
            supplier(o.supplier) +
              " · " +
              o.packs +
              " × " +
              o.pack +
              " · " +
              money(o.total) +
              (o.eligible ? "" : " · below minimum"),
          ]),
        ) +
        '<label>Override pack quantity (optional)<input type="number" min="1" step="1" name="overridePacks"></label>' +
        field("reason", "Decision or override reason")
      : "",
    "Supplier quote":
      mats +
      sup +
      field("reference", "Quote reference") +
      qty("Units per pack", "pack", 1) +
      qty("Pack price (£)", "price", 0, "0") +
      qty("Shipping (£, net)", "shipping", 0, "0") +
      qty("Minimum goods value (£)", "minimum", 0, "0") +
      qty("Discount (%)", "discount", 0, "0") +
      qty("VAT (%)", "vat", 20, "0") +
      field("validUntil", "Valid until", "date", dateAfter(30)),
    "Opening balance":
      mats +
      loc("location") +
      field("batch", "Batch") +
      field("expiry", "Expiry", "date") +
      '<label>Serial number (if applicable)<input name="serialNumber"></label>' +
      qty("Verified quantity") +
      qty("Unit cost (£)", "cost", 0, "0"),

    delegation:
      list(
        "staff",
        "Dental nurse",
        (state.staff || [])
          .filter((u) => !u.suspended && u.role === "Dental nurse")
          .map((u) => [u.id, u.name]),
      ) +
      '<label class="check"><input type="checkbox" name="receive">Receive deliveries</label><label class="check"><input type="checkbox" name="transfer">Transfer stock</label>',
    preferences:
      list(
        "staff",
        "Recipient",
        (state.staff || [])
          .filter((u) => !u.suspended)
          .map((u) => [u.id, u.name]),
      ) +
      alertKinds
        .map(
          (k) =>
            '<label class="check"><input type="checkbox" name="kinds" value="' +
            esc(k) +
            '">' +
            esc(k) +
            "</label>",
        )
        .join(""),
    resolveOffline: conflict
      ? "<p>" +
        esc(
          conflict.error || "Review this pending entry with the current stock.",
        ) +
        "</p>" +
        table(
          ["Material", "Batch", "Location", "Requested", "Current balance"],
          (conflict.lines || [conflict]).map((line) => {
            const lot = state.lots.find((l) => l.id === line.lot);
            return [
              esc(m(lot?.material)?.name),
              esc(lot?.batch),
              esc(lot?.location),
              esc(Number(line.qty) + Number(line.waste || 0)),
              esc(lot?.qty ?? "Unavailable"),
            ];
          }),
        ) +
        "<p>Cancel to keep this entry pending. Discard it to enter the corrected quantities.</p>"
      : "",
    Material:
      '<label>Material ID (optional)<input name="code" placeholder="Auto (e.g. MAT001)" value="' +
      esc(obj.code) +
      '"></label>' +
      field("name", "Material name", "text", obj.name) +
      list(
        "category",
        "Category",
        allCategories().map((c) => [c, c]),
        obj.category || allCategories()[0],
      ) +
      field("unit", "Stock unit", "text", obj.unit) +
      qty("Minimum stock", "minimum", obj.minimum || 0, "0") +
      qty("Purchase pack price (£)", "price", obj.price || 0, "0") +
      sup +
      list(
        "active",
        "Status",
        [
          ["true", "Active"],
          ["false", "Inactive"],
        ],
        String(obj.active ?? true),
      ) +
      '<details><summary>Purchasing and storage details</summary><div class="fields">' +
      textFields(
        [
          ["brand", "Brand"],
          ["description", "Description"],
          ["supplierCode", "Supplier product code"],
          ["manufacturerCode", "Manufacturer reference"],
          ["gtin", "Product barcode (EAN-13 or GTIN-14)"],
          ["otherSuppliers", "Alternative suppliers"],
          ["storage", "Storage requirements"],
          ["purchaseUnit", "Purchasing unit"],
        ],
        obj,
      ) +
      '<label>Default storage location<select name="defaultLocation">' +
      options(
        [["", "None"], ...state.locations.map((x) => [x, x])],
        obj.defaultLocation || "",
      ) +
      "</select></label>" +
      '<label class="check"><input name="serialised" type="checkbox" ' +
      (obj.serialised ? "checked" : "") +
      ">Track individual serial numbers</label>" +
      '<label class="check"><input name="highRisk" type="checkbox" ' +
      (obj.highRisk ? "checked" : "") +
      ">Require a second staff member for use</label>" +
      qty("Stock units per purchasing unit", "packSize", obj.packSize || 1) +
      qty("Default VAT (%)", "vat", obj.vat || 0, "0") +
      list(
        "essential",
        "Essential for scheduled treatment",
        [
          ["no", "No"],
          ["yes", "Yes"],
        ],
        obj.essential ? "yes" : "no",
      ) +
      qty("Supplier lead time (days)", "leadDays", obj.leadDays ?? 7, "0") +
      qty(
        "Buying review interval (days)",
        "reviewDays",
        obj.reviewDays ?? 7,
        "1",
      ) +
      qty("Maximum stock", "target", obj.target || 0, "0") +
      qty("Reorder quantity", "reorder", obj.reorder || 0, "0") +
      "</div></details>",
    Supplier:
      field("name", "Supplier name", "text", obj.name) +
      '<label class="check"><input type="checkbox" name="preferred" ' +
      (obj.preferred ? "checked" : "") +
      ">Preferred supplier</label>" +
      '<label>Contact details<input name="contact" value="' +
      esc(obj.contact) +
      '"></label>' +
      textFields(
        [
          ["email", "Email"],
          ["telephone", "Telephone"],
          ["address", "Billing address"],
          ["website", "Website"],
          ["account", "Account reference"],
          ["terms", "Payment terms"],
        ],
        obj,
      ),
    Category: field("name", "Category name"),
    Location:
      field("name", "Location name") +
      '<label>Parent location<select name="parent">' +
      options([["", "Practice"], ...state.locations.map((x) => [x, x])]) +
      "</select></label>",
    "Approval limit":
      '<label>Manager approval limit (£)<input name="limit" type="number" min="0" step="0.01" required value="' +
      esc((state.managerApprovalPence || 0) / 100) +
      '"></label><p>Enter zero to reserve approval for the owner.</p>',
    Costing: list(
      "method",
      "Valuation method",
      ["Receipt cost", "Weighted average"].map((x) => [x, x]),
      state.costing,
    ),
    Order:
      mats +
      sup +
      qty() +
      qty(
        "Unit price (£)",
        "price",
        state.materials.find((x) => x.active)?.price || 0,
        "0",
      ) +
      qty("VAT (%)", "vat", 20, "0") +
      list("emergency", "Order type", [
        ["false", "Routine"],
        ["true", "Emergency"],
      ]) +
      field("expected", "Expected delivery", "date", dateAfter(7)) +
      list("status", "Order status", [["Draft", "Draft"]]) +
      qty("Discount (%)", "discount", 0, "0") +
      qty("Delivery charge (£)", "shipping", 0, "0") +
      textFields([["notes", "Order notes"]]),
    Receive:
      list(
        "order",
        "Outstanding order",
        state.orders
          .filter(
            (o) =>
              o.received < o.qty &&
              ["Sent", "Part received"].includes(o.status || "Sent"),
          )
          .map((o) => [
            o.id,
            o.number +
              " · " +
              m(o.material)?.name +
              " · " +
              (o.qty - o.received) +
              " outstanding",
          ]),
      ) +
      qty() +
      field("batch", "Batch number") +
      '<label>Serial number (if applicable)<input name="serialNumber"></label>' +
      field("expiry", "Expiry date", "date") +
      loc("location") +
      list("condition", "Delivery condition", [
        ["accepted", "Accepted"],
        ["held", "Hold for review"],
      ]) +
      '<label>Reason for holding (if applicable)<input name="holdReason"></label>' +
      '<label>Invoice reference<input name="invoice"></label>' +
      (manager()
        ? '<label>Actual delivered net cost for this receipt (£, including allocated delivery)<input name="invoiceNet" type="number" min="0" step=".01"></label>'
        : "") +
      textFields([
        ["deliveryNote", "Delivery note reference"],
        ["manufacturer", "Manufacturer"],
      ]),
    document:
      list(
        "order",
        "Order",
        state.orders.map((o) => [o.id, o.number]),
      ) +
      '<label>Invoice or credit note reference (if applicable)<input name="invoiceReference" maxlength="150"></label><label>PDF (up to 500 KB)<input type="file" name="file" accept="application/pdf" required></label>',
    suspend: list(
      "staff",
      "Staff account",
      (state.staff || [])
        .filter((u) => u.id !== actor.id && !u.suspended)
        .map((u) => [u.id, u.name + " (" + u.role + ")"]),
    ),
    unsuspend: list(
      "staff",
      "Suspended staff account",
      (state.staff || [])
        .filter((u) => u.id !== actor.id && u.suspended)
        .map((u) => [u.id, u.name + " (" + u.role + ")"]),
    ),
    Usage:
      lots +
      qty("Quantity used", "qty", 1) +
      '<label>Treatment category (optional)<input name="reason" list="treatment-categories" maxlength="100"></label><datalist id="treatment-categories"><option value="Restoration"><option value="Root canal"><option value="Extraction"><option value="Crown & bridge"><option value="Hygiene"><option value="Implantology"><option value="Orthodontics"><option value="Examination"></datalist><details><summary>Add waste</summary><div class="fields">' +
      qty("Quantity wasted", "waste", 0, "0") +
      list(
        "wasteCategory",
        "Waste reason",
        wastageReasons.map((r) => [r, r]),
      ) +
      '<label>Waste details (optional)<input name="wasteReason" maxlength="160"></label></div></details>',
    Recall: field("reason", "Manufacturer or MHRA notice reference"),
    "Close recall": field("reason", "Action taken and resolution"),
    Wastage:
      lots +
      qty() +
      list(
        "reasonKind",
        "Reason for wastage",
        wastageReasons.map((r) => [r, r]),
      ) +
      '<label>Additional details (required if Other)<input name="reason" maxlength="160"></label>',
    Transfer:
      lots + qty() + loc("destination") + field("reason", "Transfer reason"),
    "Delivery discrepancy":
      list(
        "order",
        "Order",
        state.orders.map((o) => [o.id, o.number + " · " + m(o.material)?.name]),
      ) +
      list(
        "kind",
        "Discrepancy type",
        discrepancyKinds.map((k) => [k, k]),
      ) +
      qty("Affected quantity", "qty", "", "0") +
      field("reason", "Details"),
    "Resolve discrepancy":
      list(
        "discrepancy",
        "Discrepancy",
        (state.discrepancies || [])
          .filter((d) => d.status === "Open")
          .map((d) => [d.id, d.reason]),
      ) + field("reason", "Resolution"),
    "Order status":
      list(
        "order",
        "Order",
        state.orders
          .filter((o) =>
            [
              "Draft",
              "Awaiting approval",
              "Approved",
              "Sent",
              "Part received",
            ].includes(o.status),
          )
          .map((o) => [
            o.id,
            o.number + " · " + m(o.material)?.name + " · " + o.status,
          ]),
      ) +
      list(
        "status",
        "New status",
        ["Awaiting approval", "Approved", "Sent", "Closed", "Cancelled"].map(
          (x) => [x, x],
        ),
      ),
    Undo: field("reason", "Reason for undo", "text", "Entry recorded in error"),
    locations:
      list(
        "staff",
        "Clinical staff",
        (state.staff || [])
          .filter((u) => ["Dentist", "Dental nurse"].includes(u.role))
          .map((u) => [u.id, u.name]),
      ) +
      "<p>Choose the locations this person may use. An empty selection gives access to all practice locations.</p>" +
      state.locations
        .map(
          (l) =>
            '<label class="check"><input type="checkbox" name="rooms" value="' +
            esc(l) +
            '">' +
            esc(l) +
            "</label>",
        )
        .join(""),
    Quarantine: lots + field("reason", "Reason for quarantine or release"),
    Correction:
      list(
        "event",
        "Entry to reverse",
        state.events
          .filter(
            (e) =>
              e.lot &&
              ["Usage", "Wastage"].includes(e.type) &&
              !state.events.some((x) => x.reverses === e.id),
          )
          .map((e) => [
            e.id,
            date(e.time.slice(0, 10)) +
              " · " +
              e.type +
              " · " +
              m(e.material)?.name +
              " · " +
              e.qty,
          ]),
      ) +
      field("reason", "Reason for reversal") +
      "<p>Record the replacement as a new usage or wastage entry.</p>",
    "Count sheet":
      '<label>Location<select name="countLocation">' +
      options([["", "All locations"], ...state.locations.map((l) => [l, l])]) +
      "</select></label>" +
      '<label>Category<select name="countCategory">' +
      options([
        ["", "All categories"],
        ...[...new Set(state.materials.map((m) => m.category))].map((c) => [
          c,
          c,
        ]),
      ]) +
      "</select></label>" +
      '<div id="count-lines"></div>' +
      field("reason", "Count note or discrepancy explanation"),
    "Stock count":
      lots +
      qty("Physically counted", "qty", "", "0") +
      field("reason", "Count note or discrepancy explanation"),
    login:
      auth +
      '<label>Authenticator code (owners and managers)<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><a class="auth-recover" href="/recover">Forgot your password?</a>',
    recover: auth + field("recovery", "Account recovery code"),
    register:
      (invitation
        ? ""
        : field("practice", "Practice name") +
          list("market", "Practice region", [["GB", "United Kingdom · GBP"]])) +
      field("name", "Your name") +
      auth +
      (invitation
        ? ""
        : '<button type="button" id="verifyEmail">Send email code</button>' +
          field("verification", "Email verification code")) +
      '<label>Authenticator setup key<input readonly name="secret" value="' +
      [...crypto.getRandomValues(new Uint8Array(32))]
        .map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32])
        .join("") +
      '"></label><small>Enter this key in your authenticator app as a time-based key.</small>' +
      field("code", "Six-digit authenticator code"),
    staff:
      field("name", "Staff name") +
      list(
        "role",
        "Role",
        roles.map((x) => [x, x]),
      ) +
      auth,
    logout: "<p>End this practice session?</p>",
  };
  const labels = {
    Procedure: "Confirm procedure usage",
    "Catalogue import": "Import catalogue",
    "Supplier credit": "Record supplier credit",
    invite: "Invite staff",
    "Buying decision": "Save buying decision",
    "Opening balance": "Verify opening batch",
    "Supplier quote": "Save supplier quote",
    preferences: "Email alert preferences",
    resolveOffline: "Discard and re-enter",
    Category: "Add category",
    recover: "Recover password",
    document: "Attach invoice or delivery note",
    suspend: "Suspend access",
    unsuspend: "Reactivate access",
    Quarantine: "Review batch",
    Correction: "Reverse an entry",
    locations: "Set location access",
    Recall: "Record recall",
    "Close recall": "Resolve recall",
    Undo: "Undo entry",
    "Approval limit": "Set manager approval limit",
    "Order status": "Update order",
    login: "Sign in",
    register: "Create practice",
    staff: "Add staff",
    logout: "Sign out",
    Usage: "Record use",
    Recall: "Record recall",
    "Close recall": "Resolve recall",
    Wastage: "Record wastage",
    Receive: "Receive stock",
    Order: "Create purchase order",
    Transfer: "Transfer stock",
    "Stock count": "Record physical count",
    "Count sheet": "Submit stock count",
  };
  const submitLabel =
    type === "register" && invitation
      ? "Set up account"
      : labels[type] || "Save";
  f.innerHTML =
    (inline
      ? ""
      : '<header><h2 id="dialog-title">' +
        esc(labels[type] || (record ? "Edit " : "Add ") + type.toLowerCase()) +
        "</h2>" +
        closeControl +
        "</header>") +
    '<div class="fields">' +
    fields[type] +
    '</div><p class="error" role="alert"></p><footer>' +
    (inline ? "" : '<button type="button" data-close>Cancel</button>') +
    '<button class="primary' +
    (["Recall", "suspend"].includes(type) ? " danger" : "") +
    '">' +
    submitLabel +
    "</button></footer>";
  if (inline && f.elements.password) {
    const password = f.elements.password;
    password.id = "auth-password";
    const control = document.createElement("button");
    control.type = "button";
    control.className = "glass-control password-toggle";
    control.innerHTML = navIcon("eye", 18);
    control.setAttribute("aria-controls", password.id);
    control.setAttribute("aria-label", "Show password");
    control.onclick = () => {
      const show = password.type === "password";
      password.type = show ? "text" : "password";
      control.innerHTML = navIcon(show ? "hide" : "eye", 18);
      control.setAttribute(
        "aria-label",
        show ? "Hide password" : "Show password",
      );
    };
    const wrapper = document.createElement("div");
    wrapper.className = "password-control";
    const label = password.parentElement;
    const group = document.createElement("div");
    group.className = "password-field";
    label.replaceWith(group);
    label.htmlFor = password.id;
    group.append(label, wrapper);
    wrapper.append(password, control);
  }
  if (record && f.elements.order && state.orders.some((o) => o.id === record))
    f.elements.order.value = record;
  if (record && f.elements.lot && state.lots.some((l) => l.id === record))
    f.elements.lot.value = record;
  if (type === "Order status") {
    const update = () => {
      const current = state.orders.find((o) => o.id === f.elements.order.value);
      const next = {
        Draft: ["Awaiting approval", "Cancelled"],
        "Awaiting approval": canApproveOrder(state, actor, current)
          ? ["Approved", "Cancelled"]
          : ["Cancelled"],
        Approved: ["Sent", "Cancelled"],
        Sent: ["Cancelled"],
        "Part received": ["Closed"],
      };
      f.elements.status.innerHTML = options(
        (next[current?.status] || []).map((v) => [v, v]),
      );
    };
    f.elements.order.onchange = update;
    update();
  }
  let importRows = [];
  if (type === "Catalogue import") {
    f.elements.catalogue.onchange = async () => {
      importRows = [];
      try {
        const file = f.elements.catalogue.files[0];
        if (file.size > 250000) throw Error("Choose a CSV under 250 KB.");
        importRows = parseCatalogue(await file.text());
        const names = new Set(state.materials.map((m) => m.name.toLowerCase()));
        for (const row of importRows) {
          const key = row.name.toLowerCase();
          if (names.has(key)) throw Error("Duplicate material: " + row.name);
          names.add(key);
        }
        f.querySelector("#preview").innerHTML = table(
          ["Material", "Units per pack", "Pack price", "Supplier"],
          importRows.map((r) => [
            esc(r.name),
            esc(r.packSize) + " " + esc(r.unit),
            esc(r.price),
            esc(r.supplier),
          ]),
        );
        f.querySelector(".error").textContent = "";
      } catch (e) {
        importRows = [];
        f.querySelector(".error").textContent = e.message;
      }
    };
  }
  if (["Usage", "Procedure"].includes(type)) {
    const witnessBox = document.createElement("fieldset");
    witnessBox.className = "fields";
    witnessBox.hidden = true;
    witnessBox.id = "witness-fields";
    witnessBox.innerHTML =
      '<legend>Second staff confirmation</legend><label>Witness email<input name="witnessEmail" type="email" autocomplete="off"></label><label>Witness password<input name="witnessPassword" type="password" autocomplete="off"></label><label>Witness authenticator code (owners and managers)<input name="witnessCode" inputmode="numeric" maxlength="6"></label>';
    f.querySelector(".fields").append(witnessBox);
    const refresh = () => {
      const selected = [
        ...f.querySelectorAll("select[name=lot],select[name=batchLine]"),
      ].map((el) => m(state.lots.find((l) => l.id === el.value)?.material));
      witnessBox.hidden = !selected.some((item) => item?.highRisk);
    };
    f.addEventListener("change", refresh);
    queueMicrotask(refresh);
  }
  if (type === "Procedure") {
    const key = "dentax-list-" + actor.id,
      roomKey = "dentax-room-" + actor.id;
    if (state.locations.includes(localStorage.getItem(roomKey)))
      f.elements.source.value = localStorage.getItem(roomKey);
    const add = (material, amount) => {
      const eligible = state.lots
        .filter(
          (l) =>
            l.location === f.elements.source.value &&
            l.qty > 0 &&
            !l.quarantined &&
            l.expiry >= dateAfter(0),
        )
        .sort((a, b) => a.expiry.localeCompare(b.expiry));
      let block = document.createElement("fieldset");
      block.className = "fields procedure-line";
      block.innerHTML =
        list(
          "batchLine",
          "Batch",
          eligible.map((l) => [
            l.id,
            m(l.material)?.name +
              " · " +
              l.batch +
              " · " +
              l.qty +
              " " +
              m(l.material)?.unit,
          ]),
          eligible.find((l) => l.material === material)?.id,
        ) +
        qty("Quantity used", "amount", amount || 1) +
        '<button type="button">Remove line</button>';
      if (material && !eligible.some((l) => l.material === material))
        block.querySelector("select").selectedIndex = -1;
      block.querySelector("button").onclick = () => block.remove();
      f.querySelector("#procedureLines").append(block);
    };
    const load = () => {
      f.querySelector("#procedureLines").replaceChildren();
      const pref = JSON.parse(localStorage.getItem(key) || "null");
      if (pref) {
        f.elements.reason.value = pref.name;
        pref.lines.forEach((l) => add(l.material, l.qty));
      } else add();
    };
    f.querySelector("#addUse").onclick = () => add();
    f.elements.source.onchange = load;
    load();
  }
  if (["Usage", "Wastage", "Transfer", "Stock count"].includes(type)) {
    const wrap = document.createElement("div");
    wrap.className = "fields";
    wrap.innerHTML =
      list(
        "source",
        "Source location",
        state.locations.map((x) => [x, x]),
      ) +
      '<label>Find material<input type="search" name="findMaterial" placeholder="Material name, ID or GS1 barcode"></label><button type="button" class="btn-icon" id="scan-material">' +
      navIcon("scan", 16) +
      'Scan barcode</button><div id="camera-view"></div>';
    f.querySelector(".fields").prepend(wrap);
    const savedRoom = localStorage.getItem("dentax-room-" + actor.id);
    if (state.locations.includes(savedRoom))
      f.elements.source.value = savedRoom;
    const focusLot = state.lots.find((l) => l.id === record);
    if (focusLot) f.elements.source.value = focusLot.location;
    else if (!state.locations.includes(savedRoom) && type === "Usage")
      f.elements.source.value =
        state.locations.find((r) => r.startsWith("Surgery")) ||
        state.locations[0];
    const all = [...f.elements.lot.options].map((o) => [o.value, o.text]);
    const today = dateAfter(0);
    const update = () => {
      const searchVal = f.elements.findMaterial.value.trim();
      const parsed = parseBarcodeInput(searchVal);
      const q = searchVal.toLowerCase();
      const gtinQuery = parsed.gtin || searchVal.replace(/^0(?=.{13}$)/, "");
      const matchesMaterial = (mat) =>
        !q ||
        mat?.name.toLowerCase().includes(q) ||
        String(mat?.code || "")
          .toLowerCase()
          .includes(q) ||
        (mat?.gtin && mat.gtin.replace(/^0(?=.{13}$)/, "") === gtinQuery);
      let matchedLots = state.lots.filter(
        (l) =>
          l.location === f.elements.source.value &&
          matchesMaterial(m(l.material)),
      );
      if (parsed.batch) {
        const exactBatch = matchedLots.filter((l) => l.batch === parsed.batch);
        if (exactBatch.length) matchedLots = exactBatch;
      }
      const ids = matchedLots.map((l) => l.id);
      const filtered = all.filter(([id]) => ids.includes(id));
      f.elements.lot.innerHTML = options(filtered);
      const errBox = f.querySelector(".error");
      if (q && !filtered.length && ["Usage", "Transfer"].includes(type)) {
        const blocked = matchedLots.filter(
          (l) => l.qty > 0 && (l.quarantined || l.expiry < today),
        );
        errBox.textContent = blocked.length
          ? "Warning: matching batch(es) in " +
            f.elements.source.value +
            " are expired or quarantined and cannot be used."
          : "";
      } else if (errBox.textContent.startsWith("Warning: matching batch")) {
        errBox.textContent = "";
      }
    };
    f.elements.source.onchange = update;
    f.querySelector("#scan-material").onclick = () =>
      openCamera(f.querySelector("#camera-view"), d, (code) => {
        f.elements.findMaterial.value = code;
        update();
        if (!f.elements.lot.value && !f.querySelector(".error").textContent)
          f.querySelector(".error").textContent =
            "No matching usable batch in this location.";
      });
    f.elements.findMaterial.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        update();
        f.elements.qty?.focus();
      }
    };
    f.elements.findMaterial.oninput = update;
    update();
    if (focusLot) f.elements.lot.value = focusLot.id;
  }
  if (type === "delegation") {
    const refresh = () => {
      const nurse = state.staff.find((u) => u.id === f.elements.staff.value);
      f.elements.receive.checked = !!nurse?.receive;
      f.elements.transfer.checked = !!nurse?.transfer;
    };
    f.elements.staff.onchange = refresh;
    refresh();
  }
  if (type === "locations") {
    const refresh = () => {
      const rooms =
        state.staff.find((u) => u.id === f.elements.staff.value)
          ?.allowed_locations || [];
      f.querySelectorAll("[name=rooms]").forEach((box) => {
        box.checked = rooms.includes(box.value);
      });
    };
    f.elements.staff.onchange = refresh;
    refresh();
  }
  if (type === "preferences") {
    const update = () => {
      const user = state.staff.find((u) => u.id === f.elements.staff.value);
      for (const box of f.querySelectorAll("[name=kinds]"))
        box.checked = user?.alert_kinds?.includes(box.value) || false;
    };
    f.elements.staff.onchange = update;
    update();
  }
  if (type === "Order") {
    const extra = document.createElement("div");
    extra.className = "fields";
    const more = document.createElement("button");
    more.type = "button";
    more.textContent = "Add another material";
    const summary = document.createElement("p");
    summary.className = "notice";
    summary.id = "order-estimate";
    summary.setAttribute("aria-live", "polite");
    f.querySelector(".fields").append(extra, more, summary);
    const recalc = () => {
      try {
        const blocks = [f, ...f.querySelectorAll(".extra-line")];
        const shipping = Number(
          f.querySelector('[name="shipping"]')?.value || 0,
        );
        let netPence = 0,
          grossPence = 0;
        blocks.forEach((el, idx) => {
          const lineQty = Number(el.querySelector('[name="qty"]')?.value || 0);
          const linePrice = Number(
            el.querySelector('[name="price"]')?.value || 0,
          );
          const lineDiscount = Number(
            el.querySelector('[name="discount"]')?.value || 0,
          );
          const lineVat = Number(el.querySelector('[name="vat"]')?.value || 0);
          const amounts = purchaseAmounts(
            lineQty,
            linePrice,
            lineDiscount,
            lineVat,
            idx === 0 ? shipping : 0,
          );
          netPence += amounts.netPence;
          grossPence += amounts.grossPence;
        });
        summary.textContent =
          "Estimated order total: " +
          money(grossPence / 100) +
          " incl. VAT & delivery (" +
          money(netPence / 100) +
          " ex VAT)";
      } catch {
        summary.textContent = "";
      }
    };
    more.onclick = () => {
      let block = document.createElement("fieldset");
      block.className = "fields extra-line";
      block.innerHTML =
        "<legend>Additional material</legend>" +
        mats +
        qty() +
        qty("Pack price (£)", "price", 0, "0") +
        qty("VAT (%)", "vat", 20, "0") +
        qty("Discount (%)", "discount", 0, "0") +
        '<button type="button">Remove line</button>';
      block.querySelector("button").onclick = () => {
        block.remove();
        recalc();
      };
      const select = block.querySelector("select");
      select.onchange = () => {
        block.querySelector("[name=price]").value = m(select.value)?.price || 0;
        block.querySelector("[name=vat]").value = m(select.value)?.vat ?? 20;
        recalc();
      };
      extra.append(block);
      select.onchange();
    };
    const update = () => {
      let item = m(f.querySelector('[name="material"]').value);
      if (item) {
        f.querySelector('[name="price"]').value = item.price;
        f.querySelector('[name="vat"]').value = item.vat ?? 20;
        f.elements.supplier.value = item.supplier;
      }
      recalc();
    };
    f.addEventListener("input", recalc);
    f.querySelector('[name="material"]').onchange = update;
    update();
  }
  if (type === "Receive") {
    const scanBox = document.createElement("div");
    scanBox.className = "fields";
    scanBox.innerHTML =
      '<label>Scan or paste product / GS1 barcode<input type="search" name="receiveBarcode" placeholder="EAN-13, GTIN-14 or GS1 string"></label><button type="button" class="btn-icon" id="scan-receive">' +
      navIcon("scan", 16) +
      'Scan barcode</button><div id="receive-camera-view"></div>';
    f.querySelector(".fields").prepend(scanBox);
    const applyDefaultLocation = (block) => {
      const orderSelect = block.querySelector('select[name="order"]');
      const locSelect = block.querySelector('select[name="location"]');
      if (!orderSelect || !locSelect) return;
      const ord = state.orders.find((o) => o.id === orderSelect.value);
      const def = m(ord?.material)?.defaultLocation;
      if (def && state.locations.includes(def)) locSelect.value = def;
    };
    const mainOrderSelect = f.querySelector('select[name="order"]');
    if (mainOrderSelect) {
      mainOrderSelect.onchange = () => applyDefaultLocation(f);
    }
    applyDefaultLocation(f);
    const applyReceiveBarcode = (raw) => {
      const parsed = parseBarcodeInput(raw);
      if (!parsed.gtin) return;
      const openLine = state.orders.find(
        (o) =>
          o.received < o.qty &&
          ["Sent", "Part received"].includes(o.status || "Sent") &&
          m(o.material)?.gtin?.replace(/^0(?=.{13}$)/, "") === parsed.gtin,
      );
      if (openLine && mainOrderSelect) {
        mainOrderSelect.value = openLine.id;
        applyDefaultLocation(f);
      } else if (!openLine) {
        f.querySelector(".error").textContent =
          "No outstanding order line matched barcode " + parsed.gtin + ".";
      }
      if (parsed.batch)
        f.querySelector('input[name="batch"]').value = parsed.batch;
      if (parsed.expiry)
        f.querySelector('input[name="expiry"]').value = parsed.expiry;
      if (parsed.serialNumber)
        f.querySelector('input[name="serialNumber"]').value =
          parsed.serialNumber;
    };
    f.elements.receiveBarcode.onchange = () =>
      applyReceiveBarcode(f.elements.receiveBarcode.value);
    f.elements.receiveBarcode.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applyReceiveBarcode(f.elements.receiveBarcode.value);
      }
    };
    f.querySelector("#scan-receive").onclick = () =>
      openCamera(f.querySelector("#receive-camera-view"), d, (code) => {
        f.elements.receiveBarcode.value = code;
        applyReceiveBarcode(code);
      });
    const linesBox = document.createElement("div");
    linesBox.className = "fields";
    const more = document.createElement("button");
    more.type = "button";
    more.textContent = "Add delivery line";
    f.querySelector(".fields").append(linesBox, more);
    more.onclick = () => {
      const line = document.createElement("fieldset");
      line.className = "fields receipt-line";
      line.innerHTML =
        "<legend>Delivery line</legend>" +
        fields.Receive +
        '<button type="button" class="remove-line">Remove line</button>';
      line.querySelector(".remove-line").onclick = () => line.remove();
      line.querySelector('select[name="order"]').onchange = () =>
        applyDefaultLocation(line);
      applyDefaultLocation(line);
      linesBox.append(line);
    };
  }
  if (type === "Count sheet") {
    const refresh = () => {
      const lots = state.lots.filter(
        (l) =>
          (!f.elements.countLocation.value ||
            l.location === f.elements.countLocation.value) &&
          (!f.elements.countCategory.value ||
            m(l.material)?.category === f.elements.countCategory.value),
      );
      f.querySelector("#count-lines").innerHTML = table(
        ["Material / batch", "Location", "Expected", "Counted"],
        lots.map((l) => [
          esc(m(l.material)?.name) + " · " + esc(l.batch),
          esc(l.location),
          l.qty,
          '<input type="number" min="0" step=".001" data-count-lot="' +
            esc(l.id) +
            '" data-expected="' +
            l.qty +
            '" data-revision="' +
            esc(l.stockRevision || "") +
            '" aria-label="' +
            esc(
              "Count " +
                m(l.material)?.name +
                " batch " +
                l.batch +
                " in " +
                l.location,
            ) +
            '">',
        ]),
      );
    };
    f.elements.countLocation.onchange = refresh;
    f.elements.countCategory.onchange = refresh;
    refresh();
  }
  if (
    type === "Transfer" &&
    suggestion.destination &&
    f.elements.lot.value === record
  ) {
    f.elements.destination.value = suggestion.destination;
    f.elements.qty.value = suggestion.qty;
  }
  if (type === "Buying decision") {
    const refresh = () => {
      const defer = f.elements.action.value === "Defer";
      f.querySelector("#review-date").hidden = !defer;
      f.elements.reviewOn.disabled = !defer;
      f.elements.reviewOn.required = defer;
      const buying = f.elements.action.value === "Draft order";
      for (const input of [f.elements.offer, f.elements.overridePacks]) {
        input.closest("label").hidden = !buying;
        input.disabled = !buying;
      }
    };
    f.elements.action.onchange = refresh;
    refresh();
  }
  const operationId = crypto.randomUUID();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const a = Object.fromEntries(new FormData(f));
    const witness = {
      email: a.witnessEmail,
      password: a.witnessPassword,
      code: a.witnessCode,
    };
    delete a.witnessEmail;
    delete a.witnessPassword;
    delete a.witnessCode;
    if (type === "Count sheet")
      a.lines = [...f.querySelectorAll("[data-count-lot]")]
        .filter((input) => input.value !== "")
        .map((input) => ({
          lot: input.dataset.countLot,
          qty: input.value,
          expected: input.dataset.expected,
          stockRevision: input.dataset.revision,
          reason: a.reason,
        }));
    if (type === "Stock count") {
      const countedLot = state.lots.find((l) => l.id === a.lot);
      a.expected = countedLot?.qty;
      a.stockRevision = countedLot?.stockRevision || "";
    }
    if (type === "Receive") {
      const keys = [
        "order",
        "qty",
        "batch",
        "expiry",
        "serialNumber",
        "location",
        "condition",
        "holdReason",
        "invoice",
        "invoiceNet",
        "deliveryNote",
        "manufacturer",
      ];
      const line = (block) =>
        Object.fromEntries(
          keys.map((k) => [
            k,
            block.querySelector('[name="' + k + '"]')?.value || "",
          ]),
        );
      a.lines = [
        line(f),
        ...[...f.querySelectorAll(".receipt-line")].map(line),
      ];
    }
    if (type === "Order") {
      const line = (el) =>
        Object.fromEntries(
          ["material", "qty", "price", "discount", "vat"].map((k) => [
            k,
            el.querySelector('[name="' + k + '"]').value,
          ]),
        );
      a.lines = [line(f), ...[...f.querySelectorAll(".extra-line")].map(line)];
    }
    f.querySelector("footer .primary").disabled = true;
    try {
      if (type === "invite") {
        const r = await api({ op: "invite", ...a });
        state = r.state;
        notice = "Invitation sent.";
        d.close();
        render();
        return;
      }
      if (type === "Catalogue import") {
        if (!importRows.length) throw Error("Preview a valid catalogue first.");
        await move({ type, id: operationId, rows: importRows });
        d.close();
        render();
        return;
      }
      if (type === "Procedure") {
        const lines = [...f.querySelectorAll(".procedure-line")].map((b) => ({
          lot: b.querySelector("select").value,
          qty: b.querySelector("input").value,
        }));
        await move(
          {
            type,
            id: operationId,
            lines,
            source: a.source,
            reason: a.reason,
          },
          witness,
        );
        localStorage.setItem("dentax-room-" + actor.id, a.source);
        if (a.favourite)
          localStorage.setItem(
            "dentax-list-" + actor.id,
            JSON.stringify({
              name: a.reason,
              lines: lines.map((l) => ({
                material: state.lots.find((x) => x.id === l.lot).material,
                qty: l.qty,
              })),
            }),
          );
        d.close();
        render();
        return;
      }
      if (type === "locations") {
        state = (
          await api({
            op: "locations",
            staff: a.staff,
            locations: new FormData(f).getAll("rooms"),
          })
        ).state;
        notice = "Location access saved.";
      } else if (type === "delegation") {
        const r = await api({
          op: "delegation",
          staff: a.staff,
          receive: !!a.receive,
          transfer: !!a.transfer,
        });
        state = r.state;
        notice = "Nurse permissions updated.";
      } else if (type === "preferences") {
        const r = await api({
          op: "preferences",
          staff: a.staff,
          kinds: new FormData(f).getAll("kinds"),
        });
        state = r.state;
        notice = "Alert preferences saved.";
      } else if (type === "resolveOffline") {
        await serial(
          actor.id,
          async () =>
            await persistQueue(
              actor.id,
              (await queued(actor.id)).filter((x) => x.id !== conflict.id),
            ),
        );
        const discarded = conflict;
        conflict = null;
        notice = "Queued entry removed. Record the corrected usage.";
        d.close();
        render();
        form(
          discarded.type === "Procedure" ? "Procedure" : "Usage",
          discarded.lot,
        );
        return;
      } else if (type === "document") {
        const file = a.file;
        if (file.size > 512000) throw Error("Choose a PDF of up to 500 KB.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const data = btoa(
          Array.from(bytes, (b) => String.fromCharCode(b)).join(""),
        );
        const r = await api({
          op: "document",
          invoiceReference: a.invoiceReference,
          order: a.order,
          name: file.name,
          data,
        });
        state = r.state;
        notice = "Document attached.";
      } else if (
        [
          "login",
          "register",
          "staff",
          "logout",
          "recover",
          "suspend",
          "unsuspend",
        ].includes(type)
      ) {
        const r = await api({
          op: type,
          ...a,
          ...(type === "register" && invitation ? { invitation } : {}),
        });
        if (r.enrol) {
          f.querySelector(".error").textContent =
            "Set up this time-based key in your authenticator, then enter its code: " +
            r.enrol;
          f.querySelector("footer .primary").disabled = false;
          return;
        }
        if (r.recovery)
          notice =
            "Save this account recovery code in a password manager: " +
            r.recovery;
        if (type === "recover") {
          d?.close();
          render();
          return;
        }
        if (type === "logout") {
          conflict = null;
          pendingCount = 0;
          notice = "";
          localStorage.removeItem("dentax-session");
          demo = true;
          actor = demoActor;
          state =
            JSON.parse(localStorage.getItem(demoKey) || "null") ||
            sampleWorkspace();
        } else {
          demo = false;
          actor = r.actor;
          state = r.state;
          localStorage.removeItem("dentax-device");
          localStorage.setItem("dentax-session", actor.id);
        }
        page = ["staff", "suspend", "unsuspend"].includes(type)
          ? "Settings"
          : "Overview";
      } else {
        let extra = {};
        if (type === "Usage") {
          if (Number(a.waste) > 0) {
            const cat = String(a.wasteCategory || "").trim();
            const note = String(a.wasteReason || "").trim();
            if (cat === "Other" && !note)
              throw Error("Enter a reason for waste.");
            extra.wasteReason =
              cat === "Other" ? note : cat + (note ? ": " + note : "");
          }
          delete a.wasteCategory;
        }
        if (type === "Wastage") {
          const kind = String(a.reasonKind || "").trim();
          const note = String(a.reason || "").trim();
          if (kind === "Other" && !note)
            throw Error("Enter the reason for wastage.");
          extra.reason =
            kind === "Other" ? note : kind + (note ? ": " + note : "");
          delete a.reasonKind;
        }
        if (type === "Recall") {
          const l = state.lots.find((l) => l.id === record);
          extra = { material: l.material, batch: l.batch };
        }
        if (type === "Close recall") extra = { recall: record };
        if (type === "Undo") extra = { event: record };
        await move(
          {
            ...a,
            ...extra,
            ...(type === "Buying decision" ? { material: record } : {}),
            type:
              type === "Usage"
                ? "Chairside entry"
                : type === "Receive"
                  ? "Receive delivery"
                  : type,
            record,
            id: operationId,
            active: a.active !== "false",
          },
          witness,
        );
      }
      if (type === "Usage")
        localStorage.setItem("dentax-room-" + actor.id, a.source);
      d?.close();
      if (type === "logout") {
        location.assign("/");
        return;
      }
      if (type === "register" || type === "login") {
        const target = sessionStorage.getItem("dentax-return");
        sessionStorage.removeItem("dentax-return");
        history.replaceState(
          null,
          "",
          target && /^\/app(?:\/|\?|$)/.test(target) ? target : "/app",
        );
        page = requestedPage();
        restoreReport();
      }
      render();
      if (type === "login") openFocusedRecord();
    } catch (err) {
      f.querySelector(".error").textContent = err.message;
      f.querySelector("footer .primary").disabled = false;
    }
  };
  if (d && !d.open) d.showModal();
}
async function api(payload) {
  const r = await fetch("/api/practice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      demo ? payload : { expectedActor: actor.id, ...payload },
    ),
  });
  let data = await r
    .json()
    .catch(() => ({ error: "Practice service is unavailable." }));
  if (r.status === 401 && !demo && payload.op !== "login") {
    if (/^\/app(?:\/|$)/.test(location.pathname))
      sessionStorage.setItem(
        "dentax-return",
        location.pathname + location.search,
      );
    localStorage.removeItem("dentax-session");
    location.replace("/login");
    throw Error("Session expired.");
  }
  if (!r.ok) {
    const error = Error(data.error || "Request failed.");
    error.status = r.status;
    throw error;
  }
  return data;
}

async function move(action, witness) {
  const needsWitness =
    ["Chairside entry", "Usage", "Procedure"].includes(action.type) &&
    (action.lines || [action]).some(
      (line) =>
        m(state.lots.find((l) => l.id === line.lot)?.material)?.highRisk,
    );
  if (needsWitness && (demo || !navigator.onLine))
    throw Error(
      demo
        ? "Witnessed usage requires two signed-in practice staff."
        : "Reconnect to verify the second staff member.",
    );
  if (demo) {
    state = apply(state, action, actor);
    localStorage.setItem(demoKey, JSON.stringify(state));
  } else if (
    state.offlineDevice &&
    !needsWitness &&
    ["Usage", "Procedure", "Chairside entry"].includes(action.type)
  ) {
    await serial(actor.id, async () => {
      const q = await queued(actor.id);
      if (!q.some((entry) => entry.id === action.id)) {
        let estimate = state;
        for (const item of q) estimate = apply(estimate, item, actor);
        apply(estimate, action, actor);
        q.push(action);
        await persistQueue(actor.id, q);
      }
    });
    if (navigator.onLine) {
      try {
        const response = await api({
          op: "move",
          action,
          expectedActor: actor.id,
          ...(needsWitness ? { witness } : {}),
        });
        if (response.actor.id !== actor.id)
          throw Error("Sign in again to confirm this entry.");
        state = response.state;
        await serial(actor.id, async () =>
          persistQueue(
            actor.id,
            (await queued(actor.id)).filter((entry) => entry.id !== action.id),
          ),
        );
      } catch (error) {
        if (error.status >= 400 && error.status < 500 && error.status !== 429) {
          await serial(actor.id, async () =>
            persistQueue(
              actor.id,
              (await queued(actor.id)).filter(
                (entry) => entry.id !== action.id,
              ),
            ),
          );
          throw error;
        }
        notice =
          "Entry saved on this device, pending confirmation. Reconnect to synchronise.";
        return;
      }
    } else {
      notice =
        "Entry saved on this device, pending confirmation. Reconnect to synchronise.";
      return;
    }
  } else {
    if (!navigator.onLine)
      throw Error(
        "Reconnect to record stock. A manager can authorise offline usage on this device in Settings.",
      );
    state = (
      await api({
        op: "move",
        action,
        expectedActor: actor.id,
        ...(needsWitness ? { witness } : {}),
      })
    ).state;
  }
  notice = action.type + " saved.";
}
async function sync() {
  if (demo) return;
  const user = actor.id;
  const beforeCount = pendingCount,
    beforeNotice = notice,
    beforeConflict = conflict;
  await serial(user, async () => {
    if (demo || actor.id !== user) return;
    const q = await queued(user);
    if (user === actor.id) pendingCount = q.length;
    while (q.length && navigator.onLine) {
      try {
        const response = await api({
          op: "move",
          action: q[0],
          offlineReplay: true,
          expectedActor: user,
        });
        if (demo || actor.id !== user || response.actor.id !== user) return;
        state = response.state;
        q.shift();
        await persistQueue(user, q);
        notice = "Offline usage synchronised.";
        conflict = null;
      } catch (e) {
        if (!e.status || e.status >= 500 || e.status === 429) {
          notice =
            "Stock entry pending. Dentax will retry when the practice service is available.";
        } else {
          notice = "A pending stock entry needs review.";
          conflict = { ...q[0], error: e.message };
          try {
            const refreshed = await api({ op: "state" });
            if (!demo && actor.id === user && refreshed.actor.id === user)
              state = refreshed.state;
          } catch {}
        }
        break;
      }
    }
  });
  if (
    demo ||
    actor.id !== user ||
    (beforeCount === pendingCount &&
      beforeNotice === notice &&
      beforeConflict === conflict)
  )
    return;
  const dialog = root.querySelector("dialog[open]");
  if (!dialog) {
    render();
  } else if (!dialog.dataset.syncRefresh) {
    dialog.dataset.syncRefresh = "pending";
    dialog.addEventListener(
      "close",
      () => {
        delete dialog.dataset.syncRefresh;
        if (dialog.isConnected && !dialog.open) render();
      },
      { once: true },
    );
  }
}
window.addEventListener("online", () => {
  void sync().catch(() => {});
});
root.onclick = async (e) => {
  const el = e.target.closest("button");
  if (!el) return;
  if (el.id === "workspace-menu-button") {
    const open = el.getAttribute("aria-expanded") === "true";
    el.setAttribute("aria-expanded", String(!open));
    root.querySelector(".layout").classList.toggle("menu-open", !open);
    return;
  }
  if (demoPath && el.dataset.form === "login") {
    location.assign(ksdPreview ? "/login?practice=ksd" : "/login");
    return;
  }
  if (el.id === "verifyEmail") {
    const f = el.closest("form");
    el.disabled = true;
    try {
      await api({ op: "send-code", email: f.elements.email.value });
      f.querySelector(".error").textContent =
        "Check your inbox for the verification code.";
    } catch (e) {
      f.querySelector(".error").textContent = e.message;
    } finally {
      el.disabled = false;
    }
    return;
  }
  if (el.dataset.billing) {
    try {
      const r = await api({ op: el.dataset.billing });
      location.assign(r.url);
    } catch (e) {
      notice = e.message;
      render();
    }
    return;
  }
  if (el.hasAttribute("data-offline-device")) {
    el.disabled = true;
    try {
      const response = await api({
        op: "offline-device",
        enabled: !state.offlineDevice,
      });
      state = response.state;
      notice = state.offlineDevice
        ? "Offline entry authorised for 90 days."
        : "Device authorisation removed.";
    } catch (error) {
      notice = error.message;
    }
    render();
    return;
  }
  if (el.dataset.po && manager()) {
    const lines = state.orders.filter((o) => o.number === el.dataset.po);
    if (
      !lines.every((o) =>
        ["Approved", "Sent", "Part received", "Received"].includes(o.status),
      )
    ) {
      notice = "Approve all lines before exporting this order.";
      render();
      return;
    }
    download(
      "xlsx",
      el.dataset.po,
      [
        "Order",
        "Supplier",
        "Supplier code",
        "Material",
        "Packs",
        "Units per pack",
        "Pack price GBP",
        "Discount %",
        "VAT %",
        "Delivery GBP",
        "Line total incl. VAT and delivery GBP",
        "Expected",
      ],
      lines.map((o) => [
        o.number,
        supplier(o.supplier),
        m(o.material)?.supplierCode || "",
        m(o.material)?.name,
        o.qty,
        o.packSize,
        o.price,
        o.discount,
        o.vat,
        o.shipping,
        orderLinePence(o) / 100,
        o.expected,
      ]),
    );
    return;
  }
  if (el.dataset.page) {
    if (el.dataset.report && reportTypes.includes(el.dataset.report)) {
      reportType = el.dataset.report;
      const today = dateAfter(0);
      from =
        reportType === "Materials baseline"
          ? baselineStart
          : ["Stock valuation", "Low stock", "Expiry"].includes(reportType)
            ? ""
            : today.slice(0, 7) + "-01";
      to =
        reportType === "Materials baseline" ? baselineEnd : from ? today : "";
      reportSearch = "";
    }
    page = el.dataset.page;
    history.pushState(
      null,
      "",
      currentRoot() +
        (paths[page] ? "/" + paths[page] : "") +
        (el.dataset.report === "Materials baseline"
          ? "?report=materials-baseline"
          : ""),
    );
    notice = "";
    query = "";
    filter = "";
    const navigating = el.closest("nav");
    render();
    if (navigating) root.querySelector("#workspace")?.focus();
  } else if (el.dataset.form)
    form(el.dataset.form, el.dataset.record, {
      destination: el.dataset.destination,
      qty: el.dataset.qty,
    });
  else if (el.hasAttribute("data-close")) root.querySelector("dialog").close();
  else if (el.dataset.approve) {
    try {
      await move({
        id: crypto.randomUUID(),
        type: "Approve count",
        count: el.dataset.approve,
      });
    } catch (e) {
      notice = e.message;
    }
    render();
  } else if (el.dataset.doc) {
    try {
      const file = await api({ op: "download", id: el.dataset.doc }),
        a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))], {
          type: "application/pdf",
        }),
      );
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      notice = e.message;
      render();
    }
  } else if (el.dataset.export) {
    const { heads, rows } = report(
      state,
      reportType,
      from,
      to,
      reportSearch,
      reportPeriod,
    );
    try {
      await download(el.dataset.export, reportType, heads, rows);
    } catch {
      notice = "The report could not be exported. Try again.";
      render();
    }
  } else if (el.id === "print") window.print();
};
root.onchange = (e) => {
  if (e.target.id === "chair-room") {
    localStorage.setItem("dentax-room-" + actor.id, e.target.value);
    render();
    return;
  }
  if (e.target.id === "showEmptyLots") {
    showEmptyLots = e.target.checked;
    render();
    return;
  }
  if (
    e.target.id === "demo-role" &&
    demoPath &&
    roles.includes(e.target.value)
  ) {
    actor = {
      ...demoActor,
      id: "demo-" + e.target.value,
      role: e.target.value,
      receive: e.target.value === "Dental nurse",
      transfer: e.target.value === "Dental nurse",
    };
    page = manager() ? "Overview" : "Chairside";
    history.replaceState(
      null,
      "",
      currentRoot() + (paths[page] ? "/" + paths[page] : ""),
    );
    render();
    return;
  }
  if (e.target.id === "reportType") {
    reportType = e.target.value;
    if (reportType === "Materials baseline") {
      from = baselineStart;
      to = baselineEnd;
    }
    render();
  } else if (e.target.id === "reportPeriod") {
    reportPeriod = e.target.value;
    render();
  } else if (e.target.id === "from") {
    from = e.target.value;
    render();
  } else if (e.target.id === "to") {
    to = e.target.value;
    render();
  } else if (e.target.id === "location") {
    filter = e.target.value;
    render();
  } else if (e.target.id === "activityType") {
    activityType = e.target.value;
    render();
  } else if (e.target.id === "activityLocation") {
    activityLocation = e.target.value;
    render();
  } else if (e.target.id === "activityStaff") {
    activityStaff = e.target.value;
    render();
  } else if (e.target.id === "activityFrom") {
    activityFrom = e.target.value;
    render();
  } else if (e.target.id === "activityTo") {
    activityTo = e.target.value;
    render();
  }
};
root.oninput = (e) => {
  if (
    ["search", "reportSearch", "activityQuery", "chairSearch"].includes(
      e.target.id,
    )
  ) {
    let id = e.target.id,
      value = e.target.value;
    if (id === "search") query = value;
    else if (id === "reportSearch") reportSearch = value;
    else if (id === "chairSearch") chairQuery = value;
    else activityQuery = value;
    render();
    const input = document.getElementById(id);
    input.focus();
    input.setSelectionRange(value.length, value.length);
  }
};
render();
if (
  !demoPath &&
  (location.pathname.startsWith("/app") ||
    (authRoute() === "login" &&
      !ksdSignIn &&
      localStorage.getItem("dentax-session")))
)
  api({ op: "state" })
    .then((r) => {
      if (!location.pathname.startsWith("/app"))
        history.replaceState(null, "", "/app");
      demo = false;
      actor = r.actor;
      state = r.state;
      page = requestedPage();
      render();
      openFocusedRecord();
      void sync().catch(() => {});
    })
    .catch((e) => {
      if (e.status === 401 && /^\/app(?:\/|$)/.test(location.pathname)) {
        sessionStorage.setItem(
          "dentax-return",
          location.pathname + location.search,
        );
        localStorage.removeItem("dentax-session");
        location.replace("/login");
        return;
      }
      notice = e.message;
      render();
    });

root.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const toggle = root.querySelector(".menu-open #workspace-menu-button");
  if (!toggle || !toggle.getClientRects().length) return;
  toggle.click();
  toggle.focus();
});
window.addEventListener("storage", (event) => {
  if (
    !demoPath &&
    event.key === "dentax-session" &&
    (!event.newValue || event.newValue !== actor.id)
  )
    location.replace(event.newValue ? "/app" : "/login");
});
window.addEventListener("popstate", () => {
  page = requestedPage();
  restoreReport();
  notice = "";
  render();
});
function openFocusedRecord() {
  const focus = new URLSearchParams(location.search).get("focus");
  if (!focus) return;
  const details = {
    Materials: "Material detail",
    Batches: "Batch detail",
    Orders: "Order detail",
    "Stock counts": "Count detail",
  };
  if (details[page]) return detail(details[page], focus);
  if (page === "Overview") {
    const target = decisions(state).find((r) => r.record === focus);
    if (target) form(target.form, focus, target);
  }
}
if (demoPath) openFocusedRecord();
setInterval(async () => {
  if (
    demo ||
    document.hidden ||
    !navigator.onLine ||
    document.querySelector("dialog[open]") ||
    document.activeElement?.matches("input,select") ||
    conflict
  )
    return;
  try {
    const current = await api({ op: "state" });
    if (
      !demo &&
      current.actor.id === actor.id &&
      JSON.stringify(current.state) !== JSON.stringify(state)
    ) {
      state = current.state;
      render();
    }
  } catch {}
}, 15000);
