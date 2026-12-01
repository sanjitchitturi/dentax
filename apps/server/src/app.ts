import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  canPostDelivery,
  DomainError,
  hasCapability,
  listTaxPresetRows,
  normalizeGtin,
  type Capability,
  type Role,
} from "@dentax/domain";
import type { DatabaseSync } from "node:sqlite";
import {
  isInventoryRequest,
  serveInventory,
} from "@dentax/inventory/server/http.js";
import { civilDate } from "./clock.ts";
import {
  createGroup,
  joinGroup,
  leaveGroup,
  readGroup,
  requireGroupPeer,
} from "./group-service.ts";
import { countryChoices } from "./countries.ts";
import {
  clearSessionCookie,
  readSessionToken,
  sessionCookie,
} from "./cookies.ts";
import { openDatabase } from "./db.ts";
import { rejectForbiddenValue, rejectQueryKeys } from "./forbid.ts";
import { failResult, HttpError } from "./http-error.ts";
import { defaultDatabasePath, defaultWebRoot } from "./paths.ts";
import { serveWeb } from "./web-files.ts";
import {
  actorFrom,
  addTaxRate,
  applyUsStateRate,
  clearStaffLock,
  createPractice,
  createRole,
  createStaff,
  deleteSession,
  deleteStaff,
  editTaxRate,
  elevateOwner,
  listRoles,
  listStaff,
  listTaxRates,
  loadSession,
  lockSession,
  sessionView,
  signInWithPin,
  trustDevice,
  updatePractice,
  updateRole,
  updateStaff,
  type ActiveSession,
} from "./practice-service.ts";
import {
  catalogBody,
  catalogPatchBody,
  createPracticeBody,
  deliveryBody,
  dispenseBody,
  parseBody,
  passphraseBody,
  pinBody,
  practicePatchBody,
  invoiceBody,
  purchaseOrderBody,
  purchaseOrderPatchBody,
  purchaseReceiptBody,
  groupBody,
  groupJoinBody,
  quarantineBody,
  roleBody,
  rolePatchBody,
  roomBody,
  staffBody,
  staffPatchBody,
  supplierBody,
  supplierPatchBody,
  taxRateCreateBody,
  taxRatePatchBody,
  transferBody,
  trustBody,
  usStateBody,
  writeOffBody,
} from "./schemas.ts";
import type { StaffRecord } from "./records.ts";
import {
  createCatalogItem,
  createRoom,
  createSupplier,
  deleteCatalogItem,
  deleteRoom,
  deleteSupplier,
  exportPractice,
  getCatalog,
  getDelivery,
  getDispense,
  getLot,
  listAudit,
  listCatalog,
  listDeliveries,
  listDispenses,
  listLots,
  listRooms,
  listSuppliers,
  listWriteOffs,
  loadStarterMaterials,
  lowStockList,
  postDispense,
  postTransfer,
  quarantineLotCode,
  recallLots,
  receiveDelivery,
  undoPostedDispense,
  updateCatalogItem,
  updateRoom,
  updateSupplier,
  writeOffLot,
  type CatalogPatch,
  type DeliveryInput,
  type DispenseInput,
} from "./stock-service.ts";
import {
  acceptSupplierInvoice,
  createPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
  getSupplierInvoice,
  listPurchaseOrders,
  listSupplierInvoices,
  receivePurchaseOrder,
  recordSupplierInvoice,
  updatePurchaseOrder,
} from "./purchasing-service.ts";
export interface AppOptions {
  readonly db: DatabaseSync;
  readonly now?: () => Date;
}

interface RequestContext {
  readonly db: DatabaseSync;
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly body: unknown;
  readonly now: Date;
  readonly secure: boolean;
  readonly cors: Record<string, string>;
  readonly params: Record<string, string>;
  readonly session: ActiveSession | null;
}

type Handler = (ctx: RequestContext) => void;

interface Route {
  readonly method: string;
  readonly pattern: string;
  readonly handle: Handler;
}

export function createApp(
  options: AppOptions,
): (req: IncomingMessage, res: ServerResponse) => void {
  const now = options.now ?? (() => new Date());
  return (req, res) => {
    void handle(req, res, options.db, now).catch((error: unknown) => {
      if (res.headersSent) {
        return;
      }
      writeJson(
        res,
        500,
        {
          error: {
            code: "internal",
            message: "The request could not be completed.",
          },
        },
        corsFor(req),
      );
      const message = error instanceof Error ? error.message : "unknown error";
      process.stderr.write(`${message}\n`);
    });
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  db: DatabaseSync,
  now: () => Date,
): Promise<void> {
  const cors = corsFor(req);
  try {
    if (req.method === "OPTIONS") {
      writeJson(res, 204, null, {
        ...cors,
        "access-control-allow-headers": "content-type, idempotency-key",
        "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      });
      return;
    }
    const url = requestUrl(req);
    const path = normalizePath(url.pathname);
    rejectQueryKeys(url.searchParams.keys());
    const body = await readBody(req);
    rejectForbiddenValue(body);
    const current = now();
    const token = readSessionToken(headerValue(req.headers.cookie));
    const session = loadSession(db, token, current);
    if (process.env.VERCEL && session?.practice.code === "DENTAXCLIN")
      throw new HttpError(403, "sample", "Open the isolated sample at /demo.");
    const ctx: RequestContext = {
      db,
      req,
      res,
      url,
      body,
      now: current,
      secure: req.headers["x-forwarded-proto"] === "https",
      cors,
      params: {},
      session,
    };
    for (const route of routes) {
      if (route.method !== req.method) {
        continue;
      }
      const params = matchPattern(route.pattern, path);
      if (params === null) {
        continue;
      }
      route.handle({ ...ctx, params });
      return;
    }
    send(ctx, 404, {
      error: { code: "not_found", message: "That route was not found." },
    });
  } catch (error) {
    if (res.headersSent) {
      return;
    }
    if (error instanceof HttpError) {
      writeJson(
        res,
        error.status,
        {
          error: { code: error.code, message: error.message, ...error.details },
        },
        cors,
      );
      return;
    }
    if (error instanceof DomainError) {
      writeJson(
        res,
        400,
        { error: { code: error.code, message: error.message } },
        cors,
      );
      return;
    }
    const message = error instanceof Error ? error.message : "unknown error";
    process.stderr.write(`${message}\n`);
    writeJson(
      res,
      500,
      {
        error: {
          code: "internal",
          message: "The request could not be completed.",
        },
      },
      cors,
    );
  }
}

const routes: readonly Route[] = [
  { method: "GET", pattern: "/api/health", handle: health },
  { method: "GET", pattern: "/api/tax-presets", handle: taxPresets },
  { method: "POST", pattern: "/api/practices", handle: postPractice },
  { method: "POST", pattern: "/api/devices/trust", handle: postTrust },
  { method: "GET", pattern: "/api/session", handle: getSession },
  { method: "POST", pattern: "/api/session/pin", handle: postPin },
  { method: "POST", pattern: "/api/session/owner", handle: postOwner },
  { method: "POST", pattern: "/api/session/lock", handle: postLock },
  { method: "DELETE", pattern: "/api/session", handle: deleteCurrentSession },
  { method: "GET", pattern: "/api/practice", handle: getPractice },
  { method: "PATCH", pattern: "/api/practice", handle: patchPractice },
  { method: "GET", pattern: "/api/tax-rates", handle: getTaxRates },
  { method: "POST", pattern: "/api/tax-rates/us-state", handle: postUsState },
  { method: "POST", pattern: "/api/tax-rates", handle: postTaxRate },
  { method: "PATCH", pattern: "/api/tax-rates/:id", handle: patchTaxRate },
  { method: "GET", pattern: "/api/roles", handle: getRoles },
  { method: "POST", pattern: "/api/roles", handle: postRole },
  { method: "PATCH", pattern: "/api/roles/:id", handle: patchRole },
  { method: "GET", pattern: "/api/staff", handle: getStaff },
  { method: "POST", pattern: "/api/staff", handle: postStaff },
  {
    method: "POST",
    pattern: "/api/staff/:id/clear-lock",
    handle: postClearLock,
  },
  { method: "PATCH", pattern: "/api/staff/:id", handle: patchStaff },
  { method: "DELETE", pattern: "/api/staff/:id", handle: removeStaff },
  { method: "GET", pattern: "/api/rooms", handle: getRooms },
  { method: "POST", pattern: "/api/rooms", handle: postRoom },
  { method: "PATCH", pattern: "/api/rooms/:id", handle: patchRoom },
  { method: "DELETE", pattern: "/api/rooms/:id", handle: removeRoom },
  { method: "GET", pattern: "/api/suppliers", handle: getSuppliers },
  { method: "POST", pattern: "/api/suppliers", handle: postSupplier },
  { method: "PATCH", pattern: "/api/suppliers/:id", handle: patchSupplier },
  { method: "DELETE", pattern: "/api/suppliers/:id", handle: removeSupplier },
  { method: "GET", pattern: "/api/catalog", handle: getCatalogList },
  { method: "POST", pattern: "/api/catalog/starter", handle: postStarter },
  { method: "POST", pattern: "/api/catalog", handle: postCatalog },
  { method: "GET", pattern: "/api/catalog/:id", handle: getCatalogOne },
  { method: "PATCH", pattern: "/api/catalog/:id", handle: patchCatalog },
  { method: "DELETE", pattern: "/api/catalog/:id", handle: removeCatalog },
  { method: "GET", pattern: "/api/lots", handle: getLots },
  { method: "POST", pattern: "/api/lots/quarantine", handle: postQuarantine },
  { method: "GET", pattern: "/api/write-offs", handle: getWriteOffs },
  { method: "POST", pattern: "/api/lots/:id/write-off", handle: postWriteOff },
  { method: "GET", pattern: "/api/lots/:id", handle: getLotOne },
  { method: "POST", pattern: "/api/deliveries", handle: postDeliveryRoute },
  { method: "GET", pattern: "/api/deliveries", handle: getDeliveries },
  { method: "GET", pattern: "/api/deliveries/:id", handle: getDeliveryOne },
  { method: "POST", pattern: "/api/dispenses", handle: postDispenseRoute },
  { method: "GET", pattern: "/api/dispenses", handle: getDispenses },
  { method: "POST", pattern: "/api/dispenses/:id/undo", handle: postUndo },
  { method: "GET", pattern: "/api/dispenses/:id", handle: getDispenseOne },
  { method: "GET", pattern: "/api/recalls", handle: getRecall },
  { method: "GET", pattern: "/api/purchases/low-stock", handle: getLowStock },
  { method: "GET", pattern: "/api/purchase-orders", handle: getPurchaseOrders },
  {
    method: "POST",
    pattern: "/api/purchase-orders",
    handle: postPurchaseOrder,
  },
  {
    method: "GET",
    pattern: "/api/purchase-orders/:id",
    handle: getPurchaseOrderOne,
  },
  {
    method: "PATCH",
    pattern: "/api/purchase-orders/:id",
    handle: patchPurchaseOrder,
  },
  {
    method: "DELETE",
    pattern: "/api/purchase-orders/:id",
    handle: removePurchaseOrder,
  },
  {
    method: "POST",
    pattern: "/api/purchase-orders/:id/receive",
    handle: postPurchaseReceipt,
  },
  { method: "GET", pattern: "/api/invoices", handle: getInvoices },
  { method: "POST", pattern: "/api/invoices", handle: postInvoice },
  { method: "GET", pattern: "/api/invoices/:id", handle: getInvoiceOne },
  {
    method: "POST",
    pattern: "/api/invoices/:id/accept",
    handle: postAcceptInvoice,
  },
  { method: "GET", pattern: "/api/export", handle: getExport },
  { method: "GET", pattern: "/api/group", handle: getGroup },
  { method: "POST", pattern: "/api/groups", handle: postGroup },
  { method: "POST", pattern: "/api/groups/join", handle: postJoinGroup },
  { method: "DELETE", pattern: "/api/group", handle: deleteGroupMembership },
  {
    method: "GET",
    pattern: "/api/group/practices/:practiceId/rooms",
    handle: getGroupRooms,
  },
  { method: "POST", pattern: "/api/transfers", handle: postTransferRoute },
  { method: "GET", pattern: "/api/audit", handle: getAudit },
  { method: "POST", pattern: "/api/audit", handle: rejectAuditWrite },
  { method: "POST", pattern: "/api/audit/:id", handle: rejectAuditWrite },
  { method: "PUT", pattern: "/api/audit", handle: rejectAuditWrite },
  { method: "PUT", pattern: "/api/audit/:id", handle: rejectAuditWrite },
  { method: "PATCH", pattern: "/api/audit", handle: rejectAuditWrite },
  { method: "PATCH", pattern: "/api/audit/:id", handle: rejectAuditWrite },
  { method: "DELETE", pattern: "/api/audit", handle: rejectAuditWrite },
  { method: "DELETE", pattern: "/api/audit/:id", handle: rejectAuditWrite },
];

function health(ctx: RequestContext): void {
  send(ctx, 200, { ok: true });
}

function taxPresets(ctx: RequestContext): void {
  send(ctx, 200, { rows: listTaxPresetRows(), countries: countryChoices() });
}

function postPractice(ctx: RequestContext): void {
  if (process.env.VERCEL)
    throw new HttpError(
      403,
      "enrolment",
      "Use the hosted account enrolment page.",
    );
  const data = parseBody(createPracticeBody, ctx.body);
  const created = createPractice(
    ctx.db,
    {
      country: data.country,
      passphrase: data.passphrase,
      legalName: data.legalName ?? "",
      tradingName: data.tradingName ?? "",
      documentAddress: data.documentAddress ?? "",
      state: data.state ?? "",
      currency: data.currency?.toUpperCase(),
    },
    ctx.now,
  );
  send(
    ctx,
    201,
    { practice: created.practice, session: created.session },
    cookieHeader(created.token, ctx.secure),
  );
}

function postTrust(ctx: RequestContext): void {
  const data = parseBody(trustBody, ctx.body);
  if (process.env.VERCEL && data.code.toUpperCase() === "DENTAXCLIN")
    throw new HttpError(403, "sample", "Open the isolated sample at /demo.");
  const trusted = trustDevice(ctx.db, data.code, data.passphrase, ctx.now);
  send(
    ctx,
    200,
    { practice: trusted.practice, session: trusted.session },
    cookieHeader(trusted.token, ctx.secure),
  );
}

function getSession(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { session: sessionView(session) });
}

function postPin(ctx: RequestContext): void {
  const session = demandSession(ctx);
  const data = parseBody(pinBody, ctx.body);
  const signedIn = signInWithPin(
    ctx.db,
    session,
    data.staffId,
    data.pin,
    ctx.now,
  );
  send(
    ctx,
    200,
    { session: signedIn.session },
    cookieHeader(signedIn.token, ctx.secure),
  );
}

function postOwner(ctx: RequestContext): void {
  const session = demandSession(ctx);
  const data = parseBody(passphraseBody, ctx.body);
  const view = elevateOwner(ctx.db, session, data.passphrase, ctx.now);
  send(ctx, 200, { session: view });
}

function postLock(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { session: lockSession(ctx.db, session) });
}

function deleteCurrentSession(ctx: RequestContext): void {
  const session = demandSession(ctx);
  deleteSession(ctx.db, session);
  send(
    ctx,
    200,
    { ok: true },
    { "set-cookie": clearSessionCookie(ctx.secure) },
  );
}

function getPractice(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { practice: publicPractice(session) });
}

function patchPractice(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(practicePatchBody, ctx.body);
  const patch: {
    legalName?: string;
    tradingName?: string;
    documentAddress?: string;
    state?: string;
    country?: string;
    currency?: string;
    minorUnitExponent?: number;
    billToleranceMinor?: number;
  } = {};
  if (data.legalName !== undefined) patch.legalName = data.legalName;
  if (data.tradingName !== undefined) patch.tradingName = data.tradingName;
  if (data.documentAddress !== undefined)
    patch.documentAddress = data.documentAddress;
  if (data.state !== undefined) patch.state = data.state;
  if (data.country !== undefined) patch.country = data.country;
  if (data.currency !== undefined) patch.currency = data.currency.toUpperCase();
  if (data.minorUnitExponent !== undefined)
    patch.minorUnitExponent = data.minorUnitExponent;
  if (data.billToleranceMinor !== undefined)
    patch.billToleranceMinor = data.billToleranceMinor;
  const practice = updatePractice(ctx.db, session, patch, ctx.now);
  send(ctx, 200, { practice });
}

function getTaxRates(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { taxRates: listTaxRates(ctx.db, session.practice.id) });
}

function postTaxRate(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(taxRateCreateBody, ctx.body);
  const taxRates = addTaxRate(ctx.db, session, data, ctx.now);
  send(ctx, 201, { taxRates });
}

function patchTaxRate(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(taxRatePatchBody, ctx.body);
  const taxRates = editTaxRate(
    ctx.db,
    session,
    param(ctx, "id"),
    data.basisPoints,
    ctx.now,
  );
  send(ctx, 200, { taxRates });
}

function postUsState(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(usStateBody, ctx.body);
  send(ctx, 200, {
    taxRates: applyUsStateRate(ctx.db, session, data.basisPoints, ctx.now),
  });
}

function getRoles(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { roles: listRoles(ctx.db, session.practice.id) });
}

function postRole(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(roleBody, ctx.body);
  send(ctx, 201, { role: createRole(ctx.db, session, data, ctx.now) });
}

function patchRole(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(rolePatchBody, ctx.body);
  const patch: { label?: string; capabilities?: readonly string[] } = {};
  if (data.label !== undefined) patch.label = data.label;
  if (data.capabilities !== undefined) patch.capabilities = data.capabilities;
  send(ctx, 200, {
    role: updateRole(ctx.db, session, param(ctx, "id"), patch, ctx.now),
  });
}

function getStaff(ctx: RequestContext): void {
  const session = demandSession(ctx);
  send(ctx, 200, { staff: listStaff(ctx.db, session.practice.id) });
}

function postStaff(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(staffBody, ctx.body);
  send(ctx, 201, { staff: createStaff(ctx.db, session, data, ctx.now) });
}

function patchStaff(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(staffPatchBody, ctx.body);
  const patch: { label?: string; roleId?: string; pin?: string } = {};
  if (data.label !== undefined) patch.label = data.label;
  if (data.roleId !== undefined) patch.roleId = data.roleId;
  if (data.pin !== undefined) patch.pin = data.pin;
  send(ctx, 200, {
    staff: updateStaff(ctx.db, session, param(ctx, "id"), patch, ctx.now),
  });
}

function removeStaff(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  deleteStaff(ctx.db, session, param(ctx, "id"), ctx.now);
  send(ctx, 200, { ok: true });
}

function postClearLock(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  send(ctx, 200, {
    staff: clearStaffLock(ctx.db, session, param(ctx, "id"), ctx.now),
  });
}

function getRooms(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { rooms: listRooms(ctx.db, session.practice.id) });
}

function postRoom(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(roomBody, ctx.body);
  send(ctx, 201, {
    room: createRoom(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      data.name,
      ctx.now,
    ),
  });
}

function patchRoom(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(roomBody, ctx.body);
  send(ctx, 200, {
    room: updateRoom(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      param(ctx, "id"),
      data.name,
      ctx.now,
    ),
  });
}

function removeRoom(ctx: RequestContext): void {
  const session = demandStock(ctx);
  deleteRoom(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    ctx.now,
  );
  send(ctx, 200, { ok: true });
}

function getSuppliers(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { suppliers: listSuppliers(ctx.db, session.practice.id) });
}

function postSupplier(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(supplierBody, ctx.body);
  const defaultTaxCategory =
    data.defaultTaxCategory === undefined ? null : data.defaultTaxCategory;
  send(ctx, 201, {
    supplier: createSupplier(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      {
        name: data.name,
        currency: data.currency ?? session.practice.currency,
        defaultTaxCategory,
      },
      ctx.now,
    ),
  });
}

function patchSupplier(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(supplierPatchBody, ctx.body);
  const patch: {
    name?: string;
    currency?: string;
    defaultTaxCategory?: string | null;
  } = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.currency !== undefined) patch.currency = data.currency;
  if (data.defaultTaxCategory !== undefined)
    patch.defaultTaxCategory = data.defaultTaxCategory;
  send(ctx, 200, {
    supplier: updateSupplier(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      param(ctx, "id"),
      patch,
      ctx.now,
    ),
  });
}

function removeSupplier(ctx: RequestContext): void {
  const session = demandStock(ctx);
  deleteSupplier(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    ctx.now,
  );
  send(ctx, 200, { ok: true });
}

function getCatalogList(ctx: RequestContext): void {
  const session = demandView(ctx);
  const gtin = ctx.url.searchParams.get("gtin");
  const items = listCatalog(ctx.db, session.practice.id);
  if (gtin === null) {
    send(ctx, 200, { items });
    return;
  }
  const normalized = normalizeGtin(gtin);
  if (!normalized.ok) {
    throw failResult(normalized.code);
  }
  send(ctx, 200, {
    items: items.filter((item) => item.gtin === normalized.value),
  });
}

function postCatalog(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(catalogBody, ctx.body);
  const item = createCatalogItem(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    {
      name: data.name,
      packSize: data.packSize,
      clinicalUnit: data.clinicalUnit,
      taxCategory: data.taxCategory,
      materialClass: data.materialClass,
      gtin: data.gtin === undefined || data.gtin === "" ? null : data.gtin,
      reorderLevel: data.reorderLevel ?? 0,
      highRisk: data.highRisk ?? false,
    },
    ctx.now,
  );
  send(ctx, 201, { item });
}

function postStarter(ctx: RequestContext): void {
  const session = demandStock(ctx);
  send(ctx, 200, {
    items: loadStarterMaterials(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      ctx.now,
    ),
  });
}

function getCatalogOne(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, {
    item: getCatalog(ctx.db, session.practice.id, param(ctx, "id")),
  });
}

function patchCatalog(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(catalogPatchBody, ctx.body);
  const patch: CatalogPatch = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.packSize !== undefined) patch.packSize = data.packSize;
  if (data.clinicalUnit !== undefined) patch.clinicalUnit = data.clinicalUnit;
  if (data.taxCategory !== undefined) patch.taxCategory = data.taxCategory;
  if (data.materialClass !== undefined)
    patch.materialClass = data.materialClass;
  if (data.gtin !== undefined) patch.gtin = data.gtin === "" ? null : data.gtin;
  if (data.reorderLevel !== undefined) patch.reorderLevel = data.reorderLevel;
  if (data.highRisk !== undefined) patch.highRisk = data.highRisk;
  send(ctx, 200, {
    item: updateCatalogItem(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      param(ctx, "id"),
      patch,
      ctx.now,
    ),
  });
}

function removeCatalog(ctx: RequestContext): void {
  const session = demandStock(ctx);
  deleteCatalogItem(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    ctx.now,
  );
  send(ctx, 200, { ok: true });
}

function getLots(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, {
    lots: listLots(ctx.db, session.practice.id, asOfDate(ctx)),
  });
}

function getLotOne(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, {
    lot: getLot(ctx.db, session.practice.id, param(ctx, "id"), asOfDate(ctx)),
  });
}

function postDeliveryRoute(ctx: RequestContext): void {
  const session = demandSession(ctx);
  const staff = demandStaff(session);
  const data = parseBody(deliveryBody, ctx.body);
  const lines = data.lines.map((line) => ({
    catalogItemId: line.catalogItemId,
    buyPacks: line.buyPacks,
    lotCode: line.lotCode,
    expiryDate: line.expiryDate,
    packCostMinor: line.packCostMinor,
    slabBasisPoints: line.slabBasisPoints ?? null,
  }));
  const base = {
    roomId: data.roomId,
    printedBillMinor: data.printedBillMinor,
    supplierState: data.supplierState ?? null,
    lines,
  };
  const input: DeliveryInput =
    data.supplierId === undefined
      ? base
      : { ...base, supplierId: data.supplierId };
  const delivery = receiveDelivery(
    ctx.db,
    session.practice.id,
    staff.staff,
    staff.role,
    actorFrom(session),
    input,
    ctx.now,
  );
  send(ctx, 201, { delivery });
}

function getDeliveries(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { deliveries: listDeliveries(ctx.db, session.practice.id) });
}

function getDeliveryOne(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, {
    delivery: getDelivery(ctx.db, session.practice.id, param(ctx, "id")),
  });
}

function postDispenseRoute(ctx: RequestContext): void {
  const session = demandSession(ctx);
  const staff = demandStaff(session);
  const data = parseBody(dispenseBody, ctx.body);
  const input: DispenseInput = {
    catalogItemId: data.catalogItemId,
    roomId: data.roomId,
    quantityClinicalUnits: data.quantityClinicalUnits,
    asOfDate: data.asOfDate ?? null,
    witnessId: data.witnessId ?? null,
  };
  const result = postDispense(
    ctx.db,
    session.practice.id,
    staff.staff,
    staff.role,
    actorFrom(session),
    input,
    requiredIdempotency(ctx.req),
    ctx.now,
  );
  send(ctx, result.status, result.body);
}

function getDispenses(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { dispenses: listDispenses(ctx.db, session.practice.id) });
}

function getDispenseOne(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, {
    dispense: getDispense(ctx.db, session.practice.id, param(ctx, "id")),
  });
}

function postUndo(ctx: RequestContext): void {
  const session = demandSession(ctx);
  const staff = demandStaff(session);
  const dispense = undoPostedDispense(
    ctx.db,
    session.practice.id,
    param(ctx, "id"),
    staff.role,
    actorFrom(session),
    ctx.now,
  );
  send(ctx, 200, { dispense });
}

function getRecall(ctx: RequestContext): void {
  const session = demandView(ctx);
  const lotCode = ctx.url.searchParams.get("lotCode");
  if (lotCode === null || lotCode.trim() === "") {
    throw new HttpError(400, "invalid_body", "Enter a lot code.");
  }
  send(ctx, 200, { recall: recallLots(ctx.db, session.practice.id, lotCode) });
}

function postQuarantine(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(quarantineBody, ctx.body);
  send(
    ctx,
    200,
    quarantineLotCode(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      data.lotCode,
      ctx.now,
    ),
  );
}

function getWriteOffs(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { writeOffs: listWriteOffs(ctx.db, session.practice.id) });
}

function postWriteOff(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(writeOffBody, ctx.body);
  const writeOff = writeOffLot(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    data.quantityClinicalUnits,
    data.reason,
    ctx.now,
  );
  send(ctx, 201, { writeOff });
}

function getLowStock(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  send(ctx, 200, { items: lowStockList(ctx.db, session.practice.id, ctx.now) });
}

function getPurchaseOrders(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  send(ctx, 200, {
    purchaseOrders: listPurchaseOrders(ctx.db, session.practice.id),
  });
}

function postPurchaseOrder(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  const data = parseBody(purchaseOrderBody, ctx.body);
  const purchaseOrder = createPurchaseOrder(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    data,
    ctx.now,
  );
  send(ctx, 201, { purchaseOrder });
}

function getPurchaseOrderOne(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  send(ctx, 200, {
    purchaseOrder: getPurchaseOrder(
      ctx.db,
      session.practice.id,
      param(ctx, "id"),
    ),
  });
}

function patchPurchaseOrder(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  const data = parseBody(purchaseOrderPatchBody, ctx.body);
  const purchaseOrder = updatePurchaseOrder(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    data.lines,
    ctx.now,
  );
  send(ctx, 200, { purchaseOrder });
}

function removePurchaseOrder(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  deletePurchaseOrder(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    ctx.now,
  );
  send(ctx, 200, { ok: true });
}

function postPurchaseReceipt(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  const staff = demandStaff(session);
  if (!canPostDelivery(staff.role)) {
    throw new HttpError(
      403,
      "receipt_forbidden",
      "This role cannot post a delivery.",
    );
  }
  const data = parseBody(purchaseReceiptBody, ctx.body);
  const received = receivePurchaseOrder(
    ctx.db,
    session.practice.id,
    staff.staff,
    staff.role,
    actorFrom(session),
    param(ctx, "id"),
    {
      roomId: data.roomId,
      printedBillMinor: data.printedBillMinor,
      supplierState: data.supplierState ?? null,
      lines: data.lines.map((line) => ({
        lineId: line.lineId,
        buyPacks: line.buyPacks,
        lotCode: line.lotCode,
        expiryDate: line.expiryDate,
        packCostMinor: line.packCostMinor,
        slabBasisPoints: line.slabBasisPoints ?? null,
      })),
    },
    ctx.now,
  );
  send(ctx, 201, received);
}

function getInvoices(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  send(ctx, 200, {
    invoices: listSupplierInvoices(ctx.db, session.practice.id),
  });
}

function postInvoice(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  const data = parseBody(invoiceBody, ctx.body);
  const invoice = recordSupplierInvoice(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    data,
    ctx.now,
  );
  send(ctx, 201, { invoice });
}

function getInvoiceOne(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  send(ctx, 200, {
    invoice: getSupplierInvoice(ctx.db, session.practice.id, param(ctx, "id")),
  });
}

function postAcceptInvoice(ctx: RequestContext): void {
  const session = demandPurchase(ctx);
  const invoice = acceptSupplierInvoice(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    param(ctx, "id"),
    ctx.now,
  );
  send(ctx, 200, { invoice });
}

function getGroup(ctx: RequestContext): void {
  const session =
    ctx.session?.owner === true ? demandSession(ctx) : demandView(ctx);
  send(ctx, 200, {
    group: readGroup(ctx.db, session.practice.id, session.owner),
  });
}

function postGroup(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(groupBody, ctx.body);
  send(ctx, 201, {
    group: createGroup(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      data.name,
      ctx.now,
    ),
  });
}

function postJoinGroup(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const data = parseBody(groupJoinBody, ctx.body);
  send(ctx, 200, {
    group: joinGroup(
      ctx.db,
      session.practice.id,
      actorFrom(session),
      data.code,
      ctx.now,
    ),
  });
}

function deleteGroupMembership(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  leaveGroup(ctx.db, session.practice.id, actorFrom(session), ctx.now);
  send(ctx, 200, { ok: true });
}

function getGroupRooms(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const practiceId = param(ctx, "practiceId");
  requireGroupPeer(ctx.db, session.practice.id, practiceId);
  send(ctx, 200, { rooms: listRooms(ctx.db, practiceId) });
}

function postTransferRoute(ctx: RequestContext): void {
  const session = demandStock(ctx);
  const data = parseBody(transferBody, ctx.body);
  const transfer = postTransfer(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    {
      lotId: data.lotId,
      quantityClinicalUnits: data.quantityClinicalUnits,
      destinationRoomId: data.destinationRoomId,
      destinationPracticeId: data.destinationPracticeId ?? null,
    },
    ctx.now,
  );
  send(ctx, 201, { transfer });
}

function getExport(ctx: RequestContext): void {
  const session = demandOwner(ctx);
  const file = exportPractice(
    ctx.db,
    session.practice.id,
    actorFrom(session),
    ctx.now,
  );
  send(ctx, 200, {
    ...file,
    purchaseOrders: listPurchaseOrders(ctx.db, session.practice.id),
    invoices: listSupplierInvoices(ctx.db, session.practice.id),
  });
}

function getAudit(ctx: RequestContext): void {
  const session = demandView(ctx);
  send(ctx, 200, { events: listAudit(ctx.db, session.practice.id) });
}

function rejectAuditWrite(_ctx: RequestContext): void {
  throw new HttpError(
    405,
    "audit_append_only",
    "Audit rows cannot be changed.",
  );
}

function publicPractice(session: ActiveSession) {
  return {
    id: session.practice.id,
    code: session.practice.code,
    country: session.practice.country,
    currency: session.practice.currency,
    minorUnitExponent: session.practice.minorUnitExponent,
    billToleranceMinor: session.practice.billToleranceMinor,
    legalName: session.practice.legalName,
    tradingName: session.practice.tradingName,
    documentAddress: session.practice.documentAddress,
    state: session.practice.state,
  };
}

function demandSession(ctx: RequestContext): ActiveSession {
  if (ctx.session === null) {
    throw new HttpError(401, "unauthenticated", "Sign in is required.");
  }
  return ctx.session;
}

function demandOwner(ctx: RequestContext): ActiveSession {
  const session = demandSession(ctx);
  if (!session.owner) {
    throw new HttpError(
      403,
      "owner_required",
      "The owner passphrase is required again.",
    );
  }
  return session;
}

function demandStaff(session: ActiveSession): {
  staff: StaffRecord;
  role: Role;
} {
  if (session.staff === null || session.role === null) {
    throw new HttpError(
      403,
      "staff_required",
      "Choose a staff chip and PIN first.",
    );
  }
  return { staff: session.staff, role: session.role };
}

function demandCapability(
  ctx: RequestContext,
  capability: Capability,
): ActiveSession {
  const session = demandSession(ctx);
  if (session.owner && session.staff === null) {
    return session;
  }
  const staff = demandStaff(session);
  if (!hasCapability(staff.role, capability)) {
    throw new HttpError(403, "forbidden", "This role cannot do that.");
  }
  return session;
}

function demandView(ctx: RequestContext): ActiveSession {
  return demandCapability(ctx, "stock.view");
}

function demandStock(ctx: RequestContext): ActiveSession {
  return demandCapability(ctx, "stock.manage");
}

function demandPurchase(ctx: RequestContext): ActiveSession {
  return demandCapability(ctx, "purchase.list");
}

function param(ctx: RequestContext, name: string): string {
  const value = ctx.params[name];
  if (value === undefined || value.trim() === "") {
    throw new HttpError(404, "not_found", "That record was not found.");
  }
  return value;
}

function asOfDate(ctx: RequestContext): string {
  const value = ctx.url.searchParams.get("asOf");
  if (value === null) {
    return civilDate(ctx.now);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, "invalid_body", "Use a YYYY-MM-DD date.");
  }
  return value;
}

function requiredIdempotency(req: IncomingMessage): string {
  const key = headerValue(req.headers["idempotency-key"]);
  if (key === undefined || !/^[\x21-\x7E]{8,200}$/.test(key)) {
    throw new HttpError(
      400,
      "idempotency_key_required",
      "Dispense requires an Idempotency-Key header.",
    );
  }
  return key;
}

function cookieHeader(token: string, secure: boolean): Record<string, string> {
  return { "set-cookie": sessionCookie(token, secure) };
}

function send(
  ctx: RequestContext,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  writeJson(ctx.res, status, body, { ...ctx.cors, ...extra });
}

function writeJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string>,
): void {
  const responseHeaders: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  };
  if (status === 204) {
    delete responseHeaders["content-type"];
    res.writeHead(status, responseHeaders);
    res.end();
    return;
  }
  res.writeHead(status, responseHeaders);
  res.end(JSON.stringify(body));
}

function corsFor(req: IncomingMessage): Record<string, string> {
  const origin = headerValue(req.headers.origin);
  if (origin === undefined || !isLocalOrigin(origin)) {
    return {};
  }
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}

function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function requestUrl(req: IncomingMessage): URL {
  const host = headerValue(req.headers.host) ?? "127.0.0.1";
  return new URL(req.url ?? "/", `http://${host}`);
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path;
}

function matchPattern(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const expected = pattern.split("/");
  const actual = path.split("/");
  if (expected.length !== actual.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const want = expected[index];
    const got = actual[index];
    if (want === undefined || got === undefined) {
      return null;
    }
    if (want.startsWith(":")) {
      if (got === "") {
        return null;
      }
      try {
        params[want.slice(1)] = decodeURIComponent(got);
      } catch {
        return null;
      }
    } else if (want !== got) {
      return null;
    }
  }
  return params;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_048_576) {
      throw new HttpError(413, "body_too_large", "Request body is too large.");
    }
    chunks.push(buffer);
  }
  if (size === 0) {
    return undefined;
  }
  const payload = Buffer.concat(chunks).toString("utf8");
  if (payload.trim() === "") {
    return undefined;
  }
  const contentType = headerValue(req.headers["content-type"]);
  if (
    contentType !== undefined &&
    !contentType.toLowerCase().startsWith("application/json")
  ) {
    throw new HttpError(415, "unsupported_media", "Request body must be JSON.");
  }
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be JSON.");
  }
}

export function startServer(
  dbPath = process.env.DENTAX_DB ?? defaultDatabasePath,
): void {
  const db = openDatabase(dbPath);
  const portValue = process.env.PORT;
  const parsedPort = portValue === undefined ? 8787 : Number(portValue);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536
      ? parsedPort
      : 8787;
  const host = process.env.HOST ?? "127.0.0.1";
  const webRoot = process.env.DENTAX_WEB ?? defaultWebRoot;
  const app = createApp({ db });
  const server = createServer((req, res) => {
    if (isInventoryRequest(req)) {
      void serveInventory(req, res).catch(() => {
        if (!res.headersSent)
          res.writeHead(503, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: "The practice service is unavailable." }),
        );
      });
      return;
    }
    if (serveWeb(req, res, webRoot)) return;
    app(req, res);
  });
  server.listen(port, host, () => {
    process.stdout.write(`database ${dbPath}\n`);
    process.stdout.write(`listening on http://${host}:${String(port)}\n`);
  });
}
