import {
  localDay,
  shiftDay,
  quantity,
  packUnits,
  purchaseAmounts,
} from "./quantities.js";
import { review, quotes } from "./purchasing.js";
export const roles = ["Owner", "Practice manager", "Dentist", "Dental nurse"];
export const operational = ["Owner", "Practice manager"];
export const defaultCategories = [
  "Restorative materials",
  "Bonding agents and etchants",
  "Impression materials",
  "Endodontic materials",
  "Prosthodontic materials",
  "Surgical materials",
  "Preventive materials",
  "Anaesthetics and medicines",
  "Disposables",
  "Infection control and sterilisation",
  "Laboratory materials",
  "Orthodontic materials",
  "General dental consumables",
];
export const wastageReasons = [
  "Accidental spillage",
  "Material contamination",
  "Expired material",
  "Damaged packaging",
  "Failed material preparation",
  "Incorrect storage",
  "Other",
];
export const discrepancyKinds = [
  "Short delivery",
  "Excess delivery",
  "Incorrect product",
  "Damaged product",
  "Missing batch number",
  "Missing or unreadable expiry",
  "Other",
];
const forbiddenPatientKeys = new Set([
  "patient",
  "patients",
  "patientid",
  "patientname",
  "nhsnumber",
  "nhsno",
  "appointment",
  "appointments",
  "dateofbirth",
  "dob",
  "clinicalchart",
]);
export function rejectPatientData(value, depth = 0) {
  if (depth > 25 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rejectPatientData(item, depth + 1);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (forbiddenPatientKeys.has(key.toLowerCase().replace(/[\s_-]+/g, "")))
      throw Error("Patient details are not accepted in inventory records.");
    rejectPatientData(child, depth + 1);
  }
}
export const round = (n) => Math.round(n * 1000) / 1000;
export const dateAfter = shiftDay;
const requireValue = (condition, message) => {
  if (!condition) throw Error(message);
};
const clean = (s, max = 160) => {
  requireValue(
    typeof s === "string" && s.trim() && s.length <= max,
    "Enter a valid text value.",
  );
  return s.trim();
};
const number = (n, min = 0) => {
  const v = quantity(n);
  requireValue(v >= min, "Quantity is below the permitted minimum.");
  return v;
};
const find = (rows, id) => {
  const row = rows.find((r) => r.id === id);
  requireValue(row, "The selected record is unavailable.");
  return row;
};
const iso = (s) => {
  requireValue(
    /^\d{4}-\d{2}-\d{2}$/.test(s) && dateAfter(0, s) === s,
    "Enter a valid date.",
  );
  return s;
};
export function empty(name) {
  return {
    name,
    country: "GB",
    locale: "en-GB",
    currency: "GBP",
    timeZone: "Europe/London",
    materials: [],
    suppliers: [],
    categories: [],
    locations: ["Main stockroom"],
    orders: [],
    lots: [],
    events: [],
    counts: [],
    discrepancies: [],
  };
}
export function balance(s, id, today = dateAfter(0)) {
  return round(
    s.lots
      .filter((l) => l.material === id && l.expiry >= today && !l.quarantined)
      .reduce((n, l) => n + l.qty, 0),
  );
}
export function orderLinePence(line) {
  return purchaseAmounts(
    line.qty,
    line.price,
    line.discount || 0,
    line.vat || 0,
    line.shipping || 0,
  ).grossPence;
}

export function canApproveOrder(state, actor, order) {
  if (actor.role === "Owner") return true;
  if (
    !order ||
    actor.role !== "Practice manager" ||
    !(state.managerApprovalPence > 0)
  )
    return false;
  const total = state.orders
    .filter((line) => line.number === order.number)
    .reduce((sum, line) => sum + orderLinePence(line), 0);
  return total <= state.managerApprovalPence;
}

function countStillCurrent(state, count, lot) {
  if (lot.qty !== count.expected) return false;
  if (count.stockRevision !== undefined)
    return count.stockRevision === (lot.stockRevision || "");
  const index = state.events.findIndex((event) => event.id === count.id);
  if (index < 0) return false;
  const changes = [
    "Opening balance",
    "Receive",
    "Usage",
    "Wastage",
    "Correction",
    "Supplier credit",
    "Transfer",
    "Approve count",
  ];
  return !state.events
    .slice(0, index)
    .some(
      (event) =>
        changes.includes(event.type) &&
        (event.lot === lot.id ||
          (event.type === "Transfer" && event.after === lot.id) ||
          (event.type === "Approve count" &&
            event.material === lot.material &&
            event.location === lot.location &&
            event.batch === lot.batch)),
    );
}

export function apply(original, a, actor, now = new Date().toISOString()) {
  requireValue(roles.includes(actor?.role), "A valid staff role is required.");
  rejectPatientData(a);
  const s = structuredClone(original),
    today = localDay(now, s.timeZone),
    manager = operational.includes(actor.role);
  requireValue(
    typeof a.id === "string" && a.id.length <= 100 && a.id.length > 0,
    "Missing transaction reference.",
  );
  const replay = s.events.find((e) => e.id === a.id && e.actorId === actor.id);
  if (replay) {
    requireValue(
      replay.type === a.type ||
        (a.type === "Undo" && replay.type === "Correction"),
      "This reference belongs to another transaction.",
    );
    return s;
  }
  requireValue(
    !s.events.some((e) => e.id === a.id),
    "Duplicate transaction reference.",
  );
  const type = a.type;
  const delegated =
    actor.role === "Dental nurse" &&
    ((["Receive", "Receive delivery", "Delivery discrepancy"].includes(type) &&
      actor.receive) ||
      (type === "Transfer" && actor.transfer));
  if (
    ![
      "Stockout",
      "Procedure",
      "Chairside entry",
      "Usage",
      "Wastage",
      "Stock count",
      "Count sheet",
      "Undo",
    ].includes(type)
  )
    requireValue(manager || delegated, "Manager access required.");
  if (["Stock count", "Count sheet"].includes(type))
    requireValue(
      manager || actor.role === "Dental nurse",
      "Count access required.",
    );
  let material = "",
    qty = 0,
    detail = "",
    location = "",
    batch = "",
    lot = "",
    cost = 0,
    before = null,
    after = null;
  function place(v) {
    requireValue(s.locations.includes(v), "Choose an existing location.");
    return v;
  }
  function addLot(m, b, e, p, q, c, serialNumber = "") {
    const item = find(s.materials, m);
    if (serialNumber || item.serialised) {
      requireValue(
        typeof serialNumber === "string" &&
          serialNumber.trim() &&
          serialNumber.length <= 120 &&
          q === 1,
        "Enter one stock unit and its unique serial number per line.",
      );
      serialNumber = serialNumber.trim();
      requireValue(
        !s.lots.some(
          (l) =>
            l.material === m &&
            l.serialNumber === serialNumber &&
            l.qty > 0 &&
            !(type === "Transfer" && l.id === a.lot),
        ),
        "This serial number is already in stock.",
      );
    }
    const recalled = (s.recalls || []).some(
      (r) => r.material === m && r.batch === b && r.active,
    );

    let l = s.lots.find(
      (l) =>
        l.material === m &&
        l.batch === b &&
        l.expiry === e &&
        l.location === p &&
        l.cost === c &&
        (l.serialNumber || "") === serialNumber &&
        !!l.quarantined === (recalled || a.condition === "held"),
    );
    if (l) {
      l.qty = round(l.qty + q);
      l.stockRevision = a.id;
      return l.id;
    } else
      s.lots.push({
        id: a.id + "-lot",
        stockRevision: a.id,
        serialNumber,
        quarantined: recalled || a.condition === "held",
        material: m,
        batch: b,
        expiry: e,
        location: p,
        qty: q,
        cost: c,
      });
    return a.id + "-lot";
  }
  switch (type) {
    case "Chairside entry":
    case "Receive delivery":
    case "Count sheet": {
      let steps;
      if (type === "Chairside entry") {
        const l = find(s.lots, a.lot);
        location = place(a.source);
        requireValue(l.location === location, "Choose stock in this surgery.");
        const used = number(a.qty, 0.001);
        const waste = number(a.waste || 0);
        requireValue(
          round(used + waste) <= l.qty,
          "Use and waste together exceed this batch.",
        );
        steps = [
          {
            type: "Usage",
            lot: a.lot,
            qty: used,
            reason: a.reason || "Routine use",
          },
        ];
        if (waste)
          steps.push({
            type: "Wastage",
            lot: a.lot,
            qty: waste,
            reason: clean(a.wasteReason),
          });
        material = l.material;
        batch = l.batch;
        lot = l.id;
        detail = a.reason || "Routine use";
      } else {
        requireValue(
          Array.isArray(a.lines) && a.lines.length && a.lines.length <= 250,
          "Choose between one and 250 lines.",
        );
        if (type === "Count sheet") {
          requireValue(
            new Set(a.lines.map((line) => line.lot)).size === a.lines.length,
            "Count each batch once.",
          );
          steps = a.lines.map((line) => ({ ...line, type: "Stock count" }));
        } else {
          steps = a.lines.map((line) => ({ ...line, type: "Receive" }));
        }
        detail = steps.length + " lines";
      }
      let working = s;
      for (const [i, step] of steps.entries())
        working = apply(
          working,
          { ...step, parent: a.id, id: a.id + "-" + i },
          actor,
          now,
        );
      Object.assign(s, working);
      break;
    }
    case "Recall": {
      material = find(s.materials, a.material).id;
      batch = clean(a.batch);
      detail = clean(a.reason);
      const lots = s.lots.filter(
        (l) => l.material === material && l.batch === batch,
      );
      requireValue(lots.length > 0, "Choose a recorded batch.");
      s.recalls ??= [];
      requireValue(
        !s.recalls.some(
          (r) => r.material === material && r.batch === batch && r.active,
        ),
        "This batch already has an active recall.",
      );
      s.recalls.push({
        id: a.id,
        material,
        batch,
        reason: detail,
        active: true,
        staff: actor.id,
        time: now,
      });
      for (const l of lots) l.quarantined = true;
      break;
    }
    case "Close recall": {
      const recall = find(s.recalls || [], a.recall);
      requireValue(recall.active, "This recall is already closed.");
      detail = clean(a.reason);
      material = recall.material;
      batch = recall.batch;
      Object.assign(recall, {
        active: false,
        resolution: detail,
        closedBy: actor.id,
        closedAt: now,
      });
      // Staff release individual remaining lots after reviewing their disposition.
      break;
    }
    case "Stockout": {
      material = find(s.materials, a.material).id;
      location = place(a.location);
      qty = number(a.qty, 0.001);
      detail = clean(a.reason);
      break;
    }
    case "Procedure": {
      requireValue(
        Array.isArray(a.lines) && a.lines.length > 0 && a.lines.length <= 40,
        "Choose one to forty entries.",
      );
      const room = place(a.source);
      detail = clean(a.reason);
      let working = s;
      for (const [i, line] of a.lines.entries()) {
        requireValue(
          find(working.lots, line.lot).location === room,
          "All batches must come from the selected surgery.",
        );
        working = apply(
          working,
          {
            id: a.id + "-" + i,
            parent: a.id,
            type: "Usage",
            lot: line.lot,
            qty: line.qty,
            reason: detail,
          },
          actor,
          now,
        );
      }
      s.events = working.events;
      s.lots = working.lots;
      location = room;
      break;
    }
    case "Catalogue import": {
      requireValue(
        Array.isArray(a.rows) && a.rows.length > 0 && a.rows.length <= 500,
        "Import up to 500 materials.",
      );
      let working = s;
      const names = new Set(
        working.materials.map((m) => m.name.toLowerCase().trim()),
      );
      for (const [i, row] of a.rows.entries()) {
        const name = clean(row.name),
          key = name.toLowerCase();
        requireValue(!names.has(key), "Duplicate material: " + name);
        names.add(key);
        const supplierName = clean(row.supplier);
        let sup = working.suppliers.find(
          (s) => s.name.toLowerCase() === supplierName.toLowerCase(),
        );
        if (!sup) {
          working = apply(
            working,
            { type: "Supplier", id: a.id + "-s" + i, name: supplierName },
            actor,
            now,
          );
          sup = working.suppliers.at(-1);
        }
        working = apply(
          working,
          {
            ...row,
            type: "Material",
            id: a.id + "-m" + i,
            name,
            category: row.category,
            unit: row.unit,
            packSize: row.packSize,
            price: row.price,
            minimum: row.minimum,
            supplier: sup.id,
          },
          actor,
          now,
        );
      }
      s.materials = working.materials;
      s.suppliers = working.suppliers;
      s.events = working.events;
      detail = a.rows.length + " catalogue materials";
      break;
    }
    case "Material": {
      const prior = a.record ? find(s.materials, a.record) : null;
      const requestedCode = String(a.code || "")
        .trim()
        .slice(0, 40);
      let code = requestedCode || prior?.code || "";
      if (!code) {
        let max = 0;
        for (const item of s.materials) {
          const match = /^MAT(\d+)$/i.exec(String(item.code || "").trim());
          if (match) max = Math.max(max, Number(match[1]));
        }
        let next = Math.max(max, s.materials.length) + 1;
        while (
          s.materials.some(
            (item) =>
              String(item.code || "").toUpperCase() ===
              "MAT" + String(next).padStart(3, "0"),
          )
        )
          next += 1;
        code = "MAT" + String(next).padStart(3, "0");
      }
      requireValue(
        !s.materials.some(
          (item) =>
            item.id !== (a.record || a.id) &&
            String(item.code || "").toLowerCase() === code.toLowerCase(),
        ),
        "This material ID already identifies another material.",
      );
      let row = {
        id: a.record || a.id,
        code,
        name: clean(a.name),
        category: clean(a.category),
        unit: clean(a.unit),
        minimum: number(a.minimum),
        price: number(a.price),
        supplier: find(s.suppliers, a.supplier).id,
        active: a.active !== false,
        packSize: number(a.packSize ?? 1, 0.001),
        serialised: a.serialised === true || a.serialised === "on",
        highRisk: a.highRisk === true || a.highRisk === "on",
        vat: number(a.vat ?? 0),
        target: number(a.target ?? 0),
        leadDays: number(a.leadDays ?? 7),
        reviewDays: number(a.reviewDays ?? 7, 1),
        essential: [true, "true", "yes"].includes(a.essential),
        reorder: number(a.reorder ?? 0),
      };
      for (const k of [
        "brand",
        "description",
        "supplierCode",
        "manufacturerCode",
        "gtin",
        "barcode",
        "storage",
        "defaultLocation",
        "otherSuppliers",
        "purchaseUnit",
      ])
        row[k] = String(a[k] || "")
          .trim()
          .slice(0, 500);
      if (row.defaultLocation)
        requireValue(
          s.locations.includes(row.defaultLocation),
          "Choose an existing default location.",
        );
      if (row.gtin) {
        row.gtin = row.gtin.trim().replace(/^0(?=.{13}$)/, "");
        requireValue(
          /^\d{13}$/.test(row.gtin),
          "Use a 13-digit product barcode or a zero-prefixed GTIN-14.",
        );
        const digits = [...row.gtin].map(Number),
          sum = digits.reduce((n, v, i) => n + v * (i % 2 ? 3 : 1), 0);
        requireValue(sum % 10 === 0, "Check the barcode digits.");
        requireValue(
          !s.materials.some((m) => m.id !== row.id && m.gtin === row.gtin),
          "This barcode already identifies another material.",
        );
      }
      before = a.record ? structuredClone(find(s.materials, a.record)) : null;
      if (before && s.lots.some((l) => l.material === a.record))
        requireValue(
          row.unit === before.unit,
          "The unit of an existing batch cannot change.",
        );
      after = row;
      if (a.record) {
        const prior = find(s.materials, a.record);
        requireValue(
          prior.unit === row.unit ||
            !s.lots.some((l) => l.material === a.record),
          "Stock unit is fixed once batches exist.",
        );
        Object.assign(prior, row);
      } else s.materials.push(row);
      material = row.id;
      detail = row.name;
      break;
    }
    case "Supplier": {
      let row = {
        id: a.record || a.id,
        name: clean(a.name),
        contact: String(a.contact || "").slice(0, 200),
        preferred: [true, "true", "on"].includes(a.preferred),
      };
      for (const k of [
        "email",
        "telephone",
        "address",
        "website",
        "account",
        "terms",
      ])
        row[k] = String(a[k] || "").slice(0, 400);
      before = a.record ? structuredClone(find(s.suppliers, a.record)) : null;
      after = row;
      if (a.record) Object.assign(find(s.suppliers, a.record), row);
      else s.suppliers.push(row);
      detail = row.name;
      break;
    }
    case "Approval limit": {
      requireValue(
        actor.role === "Owner",
        "Only the owner can delegate purchase approval.",
      );
      const limit = number(a.limit);
      requireValue(
        Math.abs(limit * 100 - Math.round(limit * 100)) < 0.000001,
        "Enter pounds and pence.",
      );
      before = (s.managerApprovalPence || 0) / 100;
      s.managerApprovalPence = Math.round(limit * 100);
      after = limit;
      detail = "Manager purchase approval limit (GBP)";
      break;
    }
    case "Costing": {
      requireValue(actor.role === "Owner", "Owner access required.");
      requireValue(
        ["Receipt cost", "Weighted average"].includes(a.method),
        "Choose a valid method.",
      );
      before = s.costing || "Receipt cost";
      s.costing = a.method;
      after = a.method;
      detail = a.method;
      break;
    }
    case "Location": {
      detail = (a.parent ? place(a.parent) + " / " : "") + clean(a.name);
      requireValue(!s.locations.includes(detail), "Location already exists.");
      s.locations.push(detail);
      break;
    }
    case "Category": {
      requireValue(actor.role === "Owner", "Owner access required.");
      detail = clean(a.name, 80);
      const existing = [
        ...defaultCategories,
        ...(s.categories || []),
        ...s.materials.map((m) => m.category).filter(Boolean),
      ];
      requireValue(
        !existing.some((c) => c.toLowerCase() === detail.toLowerCase()),
        "Category already exists.",
      );
      (s.categories ??= []).push(detail);
      break;
    }
    case "Opening balance": {
      material = find(s.materials, a.material).id;
      batch = clean(a.batch);
      location = place(a.location);
      qty = number(a.qty, 0.001);
      cost = number(a.cost);
      requireValue(
        !s.lots.some(
          (l) =>
            l.material === material &&
            l.batch === batch &&
            l.location === location &&
            (!a.serialNumber || l.serialNumber === a.serialNumber),
        ),
        "This opening batch already exists.",
      );
      lot = addLot(
        material,
        batch,
        iso(a.expiry),
        location,
        qty,
        cost,
        a.serialNumber,
      );
      detail = "Verified opening count";
      break;
    }
    case "Supplier quote": {
      material = find(s.materials, a.material).id;
      const supplier = find(s.suppliers, a.supplier).id;
      const offer = {
        material,
        supplier,
        id: a.id,
        reference: clean(a.reference),
        pack: number(a.pack, 0.001),
        price: number(a.price),
        shipping: number(a.shipping),
        minimum: number(a.minimum),
        discount: number(a.discount),
        vat: number(a.vat),
        validUntil: iso(a.validUntil),
      };
      requireValue(
        offer.vat <= 100 && offer.discount <= 100,
        "Invalid percentage.",
      );
      (s.offers ??= []).push(offer);
      detail = offer.reference;
      break;
    }
    case "Buying decision": {
      const item = find(s.materials, a.material);
      requireValue(item.active, "Material is inactive.");
      const calc = review(s, item, today);
      const offers = quotes(s, item, calc, today),
        selected = offers.find((o) => (o.id || "catalogue") === a.offer);
      material = item.id;
      detail = clean(a.reason);
      after = { ...calc, action: a.action };
      requireValue(
        ["Draft order", "Defer", "Use existing stock"].includes(a.action),
        "Choose a buying action.",
      );
      if (a.action === "Defer") {
        after.reviewOn = iso(
          a.reviewOn || dateAfter(Math.max(1, calc.interval), today),
        );
        requireValue(after.reviewOn > today, "Choose a future review date.");
      }
      if (a.action === "Draft order") {
        if (
          selected &&
          a.overridePacks !== undefined &&
          a.overridePacks !== ""
        ) {
          const packs = number(a.overridePacks, 1);
          requireValue(
            Number.isInteger(packs),
            "Enter a whole number of packs.",
          );
          const amounts = purchaseAmounts(
            packs,
            selected.price,
            selected.discount,
            selected.vat,
            selected.shipping,
            selected.minimum,
          );
          selected.packs = packs;
          selected.net = amounts.netPence / 100;
          selected.eligible = amounts.meetsMinimum;
          selected.total = amounts.grossPence / 100;
        }
        requireValue(
          selected?.eligible && selected.packs > 0,
          "No eligible shortfall to order.",
        );
        requireValue(
          !s.orders.some(
            (o) =>
              o.material === material &&
              ["Draft", "Awaiting approval", "Approved"].includes(o.status),
          ),
          "Review the existing draft or approved order first.",
        );
        const baseline = quotes(s, item, calc, today).find((o) => !o.id),
          sameQty =
            baseline.packs * baseline.pack === selected.packs * selected.pack;
        const result = apply(
          s,
          {
            id: a.id + "-order",
            type: "Order",
            material,
            supplier: selected.supplier,
            qty: selected.packs,
            price: selected.price,
            vat: selected.vat,
            discount: selected.discount,
            shipping: selected.shipping,
            expected: calc.due,
            status: "Draft",
          },
          actor,
          now,
        );
        s.orders = result.orders;
        s.events = result.events;
        const order = s.orders.at(-1);
        order.packSize = selected.pack;
        order.decision = {
          calc,
          reason: detail,
          offer: selected,
          baseline: sameQty ? baseline : null,
          estimate: sameQty
            ? Math.max(0, Math.round((baseline.net - selected.net) * 100) / 100)
            : null,
        };
        qty = selected.packs;
      }
      break;
    }
    case "Order": {
      requireValue(
        actor.role === "Owner" || a.status === "Draft",
        "Create a draft and submit it for approval.",
      );
      const lines = a.lines || [a];
      requireValue(
        Array.isArray(lines) && lines.length > 0 && lines.length <= 100,
        "Choose between one and 100 materials.",
      );
      const supplier = find(s.suppliers, a.supplier);
      const numberRef =
        "PO-" +
        String(new Set(s.orders.map((o) => o.number)).size + 1).padStart(
          4,
          "0",
        );
      lines.forEach((line, i) => {
        const m = find(s.materials, line.material);
        requireValue(m.active, "Material is inactive.");
        const ordered = number(line.qty, 0.001),
          price = number(line.price),
          vat = number(line.vat),
          discount = number(line.discount || 0);
        requireValue(
          discount <= 100 && vat <= 100,
          "Percentages must be between 0 and 100.",
        );
        s.orders.push({
          id: i ? a.id + "-" + i : a.id,
          number: numberRef,
          currency: s.currency || "GBP",
          material: m.id,
          qty: ordered,
          received: 0,
          supplier: supplier.id,
          price,
          packSize: m.packSize || 1,
          discount,
          shipping: i ? 0 : number(a.shipping || 0),
          emergency: a.emergency === "true" || a.emergency === true,
          notes: String(a.notes || "").slice(0, 500),
          status: a.status === "Draft" ? "Draft" : "Sent",
          vat,
          expected: iso(a.expected),
          date: today,
        });
        if (!i) {
          material = m.id;
          qty = ordered;
        }
      });
      detail = numberRef;
      break;
    }
    case "Supplier credit": {
      const receipt = find(s.events, a.receipt);
      requireValue(
        receipt.type === "Receive" &&
          receipt.order &&
          receipt.lot &&
          Number.isFinite(receipt.invoiceNet),
        "Choose an invoiced receipt.",
      );
      material = receipt.material;
      const l = find(s.lots, receipt.lot);
      qty = number(a.qty);
      const credit = number(a.credit);
      const prev = s.events.filter(
        (e) => e.type === "Supplier credit" && e.receipt === receipt.id,
      );
      requireValue(qty > 0 || credit > 0, "Enter a quantity or credit.");
      requireValue(
        qty <= l.qty &&
          qty + prev.reduce((v, e) => v + e.qty, 0) <= receipt.qty,
        "Return exceeds available receipt quantity.",
      );
      requireValue(
        credit + prev.reduce((v, e) => v + e.credit, 0) <= receipt.invoiceNet,
        "Credit exceeds invoice value.",
      );
      l.qty = round(l.qty - qty);
      if (qty > 0) l.stockRevision = a.id;
      detail = clean(a.reference);
      lot = l.id;
      batch = l.batch;
      location = l.location;
      break;
    }
    case "Delivery discrepancy": {
      const o = find(s.orders, a.order);
      material = o.material;
      qty = number(a.qty);
      const kind = String(a.kind || "").trim();
      detail = clean(a.reason);
      if (kind && !detail.toLowerCase().startsWith(kind.toLowerCase()))
        detail = kind + ": " + detail;
      s.discrepancies ??= [];
      s.discrepancies.push({
        id: a.id,
        order: o.id,
        kind: kind || "Other",
        qty,
        reason: detail,
        status: "Open",
      });
      break;
    }
    case "Resolve discrepancy": {
      const d = find(s.discrepancies || [], a.discrepancy);
      requireValue(d.status === "Open", "Already resolved.");
      detail = clean(a.reason);
      d.status = "Resolved";
      d.resolution = detail;
      break;
    }
    case "Order status": {
      const o = find(s.orders, a.order),
        allowed = {
          Draft: ["Awaiting approval", "Cancelled"],
          "Awaiting approval": ["Approved", "Cancelled"],
          Approved: ["Sent", "Cancelled"],
          Sent: ["Cancelled"],
          "Part received": ["Closed"],
        };
      requireValue(
        (allowed[o.status] || []).includes(a.status),
        "Order status cannot be changed.",
      );
      if (a.status === "Approved")
        requireValue(
          canApproveOrder(s, actor, o),
          "Owner approval required for this order total.",
        );
      before = o.status;
      const siblings = s.orders.filter((line) => line.number === o.number);
      requireValue(
        siblings.every((line) => line.status === o.status),
        "Review all delivery lines before changing this order.",
      );
      for (const line of siblings) line.status = a.status;
      after = a.status;
      detail = o.number;
      break;
    }
    case "Receive": {
      const o = find(s.orders, a.order);
      requireValue(
        ["Sent", "Part received"].includes(o.status || "Sent"),
        "Only sent orders can be received.",
      );
      qty = number(a.qty, 0.001);
      requireValue(
        round(o.received + qty) <= o.qty,
        "Quantity exceeds the outstanding order.",
      );
      material = o.material;
      location = place(a.location);
      batch = clean(a.batch);
      const packs = qty;
      qty = packUnits(packs, o.packSize || 1);
      cost = (o.price * (1 - (o.discount || 0) / 100)) / (o.packSize || 1);
      if (a.invoiceNet !== undefined && a.invoiceNet !== "") {
        requireValue(
          !!String(a.invoice || "").trim(),
          "An invoice reference is required for verified cost.",
        );
        requireValue(manager, "A manager must record the invoiced cost.");
        cost = number(a.invoiceNet) / qty;
      }
      lot = addLot(
        material,
        batch,
        iso(a.expiry),
        location,
        qty,
        cost,
        a.serialNumber,
      );
      if (a.condition === "held") {
        const reason = clean(a.holdReason);
        const held = find(s.lots, lot);
        held.quarantined = true;
        s.discrepancies ??= [];
        s.discrepancies.push({
          id: a.id,
          order: o.id,
          lot,
          qty,
          reason,
          status: "Open",
        });
      }
      o.received = round(o.received + packs);
      o.status = o.received === o.qty ? "Received" : "Part received";
      detail = [o.number, a.invoice, a.deliveryNote, a.manufacturer]
        .filter(Boolean)
        .join(" · ");
      break;
    }
    case "Usage":
    case "Wastage":
    case "Transfer": {
      const l = find(s.lots, a.lot);
      qty = number(a.qty, 0.001);
      requireValue(qty <= l.qty, "Quantity exceeds the stock in this batch.");
      material = l.material;
      lot = l.id;
      if (l.serialNumber)
        requireValue(qty === 1, "Serialised items move as one unit.");
      cost = type === "Transfer" ? l.cost : unitValue(s, l, today);
      location = l.location;
      batch = l.batch;
      if (type === "Usage" && find(s.materials, l.material).highRisk)
        requireValue(
          actor.witnessId && actor.witnessId !== actor.id,
          "A second authorised staff member must confirm this entry.",
        );
      if (type === "Usage")
        requireValue(!l.quarantined, "This batch is quarantined.");
      if (type === "Usage")
        requireValue(l.expiry >= today, "This batch has expired.");
      detail = clean(a.reason);
      if (type === "Transfer") {
        requireValue(
          !l.quarantined,
          "Release quarantined stock before transferring it.",
        );
        const dest = place(a.destination);
        requireValue(dest !== location, "Select a different destination.");
        requireValue(l.expiry >= today, "This batch has expired.");
        after = addLot(
          material,
          batch,
          l.expiry,
          dest,
          qty,
          l.cost,
          l.serialNumber,
        );

        detail = dest + " · " + detail;
      }
      l.qty = round(l.qty - qty);
      if (qty > 0) l.stockRevision = a.id;
      break;
    }
    case "Undo":
    case "Correction": {
      const original = find(s.events, a.event);
      if (type === "Undo")
        requireValue(
          original.actorId === actor.id &&
            Date.parse(now) - Date.parse(original.time) >= 0 &&
            Date.parse(now) - Date.parse(original.time) <= 300000,
          "You can undo your own entry within five minutes.",
        );
      requireValue(
        ["Usage", "Wastage"].includes(original.type) &&
          !s.events.some((e) => e.reverses === a.event),
        "This entry cannot be reversed.",
      );
      const l = find(s.lots, original.lot);
      if (l.serialNumber)
        requireValue(
          !s.lots.some(
            (item) =>
              item.material === l.material &&
              item.serialNumber === l.serialNumber &&
              item.qty > 0,
          ),
          "This serialised unit is already in stock.",
        );
      lot = l.id;
      cost = original.cost || 0;
      material = l.material;
      location = l.location;
      batch = l.batch;
      qty = original.qty;
      before = l.qty;
      l.qty = round(l.qty + qty);
      l.stockRevision = a.id;
      after = l.qty;
      detail = clean(a.reason);
      break;
    }
    case "Quarantine": {
      const l = find(s.lots, a.lot);
      material = l.material;
      location = l.location;
      batch = l.batch;
      before = !!l.quarantined;
      requireValue(
        !before ||
          !(s.recalls || []).some(
            (r) => r.active && r.material === material && r.batch === batch,
          ),
        "Resolve the product recall before release.",
      );
      l.quarantined = !before;
      after = l.quarantined;
      detail = clean(a.reason);
      break;
    }
    case "Stock count": {
      const l = find(s.lots, a.lot);
      lot = l.id;
      qty = number(a.qty);
      if (l.serialNumber)
        requireValue(
          qty <= 1 && Number.isInteger(qty),
          "Count one serialised item or zero.",
        );
      if (a.expected != null)
        requireValue(
          number(a.expected) === l.qty &&
            (a.stockRevision === undefined ||
              a.stockRevision === (l.stockRevision || "")),
          "Stock has moved. Refresh this count.",
        );
      material = l.material;
      location = l.location;
      batch = l.batch;
      detail = clean(a.reason);
      s.counts.push({
        id: a.id,
        lot: l.id,
        expected: l.qty,
        counted: qty,
        stockRevision: l.stockRevision || "",
        difference: round(qty - l.qty),
        reason: detail,
        status: "Pending",
      });
      break;
    }
    case "Approve count": {
      const c = find(s.counts, a.count),
        l = find(s.lots, c.lot);
      requireValue(c.status === "Pending", "This count was already reviewed.");
      requireValue(
        countStillCurrent(s, c, l),
        "Stock has moved. Submit a fresh count.",
      );
      lot = l.id;
      c.status = "Approved";
      qty = c.difference;
      l.qty = c.counted;
      if (qty !== 0) l.stockRevision = a.id;
      material = l.material;
      location = l.location;
      batch = l.batch;
      detail = c.reason;
      break;
    }
    default:
      throw Error("Unknown transaction.");
  }
  s.events.unshift({
    id: a.id,
    type: type === "Undo" ? "Correction" : type,
    ...(a.parent ? { parent: a.parent } : {}),
    costing: s.costing || "Receipt cost",
    material,
    qty,
    detail,
    location,
    batch,
    receipt: type === "Supplier credit" ? a.receipt : undefined,
    credit: type === "Supplier credit" ? number(a.credit) : undefined,
    order: type === "Receive" ? a.order : undefined,
    invoice:
      type === "Receive" ? String(a.invoice || "").slice(0, 150) : undefined,
    invoiceNet:
      type === "Receive" && a.invoiceNet !== undefined && a.invoiceNet !== ""
        ? number(a.invoiceNet)
        : undefined,
    destination: type === "Transfer" ? a.destination : undefined,
    ...(actor.witnessId ? { witnessId: actor.witnessId } : {}),
    actorId: actor.id,
    staff: actor.name,
    time: now,
    lot,
    cost,
    before,
    after,
    reverses: ["Correction", "Undo"].includes(type) ? a.event : undefined,
  });
  return s;
}
export function sample() {
  const s = empty("Alder House Dental");
  s.locations.push("Surgery 1", "Surgery 2");
  s.suppliers = [
    { id: "henry", name: "Henry Schein Dental", contact: "" },
    { id: "kent", name: "Kent Express", contact: "" },
  ];
  const rows = [
    ["Composite resin A2", "Restorative materials", "syringe", 12, 8, 34.5, 19],
    [
      "Articaine 4%",
      "Anaesthetics and medicines",
      "cartridge",
      65,
      30,
      1.25,
      75,
    ],
    ["Nitrile gloves · medium", "Disposables", "box", 3, 5, 6.4, 360],
    [
      "Universal adhesive",
      "Bonding agents and etchants",
      "bottle",
      4,
      2,
      42,
      42,
    ],
    [
      "Alginate impression powder",
      "Impression materials",
      "bag",
      2,
      3,
      10.8,
      145,
    ],
    [
      "Sterilisation pouches",
      "Infection control and sterilisation",
      "box",
      9,
      4,
      8.6,
      304,
    ],
  ];
  rows.forEach(([name, category, unit, qty, minimum, price, days], i) => {
    const id = "m" + i;
    s.materials.push({
      id,
      code: "MAT00" + (i + 1),
      name,
      category,
      unit,
      minimum,
      price,
      supplier: i % 2 ? "kent" : "henry",
      active: true,
    });
    s.lots.push({
      id: "l" + i,
      material: id,
      batch: "AH-" + (2410 + i),
      expiry: dateAfter(days),
      location: s.locations[i % 3],
      qty,
      cost: price,
    });
  });
  s.orders.push({
    id: "sample-order",
    number: "PO-0001",
    material: "m0",
    qty: 10,
    received: 0,
    supplier: "henry",
    price: 34.5,
    vat: 20,
    expected: dateAfter(3),
    date: dateAfter(-1),
    packSize: 1,
    status: "Sent",
  });
  s.lots.forEach((l, i) =>
    s.events.unshift({
      id: "opening-" + i,
      type: "Opening balance",
      lot: l.id,
      material: l.material,
      qty: l.qty,
      detail: "Verified opening count",
      location: l.location,
      batch: l.batch,
      actorId: "demo",
      staff: "Alex Morgan",
      time: dateAfter(-2) + "T09:00:00Z",
      cost: l.cost,
    }),
  );
  return s;
}

export function sampleWorkspace() {
  let state = sample();
  const owner = { id: "demo", name: "Alex Morgan", role: "Owner" };
  const clinician = {
    id: "sample-dentist",
    name: "Sam Patel",
    role: "Dentist",
  };
  let when = Date.now() - 60000;
  const post = (action, actor = owner) => {
    state = apply(state, action, actor, new Date(when).toISOString());
    when += 1000;
  };
  post({
    id: "sample-receipt",
    type: "Receive",
    order: "sample-order",
    qty: 6,
    batch: "AH-2510",
    expiry: dateAfter(240),
    location: "Main stockroom",
    invoice: "SAMPLE-014",
    invoiceNet: 207,
  });
  post({
    id: "sample-transfer",
    type: "Transfer",
    lot: "l0",
    qty: 4,
    destination: "Surgery 1",
    reason: "Restorative sessions",
  });
  post(
    {
      id: "sample-use",
      type: "Chairside entry",
      source: "Surgery 1",
      lot: "sample-transfer-lot",
      qty: 3.8,
      waste: 0.2,
      reason: "Restoration",
      wasteReason: "Unused portion",
    },
    clinician,
  );
  state.materials.find((m) => m.id === "m2").essential = true;
  post({
    id: "sample-gloves",
    type: "Order",
    status: "Draft",
    supplier: "henry",
    material: "m2",
    qty: 3,
    price: 6.4,
    vat: 20,
    expected: dateAfter(4),
  });
  post({
    id: "sample-alginate",
    type: "Order",
    status: "Draft",
    supplier: "henry",
    material: "m4",
    qty: 2,
    price: 10.8,
    vat: 20,
    expected: dateAfter(2),
  });
  for (const [i, status] of ["Awaiting approval", "Approved", "Sent"].entries())
    post({
      id: "sample-alginate-" + i,
      type: "Order status",
      order: "sample-alginate",
      status,
    });
  return state;
}

export function unitValue(s, lot, today = dateAfter(0)) {
  if (s.costing !== "Weighted average") return lot.cost;
  const available = s.lots.filter(
    (l) => l.material === lot.material && !l.quarantined && l.expiry >= today,
  );
  const n = available.reduce((t, l) => t + l.qty, 0);
  return n ? available.reduce((t, l) => t + l.qty * l.cost, 0) / n : lot.cost;
}
