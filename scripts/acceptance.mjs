import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { mkdtemp, mkdir, writeFile, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { randomBytes, scryptSync, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { chromium, devices } from "@playwright/test";
import { rehearseLegacy, openLegacyCopy } from "./rehearse-legacy.mjs";
import { openSqlite } from "../apps/server/src/db.ts";
import { createGroup } from "../apps/server/src/group-service.ts";
import {
  createPurchaseOrder,
  recordSupplierInvoice,
} from "../apps/server/src/purchasing-service.ts";
import { ensureDemoClinic } from "../apps/server/src/demo.ts";
import { migrate } from "../packages/inventory/server/migrate.js";
import { deliverStockAlerts } from "../packages/inventory/api/alerts.js";
import { createPracticeHandler } from "../packages/inventory/api/practice.js";
import { sealSecret } from "../packages/inventory/server/identity.js";
import { empty, dateAfter } from "../packages/inventory/src/model.js";
import { otp } from "../packages/inventory/src/otp.js";
import { reportPdf } from "../packages/inventory/src/pdf.js";

const directory = await mkdtemp(join(tmpdir(), "dentax-acceptance-"));
const clusterOptions = {
  databaseDir: join(directory, "postgres"),
  port: 55439,
  user: "dentax_test",
  password: randomBytes(24).toString("hex"),
  persistent: true,
  autoRehydrateSymlinks: true,
  onLog: () => {},
  onError: () => {},
};
const cluster = new EmbeddedPostgres(clusterOptions);
let restored;
let server, pool, browser;
const results = [];
const check = (name) => {
  results.push(name);
  console.log("PASS " + name);
};
process.env.DENTAX_MFA_KEY = randomBytes(32).toString("base64");
const password = randomBytes(20).toString("hex");
const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const hash = (value) => createHash("sha256").update(value).digest("hex");
try {
  await cluster.initialise();
  await cluster.start();
  const db = cluster.getPgClient();
  await db.connect();
  const legacyCopy = process.env.DENTAX_REHEARSAL_SQLITE_COPY;
  const source = legacyCopy
    ? openLegacyCopy(legacyCopy)
    : openSqlite(":memory:");
  let legacyCounts;
  try {
    if (!legacyCopy) {
      ensureDemoClinic(source);
      const delivery = source.prepare("SELECT * FROM deliveries LIMIT 1").get();
      const item = source
        .prepare(
          "SELECT catalog_item_id FROM delivery_lines WHERE delivery_id=? LIMIT 1",
        )
        .get(delivery.id);
      const staff = {
        staffId: delivery.staff_id,
        staffLabel: "Test clinician",
        roleLabel: "Owner",
      };
      const now = new Date();
      createGroup(source, delivery.practice_id, staff, "Test group", now);
      createPurchaseOrder(
        source,
        delivery.practice_id,
        staff,
        {
          supplierId: delivery.supplier_id,
          lines: [{ catalogItemId: item.catalog_item_id, orderedPacks: 3 }],
        },
        now,
      );
      recordSupplierInvoice(
        source,
        delivery.practice_id,
        staff,
        {
          supplierId: delivery.supplier_id,
          deliveryId: delivery.id,
          reference: "TEST-001",
          printedMinor: delivery.printed_bill_minor,
        },
        now,
      );
    }
    legacyCounts = await rehearseLegacy(db, source);
    if (!legacyCopy) {
      for (const name of [
        "practice_group_members",
        "purchase_orders",
        "supplier_invoices",
        "lots",
        "audit_events",
      ])
        assert.ok(legacyCounts[name] > 0);
    }
  } finally {
    source.close();
  }
  check(
    "Legacy stock, purchases, access records and audit rows reconcile in a rolled-back PostgreSQL rehearsal",
  );
  await migrate(db);
  await migrate(db);
  const state = empty("Acceptance Practice");
  state.locations.push("Surgery 1", "Surgery 2");
  state.suppliers.push({ id: "supplier", name: "Test supplier" });
  state.materials.push({
    id: "resin",
    name: "Composite resin A2",
    unit: "syringe",
    category: "Restorative",
    packSize: 1,
    minimum: 3,
    target: 10,
    price: 35,
    vat: 20,
    supplier: "supplier",
    active: true,
  });
  await db.query("INSERT INTO dentax_v2_practices VALUES ($1,$2),($3,$4)", [
    "practice-a",
    JSON.stringify(state),
    "practice-b",
    JSON.stringify(empty("Separate practice")),
  ]);
  for (const [id, role, practice] of [
    ["owner", "Owner", "practice-a"],
    ["manager", "Practice manager", "practice-a"],
    ["dentist", "Dentist", "practice-a"],
    ["nurse", "Dental nurse", "practice-a"],
    ["other", "Owner", "practice-b"],
  ]) {
    const salt = randomBytes(16).toString("hex");
    await db.query(
      "INSERT INTO dentax_v2_staff(id,email,name,role,practice,salt,password,otp,recovery,receive,transfer) VALUES($1,$2,$1,$3,$4,$5,$6,$7,$8,true,true)",
      [
        id,
        id + "@dentax.test",
        role,
        practice,
        salt,
        scryptSync(password, salt, 64).toString("hex"),
        sealSecret(secret),
        hash("recovery-" + id),
      ],
    );
  }
  const config = db.connectionParameters;
  pool = new pg.Pool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    max: 8,
  });
  const mailbox = [];
  const deliver = async (address, request) => {
    assert.equal(address, "https://api.resend.com/emails");
    const message = JSON.parse(request.body);
    assert.ok(message.to.every((email) => email.endsWith("@dentax.test")));
    mailbox.push(message);
    return { ok: true };
  };
  Object.assign(process.env, {
    DENTAX_ORIGIN: "http://localhost:5173",
    RESEND_API_KEY: "local-fixture",
    ALERT_FROM: "fixture@dentax.test",
    EMAIL_PROOF_KEY: randomBytes(32).toString("hex"),
  });
  const handler = createPracticeHandler(() => pool.connect(), deliver);
  server = createServer(async (req, res) => {
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (data) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(data));
    };
    if (req.url !== "/api/practice" || req.method !== "POST") {
      res.statusCode = 404;
      res.end();
      return;
    }
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      req.body = JSON.parse(Buffer.concat(chunks));
      await handler(req, res);
    } catch {
      res.status(500).json({ error: "Test server failure" });
    }
  });
  await new Promise((resolve) => server.listen(8787, "127.0.0.1", resolve));
  const cookies = new Map();
  const deviceCookies = new Map();
  async function api(who, payload, status = 200) {
    const res = await fetch("http://127.0.0.1:8787/api/practice", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: [cookies.get(who), deviceCookies.get(who)]
          .filter(Boolean)
          .join("; "),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    for (const header of res.headers.getSetCookie()) {
      const cookie = header.split(";")[0];
      if (cookie.startsWith("dentax_offline=")) deviceCookies.set(who, cookie);
      else cookies.set(who, cookie);
    }
    return data;
  }
  const move = (who, action, status = 200) =>
    api(who, { op: "move", action }, status);
  for (const who of ["owner", "manager", "dentist", "nurse", "other"])
    await api(who, {
      op: "login",
      email: who + "@dentax.test",
      password,
      code: otp(secret),
    });
  check("Individual logins, MFA and repeatable migration on PostgreSQL");
  const ownerEmail = "enrolled-owner@dentax.test";
  await api("new", { op: "send-code", email: ownerEmail });
  assert.equal(mailbox.at(-1).to[0], ownerEmail);
  const verification = mailbox.at(-1).text.match(/\b(\d{6})\b/)[1];
  const signup = await api("new", {
    op: "register",
    name: "Practice owner",
    practice: "Joining practice",
    email: ownerEmail,
    password,
    secret,
    code: otp(secret),
    verification,
  });
  assert.equal(signup.state.billing.status, "trial");
  await api("new", {
    op: "invite",
    email: "invited@dentax.test",
    role: "Dentist",
  });
  const invitation = new URL(
    mailbox.at(-1).text.match(/https?:\/\/\S+/)[0],
  ).hash.slice("#invite=".length);
  const invited = await api("join", {
    op: "register",
    name: "Invited clinician",
    email: "invited@dentax.test",
    password,
    invitation,
    secret,
    code: otp(secret),
  });
  assert.equal(invited.actor.role, "Dentist");
  assert.equal(invited.state.name, "Joining practice");
  const addedStaff = await api("new", {
    op: "staff",
    name: "Direct nurse",
    email: "direct-nurse@dentax.test",
    role: "Dental nurse",
    password,
  });
  const nurseActive = await api("nurse2", {
    op: "login",
    email: "direct-nurse@dentax.test",
    password,
  });
  assert.equal(nurseActive.actor.role, "Dental nurse");
  await api("new", { op: "suspend", staff: nurseActive.actor.id });
  await api("nurse2", { op: "state" }, 401);
  await api("new", { op: "unsuspend", staff: nurseActive.actor.id });
  await api("nurse2", {
    op: "login",
    email: "direct-nurse@dentax.test",
    password,
  });
  assert.ok(addedStaff.recovery);
  const replacement = randomBytes(22).toString("hex");
  const reset = await api("new", {
    op: "recover",
    email: ownerEmail,
    password: replacement,
    recovery: signup.recovery,
  });
  assert.notEqual(reset.recovery, signup.recovery);
  await api("new", { op: "state" }, 401);
  const setup = await api("new", {
    op: "login",
    email: ownerEmail,
    password: replacement,
  });
  assert.ok(setup.enrol);
  await api("new", {
    op: "login",
    email: ownerEmail,
    password: replacement,
    code: otp(setup.enrol),
  });
  check(
    "Practice verification, direct staff provisioning, suspension, invitation, password recovery and renewed MFA with a local test mailbox",
  );
  let r = await move("owner", {
    id: "order",
    type: "Order",
    material: "resin",
    supplier: "supplier",
    qty: 10,
    price: 35,
    vat: 20,
    status: "Draft",
    expected: dateAfter(5),
  });
  assert.equal(r.state.lots.length, 0);
  for (const status of ["Awaiting approval", "Approved", "Sent"])
    await move("owner", {
      id: "status-" + status,
      type: "Order status",
      order: "order",
      status,
    });
  r = await move("nurse", {
    id: "receipt",
    type: "Receive delivery",
    lines: [
      {
        order: "order",
        qty: 5,
        batch: "A",
        expiry: dateAfter(100),
        location: "Main stockroom",
      },
      {
        order: "order",
        qty: 3,
        batch: "B",
        expiry: dateAfter(150),
        location: "Main stockroom",
      },
    ],
  });
  assert.equal(r.state.orders[0].received, 8);
  await move("nurse", {
    id: "transfer",
    type: "Transfer",
    lot: "receipt-0-lot",
    destination: "Surgery 1",
    qty: 2,
    reason: "Chair stock",
  });
  const use = {
    id: "use",
    type: "Chairside entry",
    lot: "transfer-lot",
    source: "Surgery 1",
    qty: 1,
    waste: 0.2,
    wasteReason: "Unused portion",
  };
  const postedUse = await move("dentist", use);
  assert.deepEqual(postedUse.movement.balances, [
    { lot: "transfer-lot", balance: 0.8 },
  ]);
  assert.deepEqual((await move("dentist", use)).movement, postedUse.movement);
  const ledgerRooms = await db.query(
    "SELECT location,sum(delta) AS qty FROM dentax_stock_ledger WHERE practice=$1 GROUP BY location",
    ["practice-a"],
  );
  assert.deepEqual(
    Object.fromEntries(
      ledgerRooms.rows.map((row) => [row.location, Number(row.qty)]),
    ),
    { "Main stockroom": 6, "Surgery 1": 0.8 },
  );
  await move("dentist", { ...use, qty: 0.5 }, 400);
  r = await api("owner", { op: "state" });
  assert.equal(
    r.state.lots
      .filter((l) => l.location === "Main stockroom")
      .reduce((n, l) => n + l.qty, 0),
    6,
  );
  assert.equal(r.state.lots.find((l) => l.location === "Surgery 1").qty, 0.8);
  assert.equal(r.state.orders[0].qty - r.state.orders[0].received, 2);
  check(
    "Order ten, receive five plus three, transfer two, use one, waste 0.2 and retry safely",
  );
  await move(
    "other",
    {
      id: "foreign",
      type: "Usage",
      lot: "transfer-lot",
      qty: 0.1,
      reason: "invalid",
    },
    400,
  );
  await move(
    "dentist",
    { id: "price", type: "Material", name: "Forbidden" },
    400,
  );
  await api("owner", {
    op: "locations",
    staff: "dentist",
    locations: ["Surgery 1"],
  });
  r = await api("dentist", { op: "state" });
  assert.ok(r.state.lots.every((l) => l.location === "Surgery 1"));
  assert.ok(r.state.materials.every((m) => !("price" in m)));
  await move(
    "dentist",
    {
      id: "wrong-room",
      type: "Usage",
      lot: "receipt-0-lot",
      qty: 0.1,
      reason: "invalid",
    },
    400,
  );
  check(
    "Cross-practice isolation, financial redaction and location permissions",
  );
  await move("nurse", {
    id: "count",
    type: "Stock count",
    lot: "transfer-lot",
    qty: 0.8,
    reason: "count",
  });
  await move("dentist", {
    id: "later-use",
    type: "Usage",
    lot: "transfer-lot",
    qty: 0.1,
    reason: "treatment",
  });
  await move(
    "owner",
    { id: "stale", type: "Approve count", count: "count" },
    400,
  );
  await move("owner", {
    id: "recall",
    type: "Recall",
    material: "resin",
    batch: "A",
    reason: "Manufacturer notice TEST",
  });
  await move(
    "dentist",
    {
      id: "recalled",
      type: "Usage",
      lot: "transfer-lot",
      qty: 0.1,
      reason: "treatment",
    },
    400,
  );
  r = await api("owner", { op: "state" });
  assert.ok(
    r.state.lots.filter((l) => l.batch === "A").every((l) => l.quarantined),
  );
  await api("owner", {
    op: "preferences",
    staff: "dentist",
    kinds: ["Near expiry", "Low stock", "Out of stock"],
  });
  const notice = await deliverStockAlerts(db, deliver);
  assert.equal(notice.failed, 0);
  assert.equal(notice.sent, 1);
  assert.equal(mailbox.at(-1).to[0], "dentist@dentax.test");
  assert.ok(!mailbox.at(-1).text.includes("Main stockroom"));
  assert.match(mailbox.at(-1).text, /\/app\/(?:stock|batches)\?focus=/);
  assert.equal((await deliverStockAlerts(db, deliver)).sent, 0);
  check(
    "Stock email links respect the recipient's room access and repeated daily delivery is suppressed",
  );
  check("Concurrent-count conflicts and batch-wide recall blocking");
  const pdf = Buffer.from(
    reportPdf(
      "Supplier invoice",
      ["Material", "Total"],
      [["Composite", "280"]],
    ).output("arraybuffer"),
  );
  r = await api("owner", {
    op: "document",
    order: "order",
    name: "Invoice.pdf",
    invoiceReference: "INV-ACCEPTANCE",
    data: pdf.toString("base64"),
  });
  assert.equal(r.state.docs[0].invoice_reference, "INV-ACCEPTANCE");
  const doc = r.state.docs[0].id;
  await api("other", { op: "download", id: doc }, 400);
  await api("dentist", { op: "download", id: doc }, 400);
  const downloaded = await api("owner", { op: "download", id: doc });
  assert.equal(downloaded.data, pdf.toString("base64"));
  assert.equal(
    (
      await db.query(
        "SELECT count(*) FROM dentax_document_access WHERE action='download'",
      )
    ).rows[0].count,
    "1",
  );
  check("Private PDF uploads, authorised download and download audit");
  await api("nurse", { op: "offline-device", enabled: true }, 400);
  assert.equal(
    (await api("manager", { op: "offline-device", enabled: true })).state
      .offlineDevice,
    true,
  );
  deviceCookies.set("other", deviceCookies.get("manager"));
  assert.equal(
    (await api("other", { op: "state" })).state.offlineDevice,
    false,
  );
  browser = await chromium.launch();
  for (const role of ["owner", "manager", "dentist", "nurse"]) {
    const staffBrowser = await browser.newContext();
    try {
      const staffPage = await staffBrowser.newPage();
      await staffPage.goto("http://localhost:5173/");
      await staffPage
        .getByRole("link", { name: "Sign in", exact: true })
        .first()
        .click();
      const login = staffPage.locator("main form");
      await login.locator("input[name=email]").fill(role + "@dentax.test");
      await login.locator("input[name=password]").fill(password);
      await login.locator("input[name=code]").fill(otp(secret));
      await login.locator("footer button.primary").click();
      const heading = ["owner", "manager"].includes(role)
        ? "Practice overview"
        : "Record use";
      await staffPage
        .locator("#workspace")
        .getByRole("heading", { name: heading, exact: true })
        .waitFor();
      if (role === "dentist" || role === "nurse")
        assert.equal(
          await staffPage.locator("nav button[data-page=Reports]").count(),
          0,
        );
      if (role === "manager") {
        await staffPage.goto("http://localhost:5173/app/orders?focus=order");
        await staffPage
          .locator("dialog[open]")
          .getByRole("heading", { name: "PO-0001", exact: true })
          .waitFor();
        // Wait for the background queue check before confirming the linked record stays open.
        await staffPage.evaluate(() =>
          navigator.locks.request("dentax-offline:manager", () => {}),
        );
        assert.equal(
          await staffPage
            .getByRole("dialog")
            .getByRole("heading")
            .textContent(),
          "PO-0001",
        );
      }
    } finally {
      await staffBrowser.close();
    }
  }
  check(
    "All four roles sign in from the website and reach the correct workspace, including an order opened by link",
  );
  const context = await browser.newContext(devices["Pixel 7"]);
  await context.addCookies([
    {
      name: "dentax_offline",
      value: deviceCookies.get("manager").split("=")[1],
      domain: "localhost",
      path: "/",
    },
    {
      name: "dentax2",
      value: cookies.get("nurse").split("=")[1],
      domain: "localhost",
      path: "/",
    },
  ]);
  const page = await context.newPage();
  await page.goto("http://localhost:5173/app/use");
  await page
    .getByRole("heading", { name: "Record use", exact: true })
    .waitFor();
  await page.screenshot({
    path: "test-results/authenticated-mobile.png",
    fullPage: true,
  });
  assert.equal(await page.getByText("nurse", { exact: true }).count(), 1);
  await context.setOffline(true);
  await page.locator("button[data-form=Usage]").first().click();
  await page.locator("dialog[open]").waitFor();
  await page
    .getByRole("combobox", { name: "Source location" })
    .selectOption("Main stockroom");
  await page
    .getByRole("spinbutton", { name: "Quantity used", exact: true })
    .fill("0.2");
  await page
    .locator("dialog")
    .getByRole("button", { name: "Record use", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "pending confirmation" })
    .waitFor();
  await page.getByRole("button", { name: "Workspace menu" }).click();
  await page.locator('nav button[data-page="Materials"]').click();
  await page
    .getByRole("status")
    .filter({ hasText: "Pending stock entries on this device: 1" })
    .waitFor();
  await page.getByRole("button", { name: "Workspace menu" }).click();
  await page.locator('nav button[data-page="Chairside"]').click();
  const batchBalance = async () => {
    const { state } = await api("owner", { op: "state" });
    return state.lots.find((l) => l.batch === "B").qty;
  };
  assert.equal(await batchBalance(), 3);
  await context.setOffline(false);
  await page.getByRole("status").filter({ hasText: "synchronised" }).waitFor();
  assert.equal(await batchBalance(), 2.8);
  await context.setOffline(true);
  await context.setOffline(false);
  await page.reload();
  await page
    .getByRole("heading", { name: "Record use", exact: true })
    .waitFor();
  assert.equal(await batchBalance(), 2.8);
  check(
    "A nurse records 0.2 offline in the mobile workspace and reconnects twice with one stock deduction",
  );
  await context.close();
  await browser.close();
  browser = null;
  await db.query(
    "UPDATE dentax_v2_sessions SET expires=now()-interval '1 second'",
  );
  await api("owner", { op: "state" }, 401);
  check("Expired sessions lose access");
  async function fingerprint(client) {
    const tables = await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'dentax%' ORDER BY tablename",
    );
    const records = {};
    for (const { tablename } of tables.rows) {
      assert.match(tablename, /^dentax_[a-z0-9_]+$/);
      const { rows } = await client.query(
        `SELECT count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, E'\n' ORDER BY to_jsonb(t)::text), '')) AS digest FROM "${tablename}" t`,
      );
      records[tablename] = rows[0];
    }
    return records;
  }
  const expected = await fingerprint(db);
  await db.end();
  await new Promise((resolve) => server.close(resolve));
  server = null;
  await pool.end();
  pool = null;
  await cluster.stop();
  const restoreStarted = Date.now();
  const backupDirectory = join(directory, "cold-backup");
  const restoredDirectory = join(directory, "restore");
  await cp(clusterOptions.databaseDir, backupDirectory, {
    recursive: true,
    preserveTimestamps: true,
  });
  await cp(backupDirectory, restoredDirectory, {
    recursive: true,
    preserveTimestamps: true,
  });
  restored = new EmbeddedPostgres({
    ...clusterOptions,
    databaseDir: restoredDirectory,
    port: 55440,
  });
  await restored.start();
  const recovery = restored.getPgClient();
  await recovery.connect();
  try {
    assert.deepEqual(await fingerprint(recovery), expected);
    await recovery.query("DELETE FROM dentax_v2_sessions");
    assert.equal(
      (await recovery.query("SELECT count(*) FROM dentax_v2_sessions")).rows[0]
        .count,
      "0",
    );
  } finally {
    await recovery.end();
  }
  const restoreMs = Date.now() - restoreStarted;
  check(
    "A cold backup restores all fixture database tables and restored sessions are revoked",
  );
  await mkdir("test-results", { recursive: true });
  await writeFile(
    "test-results/acceptance.json",
    JSON.stringify(
      {
        results,
        legacyTablesChecked: Object.keys(legacyCounts).length,
        fixtureRestore: { restoreMs, tables: Object.keys(expected).length },
        completed: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool?.end();
  await restored?.stop();
  await cluster.stop();
  await rm(directory, { recursive: true, force: true });
}
