import { zipSync, strToU8 } from "fflate";
import { balance, dateAfter, unitValue, orderLinePence } from "./model.js";
import { materialsBaseline } from "./operations.js";
export const reportTypes = [
  "Materials baseline",
  "Stock valuation",
  "Stock by batch",
  "Low stock",
  "Expiry",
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
  "Count discrepancies",
  "Supplier comparisons",
  "Supplier credits",
  "Cost per treatment category",
];
const penceRound = (n) => Math.round(n * 100) / 100;
const qtyRound = (n) => Math.round(n * 1000) / 1000;
export function report(state, type, from, to, search, groupBy = "Monthly") {
  const mat = (id) => state.materials.find((x) => x.id === id),
    between = (d) => (!from || d >= from) && (!to || d <= to);
  const reversed = new Set(
    state.events.filter((e) => e.reverses).map((e) => e.reverses),
  );
  let heads, rows;
  if (type === "Materials baseline") {
    heads = [
      "Material",
      "Stock unit",
      "Used",
      "Wasted",
      "Waste share %",
      "Usage cost GBP",
      "Recorded waste cost GBP",
      "Largest waste reason by quantity",
      "Entries without a usable cost",
      "Review action",
    ];
    rows = materialsBaseline(state, from, to).rows.map((row) => [
      row.item.name,
      row.item.unit,
      qtyRound(row.used),
      qtyRound(row.wasted),
      penceRound((100 * row.wasted) / (row.used + row.wasted)),
      penceRound(row.usedCost),
      penceRound(row.wasteCost),
      [...row.reasons].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
      row.uncosted,
      row.uncosted
        ? "Check receipt costs before judging spend"
        : row.wasted
          ? "Review the waste reason before reordering"
          : "Check usable stock and deliveries before buying",
    ]);
  } else if (type === "Purchases") {
    heads = [
      "Order date",
      "Order",
      "Supplier",
      "Material",
      "Ordered packs",
      "Received packs",
      "Pack price GBP",
      "Discount %",
      "VAT %",
      "Order total incl. VAT and delivery GBP",
    ];
    rows = state.orders
      .filter((o) => between(o.date))
      .map((o) => [
        o.date,
        o.number,
        state.suppliers.find((s) => s.id === o.supplier)?.name,
        mat(o.material)?.name,
        o.qty,
        o.received,
        o.price,
        o.discount || 0,
        o.vat,
        orderLinePence(o) / 100,
      ]);
  } else if (type === "Purchase expenditure") {
    heads = [
      "Date",
      "Supplier",
      "Order",
      "Material",
      "Batch",
      "Invoice or credit note",
      "Invoiced, ex VAT GBP",
      "Awaiting invoice, estimated GBP",
      "Credit GBP",
    ];
    const orders = new Map(state.orders.map((o) => [o.id, o]));
    const receipts = new Map(
      state.events.filter((e) => e.type === "Receive").map((e) => [e.id, e]),
    );
    rows = state.events
      .filter(
        (e) =>
          ["Receive", "Supplier credit"].includes(e.type) &&
          between(e.time.slice(0, 10)),
      )
      .map((e) => {
        const credit = e.type === "Supplier credit";
        const order = orders.get(
          credit ? receipts.get(e.receipt)?.order : e.order,
        );
        const invoiced = Number.isFinite(e.invoiceNet);
        return [
          e.time.slice(0, 10),
          state.suppliers.find((v) => v.id === order?.supplier)?.name,
          order?.number,
          mat(e.material)?.name,
          e.batch,
          credit ? e.detail : e.invoice,
          !credit && invoiced ? e.invoiceNet : "",
          !credit && !invoiced ? penceRound(e.qty * e.cost) : "",
          credit ? e.credit : "",
        ];
      });
  } else if (type === "Spending by supplier") {
    heads = [
      "Supplier",
      "Orders placed",
      "Invoiced, ex VAT GBP",
      "Awaiting invoice, est. GBP",
      "Credits GBP",
      "Net expenditure GBP",
    ];
    const orders = new Map(state.orders.map((o) => [o.id, o]));
    const receipts = new Map(
      state.events.filter((e) => e.type === "Receive").map((e) => [e.id, e]),
    );
    const bySupplier = new Map(
      state.suppliers.map((s) => [
        s.id,
        {
          name: s.name,
          orderNumbers: new Set(),
          invoiced: 0,
          awaiting: 0,
          credits: 0,
        },
      ]),
    );
    for (const o of state.orders) {
      if (o.status !== "Cancelled" && between(o.date)) {
        const bucket = bySupplier.get(o.supplier);
        if (bucket) bucket.orderNumbers.add(o.number);
      }
    }
    for (const e of state.events) {
      if (!between(e.time.slice(0, 10))) continue;
      if (e.type === "Receive") {
        const order = orders.get(e.order);
        const bucket = bySupplier.get(order?.supplier);
        if (!bucket) continue;
        if (Number.isFinite(e.invoiceNet)) bucket.invoiced += e.invoiceNet;
        else bucket.awaiting += e.qty * e.cost;
      } else if (e.type === "Supplier credit") {
        const order = orders.get(receipts.get(e.receipt)?.order);
        const bucket = bySupplier.get(order?.supplier);
        if (bucket) bucket.credits += e.credit;
      }
    }
    rows = [...bySupplier.values()]
      .map((b) => {
        const net = penceRound(b.invoiced + b.awaiting - b.credits);
        return [
          b.name,
          b.orderNumbers.size,
          penceRound(b.invoiced),
          penceRound(b.awaiting),
          penceRound(b.credits),
          net,
        ];
      })
      .sort((a, b) => b[5] - a[5] || String(a[0]).localeCompare(String(b[0])));
  } else if (type === "Product usage") {
    heads = [
      "Material ID",
      "Material",
      "Category",
      "Unit",
      "Quantity used",
      "Usage cost GBP",
      "Quantity wasted",
      "Wastage cost GBP",
      "Total consumed GBP",
    ];
    const totals = new Map(
      state.materials
        .filter((m) => m.active)
        .map((m) => [
          m.id,
          {
            code: m.code || m.id,
            name: m.name,
            category: m.category,
            unit: m.unit,
            usedQty: 0,
            usedCost: 0,
            wasteQty: 0,
            wasteCost: 0,
          },
        ]),
    );
    for (const e of state.events) {
      if (
        !["Usage", "Wastage"].includes(e.type) ||
        reversed.has(e.id) ||
        !between(e.time.slice(0, 10))
      )
        continue;
      let bucket = totals.get(e.material);
      if (!bucket) {
        const item = mat(e.material);
        if (!item) continue;
        bucket = {
          code: item.code || item.id,
          name: item.name,
          category: item.category,
          unit: item.unit,
          usedQty: 0,
          usedCost: 0,
          wasteQty: 0,
          wasteCost: 0,
        };
        totals.set(e.material, bucket);
      }
      if (e.type === "Usage") {
        bucket.usedQty += e.qty;
        bucket.usedCost += e.qty * (e.cost || 0);
      } else {
        bucket.wasteQty += e.qty;
        bucket.wasteCost += e.qty * (e.cost || 0);
      }
    }
    rows = [...totals.values()]
      .map((b) => [
        b.code,
        b.name,
        b.category,
        b.unit,
        qtyRound(b.usedQty),
        penceRound(b.usedCost),
        qtyRound(b.wasteQty),
        penceRound(b.wasteCost),
        penceRound(b.usedCost + b.wasteCost),
      ])
      .sort(
        (a, b) =>
          b[8] - a[8] ||
          b[4] - a[4] ||
          String(a[1]).localeCompare(String(b[1])),
      );
  } else if (type === "Surgery usage") {
    heads = [
      "Location",
      "Usage entries",
      "Usage cost GBP",
      "Wastage entries",
      "Wastage cost GBP",
      "Total consumed GBP",
    ];
    const buckets = new Map(
      state.locations.map((loc) => [
        loc,
        { uses: 0, usedCost: 0, wastes: 0, wasteCost: 0 },
      ]),
    );
    for (const e of state.events) {
      if (
        !["Usage", "Wastage"].includes(e.type) ||
        reversed.has(e.id) ||
        !e.location ||
        !between(e.time.slice(0, 10))
      )
        continue;
      if (!buckets.has(e.location))
        buckets.set(e.location, {
          uses: 0,
          usedCost: 0,
          wastes: 0,
          wasteCost: 0,
        });
      const b = buckets.get(e.location);
      if (e.type === "Usage") {
        b.uses += 1;
        b.usedCost += e.qty * (e.cost || 0);
      } else {
        b.wastes += 1;
        b.wasteCost += e.qty * (e.cost || 0);
      }
    }
    rows = [...buckets.entries()]
      .map(([loc, b]) => [
        loc,
        b.uses,
        penceRound(b.usedCost),
        b.wastes,
        penceRound(b.wasteCost),
        penceRound(b.usedCost + b.wasteCost),
      ])
      .sort((a, b) => b[5] - a[5] || String(a[0]).localeCompare(String(b[0])));
  } else if (type === "Wastage summary") {
    heads = ["Reason", "Entries", "Quantity wasted", "Wastage cost GBP"];
    const byReason = new Map();
    for (const e of state.events) {
      if (
        e.type !== "Wastage" ||
        reversed.has(e.id) ||
        !between(e.time.slice(0, 10))
      )
        continue;
      const reason = String(e.detail || "Unspecified").trim() || "Unspecified";
      const bucket = byReason.get(reason) || { count: 0, qty: 0, cost: 0 };
      bucket.count += 1;
      bucket.qty += e.qty;
      bucket.cost += e.qty * (e.cost || 0);
      byReason.set(reason, bucket);
    }
    rows = [...byReason.entries()]
      .map(([reason, b]) => [
        reason,
        b.count,
        qtyRound(b.qty),
        penceRound(b.cost),
      ])
      .sort((a, b) => b[3] - a[3] || b[1] - a[1]);
  } else if (type === "Usage summary") {
    heads = [
      "Period",
      "Usage entries",
      "Units used",
      "Usage cost GBP",
      "Wastage entries",
      "Units wasted",
      "Wastage cost GBP",
      "Total consumed GBP",
    ];
    const bucketKey = (day) => {
      if (groupBy === "Daily") return day;
      if (groupBy === "Weekly") {
        const dt = new Date(day + "T12:00:00Z");
        const offset = (dt.getUTCDay() + 6) % 7;
        dt.setUTCDate(dt.getUTCDate() - offset);
        return dt.toISOString().slice(0, 10) + " (wk)";
      }
      return day.slice(0, 7);
    };
    const buckets = new Map();
    for (const e of state.events) {
      if (
        !["Usage", "Wastage"].includes(e.type) ||
        reversed.has(e.id) ||
        !between(e.time.slice(0, 10))
      )
        continue;
      const key = bucketKey(e.time.slice(0, 10));
      const b = buckets.get(key) || {
        uses: 0,
        usedQty: 0,
        usedCost: 0,
        wastes: 0,
        wasteQty: 0,
        wasteCost: 0,
      };
      if (e.type === "Usage") {
        b.uses += 1;
        b.usedQty += e.qty;
        b.usedCost += e.qty * (e.cost || 0);
      } else {
        b.wastes += 1;
        b.wasteQty += e.qty;
        b.wasteCost += e.qty * (e.cost || 0);
      }
      buckets.set(key, b);
    }
    rows = [...buckets.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([period, b]) => [
        period,
        b.uses,
        qtyRound(b.usedQty),
        penceRound(b.usedCost),
        b.wastes,
        qtyRound(b.wasteQty),
        penceRound(b.wasteCost),
        penceRound(b.usedCost + b.wasteCost),
      ]);
  } else if (type === "Count discrepancies") {
    heads = [
      "Date",
      "Location",
      "Material",
      "Batch",
      "Expected",
      "Counted",
      "Difference",
      "Reason",
      "Status",
    ];
    rows = state.counts.flatMap((c) => {
      const event = state.events.find((e) => e.id === c.id),
        day = event?.time.slice(0, 10),
        lot = state.lots.find((l) => l.id === c.lot);
      return day && between(day) && c.difference
        ? [
            [
              day,
              lot?.location,
              mat(lot?.material)?.name,
              lot?.batch,
              c.expected,
              c.counted,
              c.difference,
              c.reason,
              c.status,
            ],
          ]
        : [];
    });
  } else if (type === "Supplier credits") {
    heads = [
      "Date",
      "Material",
      "Batch",
      "Location",
      "Returned units",
      "Net credit GBP",
      "Credit note",
    ];
    rows = state.events
      .filter(
        (e) => e.type === "Supplier credit" && between(e.time.slice(0, 10)),
      )
      .map((e) => [
        e.time.slice(0, 10),
        mat(e.material)?.name,
        e.batch,
        e.location,
        e.qty,
        e.credit,
        e.detail,
      ]);
  } else if (type === "Supplier comparisons") {
    heads = [
      "Material",
      "Supplier",
      "Quote reference",
      "Units per pack",
      "Pack price GBP",
      "Discount %",
      "Delivery GBP",
      "VAT %",
      "Valid until",
    ];
    rows = (state.offers || []).map((o) => [
      mat(o.material)?.name,
      state.suppliers.find((s) => s.id === o.supplier)?.name,
      o.reference,
      o.pack,
      o.price,
      o.discount,
      o.shipping,
      o.vat,
      o.validUntil,
    ]);
  } else if (
    type === "Cost per treatment category" ||
    type === "Cost per recorded procedure"
  ) {
    heads = ["Treatment category", "Entries", "Consumption GBP", "Average GBP"];
    const grouped = new Map();
    const procedureChildIds = new Set();
    for (const p of state.events.filter(
      (e) => e.type === "Procedure" && between(e.time.slice(0, 10)),
    )) {
      const lines = state.events.filter(
        (e) =>
          e.type === "Usage" &&
          (e.parent === p.id ||
            (!e.parent &&
              e.id.startsWith(p.id + "-") &&
              /^\d+$/.test(e.id.slice(p.id.length + 1)))),
      );
      for (const l of lines) procedureChildIds.add(l.id);
      const validLines = lines.filter((l) => !reversed.has(l.id));
      if (!validLines.length) continue;
      const category = String(p.detail || "Procedure").trim() || "Procedure";
      const v = grouped.get(category) || { n: 0, total: 0 };
      v.n += 1;
      v.total += validLines.reduce((n, l) => n + l.qty * l.cost, 0);
      grouped.set(category, v);
    }
    const standaloneIds = new Set();
    for (const e of state.events) {
      if (
        e.type !== "Usage" ||
        reversed.has(e.id) ||
        procedureChildIds.has(e.id) ||
        !between(e.time.slice(0, 10))
      )
        continue;
      if (
        e.parent &&
        state.events.some((p) => p.id === e.parent && p.type === "Procedure")
      )
        continue;
      const key = e.parent || e.id;
      const category =
        String(e.detail || "Routine use").trim() || "Routine use";
      const v = grouped.get(category) || { n: 0, total: 0 };
      if (!standaloneIds.has(key)) {
        v.n += 1;
        standaloneIds.add(key);
      }
      v.total += e.qty * (e.cost || 0);
      grouped.set(category, v);
    }
    rows = [...grouped]
      .map(([name, v]) => [
        name,
        v.n,
        penceRound(v.total),
        Math.round((v.total * 100) / v.n) / 100,
      ])
      .sort((a, b) => b[2] - a[2]);
  } else if (["Usage", "Wastage", "Movement history"].includes(type)) {
    heads = [
      "Date",
      "Type",
      "Material",
      "Category",
      "Staff",
      "Location",
      "Batch",
      "Quantity",
      "Value GBP",
      "Reason",
    ];
    rows = state.events
      .filter(
        (e) =>
          between(e.time.slice(0, 10)) &&
          (type === "Movement history" ||
            e.type === type ||
            (e.type === "Correction" &&
              state.events.find((v) => v.id === e.reverses)?.type === type)),
      )
      .map((e) => {
        let q = e.type === "Correction" ? -e.qty : e.qty,
          cost =
            e.type === "Correction"
              ? state.events.find((v) => v.id === e.reverses)?.cost
              : e.cost;
        return [
          e.time.slice(0, 10),
          e.type,
          mat(e.material)?.name,
          mat(e.material)?.category,
          e.staff,
          e.location,
          e.batch,
          q,
          penceRound(q * (cost || 0)),
          e.detail,
        ];
      });
  } else if (type === "Low stock") {
    heads = ["Material", "Available", "Unit", "Minimum", "Suggested reorder"];
    rows = state.materials
      .filter((m) => m.active && balance(state, m.id) < m.minimum)
      .map((m) => [
        m.name,
        balance(state, m.id),
        m.unit,
        m.minimum,
        m.reorder ||
          Math.max(m.target || m.minimum, m.minimum) - balance(state, m.id),
      ]);
  } else {
    const today = dateAfter(0);
    heads = [
      "Material",
      "Unit",
      "Batch",
      "Location",
      "Expiry",
      ...(type === "Expiry" ? ["Days left"] : []),
      "Status",
      "On hand",
      "Available",
      "Unit cost GBP",
      "Available value GBP",
    ];
    rows = state.lots
      .filter(
        (l) => type !== "Expiry" || (l.expiry <= dateAfter(90) && l.qty > 0),
      )
      .sort((a, b) => a.expiry.localeCompare(b.expiry))
      .map((l) => {
        let available = l.expiry >= today && !l.quarantined ? l.qty : 0;
        const daysLeft = Math.ceil(
          (Date.parse(l.expiry + "T12:00:00Z") -
            Date.parse(today + "T12:00:00Z")) /
            86400000,
        );
        return [
          mat(l.material)?.name,
          mat(l.material)?.unit,
          l.batch,
          l.location,
          l.expiry,
          ...(type === "Expiry" ? [daysLeft] : []),
          l.quarantined
            ? "Quarantined"
            : l.expiry < today
              ? "Expired"
              : "In date",
          l.qty,
          available,
          unitValue(state, l),
          penceRound(available * unitValue(state, l)),
        ];
      });
  }
  return {
    heads,
    rows: rows.filter((r) =>
      r.some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    ),
  };
}
const xml = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
export async function download(type, title, heads, data) {
  if (type === "pdf") {
    const { reportPdf } = await import("./pdf.js");
    reportPdf(title, heads, data).save("Dentax " + title + ".pdf");
    return;
  }
  const rows = [heads, ...data];
  let blob;
  if (type === "csv") {
    const csv = rows
      .map((row) =>
        row
          .map((v) => {
            let t = String(v ?? "");
            if (typeof v === "string" && /^[\s]*[=+@-]/.test(t)) t = "'" + t;
            return '"' + t.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n");
    blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  } else {
    const ns = "http://schemas.openxmlformats.org/",
      rel = ns + "package/2006/relationships",
      office = ns + "officeDocument/2006/relationships",
      sheet = ns + "spreadsheetml/2006/main";
    const files = {
      "[Content_Types].xml":
        '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      "_rels/.rels":
        '<Relationships xmlns="' +
        rel +
        '"><Relationship Id="r1" Type="' +
        office +
        '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      "xl/workbook.xml":
        '<workbook xmlns="' +
        sheet +
        '" xmlns:r="' +
        office +
        '"><sheets><sheet name="Inventory" sheetId="1" r:id="r1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships xmlns="' +
        rel +
        '"><Relationship Id="r1" Type="' +
        office +
        '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml":
        '<worksheet xmlns="' +
        sheet +
        '"><sheetData>' +
        rows
          .map(
            (r, i) =>
              '<row r="' +
              (i + 1) +
              '">' +
              r
                .map((v) =>
                  typeof v === "number"
                    ? "<c><v>" + v + "</v></c>"
                    : '<c t="inlineStr"><is><t>' + xml(v) + "</t></is></c>",
                )
                .join("") +
              "</row>",
          )
          .join("") +
        "</sheetData></worksheet>",
    };
    blob = new Blob(
      [
        zipSync(
          Object.fromEntries(
            Object.entries(files).map(([k, v]) => [k, strToU8(v)]),
          ),
        ),
      ],
      {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    );
  }
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "Dentax " + title + "." + type;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
