import { randomUUID } from "node:crypto";
import {
  listTaxPresetRows,
  replaceBasisPoints,
  roles,
  supplyUsStateRate,
  type Capability,
  type Role,
  type TaxComponentCode,
  type TaxPresetRow,
} from "@dentax/domain";
import type { DatabaseSync } from "node:sqlite";
import {
  OWNER_ELEVATION_MS,
  PIN_ATTEMPT_LIMIT,
  SESSION_MS,
  addMs,
  instant,
  isAfterInstant,
} from "./clock.ts";
import {
  canonicalCountry,
  defaultBillTolerance,
  resolveCurrency,
} from "./countries.ts";
import {
  hashSessionToken,
  newSessionToken,
  type SessionToken,
} from "./cookies.ts";
import { appendAudit, sqlAll, sqlGet, sqlRun, withTransaction } from "./db.ts";
import { finish } from "./guard.ts";
import { HttpError } from "./http-error.ts";
import {
  parsePractice,
  parseRole,
  parseStaff,
  parseTax,
  toPublicPractice,
  toStaffPublic,
  type PracticePublic,
  type PracticeRecord,
  type StaffPublic,
  type StaffRecord,
} from "./records.ts";
import { practiceCode, text, textOrNull } from "./rows.ts";
import { isCapability, isMaterialCategory } from "./schemas.ts";
import {
  DUMMY_PASSPHRASE_HASH,
  DUMMY_PIN_HASH,
  hashPassphrase,
  hashPin,
  verifySecret,
} from "./secrets.ts";

export interface ActiveSession {
  readonly tokenHash: string;
  readonly practice: PracticeRecord;
  readonly deviceId: string;
  readonly staff: StaffRecord | null;
  readonly role: Role | null;
  readonly owner: boolean;
}

export interface SessionView {
  readonly deviceTrusted: true;
  readonly owner: boolean;
  readonly staff: StaffPublic | null;
  readonly practice: Pick<
    PracticePublic,
    "id" | "code" | "country" | "currency"
  >;
}

export interface Actor {
  readonly staffId: string | null;
  readonly staffLabel: string;
  readonly roleLabel: string;
}

const STAFF_SQL = `SELECT staff.id, staff.practice_id, staff.label, staff.role_id, staff.pin_hash,
  staff.failed_attempts, staff.locked, staff.created_at, roles.label AS role_label
  FROM staff
  JOIN roles ON roles.practice_id = staff.practice_id AND roles.id = staff.role_id`;

export function loadSession(
  db: DatabaseSync,
  rawToken: string | null,
  now: Date,
): ActiveSession | null {
  if (rawToken === null) {
    return null;
  }
  const tokenHash = hashSessionToken(rawToken);
  const row = sqlGet(
    db,
    `SELECT token_hash, practice_id, device_id, staff_id, owner_until, expires_at FROM sessions WHERE token_hash = ?`,
    [tokenHash],
  );
  if (row === undefined) {
    return null;
  }
  if (!isAfterInstant(text(row, "expires_at"), now)) {
    sqlRun(db, `DELETE FROM sessions WHERE token_hash = ?`, [tokenHash]);
    return null;
  }
  const practice = findPractice(db, text(row, "practice_id"));
  if (practice === undefined) {
    return null;
  }
  const staffId = textOrNull(row, "staff_id");
  let staff: StaffRecord | null = null;
  let role: Role | null = null;
  if (staffId !== null) {
    const found = findStaff(db, practice.id, staffId);
    if (found === undefined) {
      sqlRun(
        db,
        `UPDATE sessions SET staff_id = NULL, owner_until = NULL WHERE token_hash = ?`,
        [tokenHash],
      );
    } else {
      staff = found;
      role = findRole(db, practice.id, found.roleId) ?? null;
    }
  }
  const ownerUntil = textOrNull(row, "owner_until");
  return {
    tokenHash,
    practice,
    deviceId: text(row, "device_id"),
    staff,
    role,
    owner: ownerUntil !== null && isAfterInstant(ownerUntil, now),
  };
}

export function sessionView(session: ActiveSession): SessionView {
  return {
    deviceTrusted: true,
    owner: session.owner,
    staff: session.staff === null ? null : toStaffPublic(session.staff),
    practice: {
      id: session.practice.id,
      code: session.practice.code,
      country: session.practice.country,
      currency: session.practice.currency,
    },
  };
}

export function actorFrom(session: ActiveSession): Actor {
  if (session.staff !== null && session.role !== null) {
    return {
      staffId: session.staff.id,
      staffLabel: session.staff.label,
      roleLabel: session.role.label,
    };
  }
  return { staffId: null, staffLabel: "Owner", roleLabel: "Owner" };
}

export function createPractice(
  db: DatabaseSync,
  input: {
    country: string;
    passphrase: string;
    legalName: string;
    tradingName: string;
    documentAddress: string;
    state: string;
    currency: string | undefined;
  },
  now: Date,
): { token: string; practice: PracticePublic; session: SessionView } {
  const country = assertCountry(input.country);
  const money = currencyOrThrow(country, input.currency);
  const passphraseHash = hashPassphrase(input.passphrase.trim());
  return finish(() => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = practiceCode();
      try {
        const practiceId = randomUUID();
        const token = withTransaction(db, () => {
          sqlRun(
            db,
            `INSERT INTO practices (
              id, code, country, currency, minor_unit_exponent, bill_tolerance_minor,
              legal_name, trading_name, document_address, region_state, passphrase_hash, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              practiceId,
              code,
              country,
              money.currency,
              money.exponent,
              defaultBillTolerance(money.exponent),
              input.legalName,
              input.tradingName,
              input.documentAddress,
              input.state,
              passphraseHash,
              instant(now),
            ],
          );
          insertPresetRates(db, practiceId, country);
          insertTemplateRoles(db, practiceId);
          const created = insertDeviceSession(db, practiceId, now, true);
          appendAudit(db, {
            practiceId,
            at: instant(now),
            staffId: null,
            staffLabel: "Owner",
            roleLabel: "Owner",
            roomId: null,
            action: "practice.created",
            detail: { country, currency: money.currency },
          });
          return created;
        });
        const session = requireSession(db, token.hash, now);
        return {
          token: token.raw,
          practice: toPublicPractice(session.practice),
          session: sessionView(session),
        };
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : "";
        if (
          message.includes("UNIQUE constraint failed: practices.code") &&
          attempt < 4
        ) {
          continue;
        }
        throw error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Could not create a practice.");
  });
}

export function trustDevice(
  db: DatabaseSync,
  code: string,
  passphrase: string,
  now: Date,
): { token: string; practice: PracticePublic; session: SessionView } {
  const practice = findPracticeByCode(db, normalizePracticeCode(code));
  const accepted = verifySecret(
    passphrase.trim(),
    practice?.passphraseHash ?? DUMMY_PASSPHRASE_HASH,
  );
  if (practice === undefined || !accepted) {
    throw new HttpError(
      401,
      "bad_passphrase",
      "Practice code or passphrase was not accepted.",
    );
  }
  return finish(() => {
    const token = withTransaction(db, () => {
      const created = insertDeviceSession(db, practice.id, now, false);
      appendAudit(db, {
        practiceId: practice.id,
        at: instant(now),
        staffId: null,
        staffLabel: "Owner",
        roleLabel: "Owner",
        roomId: null,
        action: "device.trusted",
        detail: {},
      });
      return created;
    });
    const session = requireSession(db, token.hash, now);
    return {
      token: token.raw,
      practice: toPublicPractice(practice),
      session: sessionView(session),
    };
  });
}

export function signInWithPin(
  db: DatabaseSync,
  session: ActiveSession,
  staffId: string,
  pin: string,
  now: Date,
): { token: string; session: SessionView } {
  const outcome = finish(() =>
    withTransaction(db, () => {
      const staff = findStaff(db, session.practice.id, staffId);
      if (staff === undefined) {
        verifySecret(pin, DUMMY_PIN_HASH);
        return { kind: "bad_pin" as const, attemptsRemaining: null };
      }
      if (staff.locked) {
        verifySecret(pin, staff.pinHash);
        return { kind: "locked" as const };
      }
      if (!verifySecret(pin, staff.pinHash)) {
        const attempts = staff.failedAttempts + 1;
        const locked = attempts >= PIN_ATTEMPT_LIMIT;
        sqlRun(
          db,
          `UPDATE staff SET failed_attempts = ?, locked = ? WHERE id = ? AND practice_id = ?`,
          [attempts, locked ? 1 : 0, staff.id, session.practice.id],
        );
        appendAudit(db, {
          practiceId: session.practice.id,
          at: instant(now),
          staffId: staff.id,
          staffLabel: staff.label,
          roleLabel: staff.roleLabel,
          roomId: null,
          action: "staff.pin_failed",
          detail: { attempts, locked },
        });
        if (locked) {
          return { kind: "locked" as const };
        }
        return {
          kind: "bad_pin" as const,
          attemptsRemaining: PIN_ATTEMPT_LIMIT - attempts,
        };
      }
      sqlRun(
        db,
        `UPDATE staff SET failed_attempts = 0 WHERE id = ? AND practice_id = ?`,
        [staff.id, session.practice.id],
      );
      const token = rotateSession(db, session, staff.id, now);
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        staffId: staff.id,
        staffLabel: staff.label,
        roleLabel: staff.roleLabel,
        roomId: null,
        action: "staff.signed_in",
        detail: {},
      });
      const signedIn: ActiveSession = {
        tokenHash: token.hash,
        practice: session.practice,
        deviceId: session.deviceId,
        staff: { ...staff, failedAttempts: 0, locked: false },
        role: findRole(db, session.practice.id, staff.roleId) ?? null,
        owner: false,
      };
      return {
        kind: "ok" as const,
        token: token.raw,
        session: sessionView(signedIn),
      };
    }),
  );
  if (outcome.kind === "ok") {
    return { token: outcome.token, session: outcome.session };
  }
  if (outcome.kind === "locked") {
    throw new HttpError(
      423,
      "pin_locked",
      "This staff chip is locked until the owner clears it.",
    );
  }
  if (outcome.attemptsRemaining === null) {
    throw new HttpError(401, "bad_pin", "PIN was not accepted.");
  }
  return throwPin(outcome.attemptsRemaining);
}

export function elevateOwner(
  db: DatabaseSync,
  session: ActiveSession,
  passphrase: string,
  now: Date,
): SessionView {
  if (!verifySecret(passphrase.trim(), session.practice.passphraseHash)) {
    throw new HttpError(
      401,
      "bad_passphrase",
      "Practice code or passphrase was not accepted.",
    );
  }
  return finish(() =>
    withTransaction(db, () => {
      sqlRun(
        db,
        `UPDATE sessions SET owner_until = ? WHERE token_hash = ? AND practice_id = ?`,
        [
          addMs(now, OWNER_ELEVATION_MS),
          session.tokenHash,
          session.practice.id,
        ],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "owner.elevated",
        detail: {},
      });
      return sessionView({ ...session, owner: true });
    }),
  );
}

export function lockSession(
  db: DatabaseSync,
  session: ActiveSession,
): SessionView {
  sqlRun(
    db,
    `UPDATE sessions SET staff_id = NULL, owner_until = NULL WHERE token_hash = ? AND practice_id = ?`,
    [session.tokenHash, session.practice.id],
  );
  return sessionView({ ...session, staff: null, role: null, owner: false });
}

export function deleteSession(db: DatabaseSync, session: ActiveSession): void {
  sqlRun(db, `DELETE FROM sessions WHERE token_hash = ? AND practice_id = ?`, [
    session.tokenHash,
    session.practice.id,
  ]);
}

export function updatePractice(
  db: DatabaseSync,
  session: ActiveSession,
  patch: {
    legalName?: string;
    tradingName?: string;
    documentAddress?: string;
    state?: string;
    country?: string;
    currency?: string;
    minorUnitExponent?: number;
    billToleranceMinor?: number;
  },
  now: Date,
): PracticePublic {
  return finish(() =>
    withTransaction(db, () => {
      const practice = session.practice;
      const country =
        patch.country === undefined
          ? practice.country
          : assertCountry(patch.country);
      const countryChanged = country !== practice.country;
      let currency = practice.currency;
      let exponent = practice.minorUnitExponent;
      if (countryChanged && patch.currency === undefined) {
        const resolved = currencyOrThrow(country, undefined);
        currency = resolved.currency;
        if (patch.minorUnitExponent === undefined) {
          exponent = resolved.exponent;
        }
      }
      if (patch.currency !== undefined) {
        const resolved = currencyOrThrow(country, patch.currency);
        currency = resolved.currency;
      }
      if (patch.minorUnitExponent !== undefined) {
        exponent = patch.minorUnitExponent;
      }
      const legalName = patch.legalName ?? practice.legalName;
      const tradingName = patch.tradingName ?? practice.tradingName;
      const documentAddress = patch.documentAddress ?? practice.documentAddress;
      const state = patch.state ?? practice.state;
      const tolerance = patch.billToleranceMinor ?? practice.billToleranceMinor;
      sqlRun(
        db,
        `UPDATE practices SET country = ?, currency = ?, minor_unit_exponent = ?, bill_tolerance_minor = ?,
          legal_name = ?, trading_name = ?, document_address = ?, region_state = ? WHERE id = ?`,
        [
          country,
          currency,
          exponent,
          tolerance,
          legalName,
          tradingName,
          documentAddress,
          state,
          practice.id,
        ],
      );
      if (countryChanged) {
        sqlRun(db, `DELETE FROM tax_rates WHERE practice_id = ?`, [
          practice.id,
        ]);
        insertPresetRates(db, practice.id, country);
      }
      appendAudit(db, {
        practiceId: practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "practice.updated",
        detail: { country, currency },
      });
      const updated = findPractice(db, practice.id);
      if (updated === undefined) {
        throw new HttpError(500, "bad_row", "Practice row was not found.");
      }
      return toPublicPractice(updated);
    }),
  );
}

export function listTaxRates(
  db: DatabaseSync,
  practiceId: string,
): TaxPresetRow[] {
  return loadTaxRows(db, practiceId);
}

export function editTaxRate(
  db: DatabaseSync,
  session: ActiveSession,
  rateId: string,
  basisPoints: number,
  now: Date,
): TaxPresetRow[] {
  return finish(() =>
    withTransaction(db, () => {
      const next = replaceBasisPoints(
        loadTaxRows(db, session.practice.id),
        rateId,
        basisPoints,
      );
      saveTaxRows(db, session.practice.id, next);
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "tax.updated",
        detail: { rateId, basisPoints },
      });
      return next;
    }),
  );
}

export function addTaxRate(
  db: DatabaseSync,
  session: ActiveSession,
  input: {
    category: string;
    label: string;
    basisPoints: number;
    component: string;
  },
  now: Date,
): TaxPresetRow[] {
  return finish(() =>
    withTransaction(db, () => {
      const category = assertCategory(input.category);
      const component = assertComponent(input.component);
      const existing = loadTaxRows(db, session.practice.id);
      if (existing.some((row) => row.category === category)) {
        throw new HttpError(
          409,
          "duplicate",
          "That tax category already has a rate.",
        );
      }
      const id = `${session.practice.country}-${category}`;
      sqlRun(
        db,
        `INSERT INTO tax_rates (practice_id, id, country, category, label, basis_points, component)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          session.practice.id,
          id,
          session.practice.country,
          category,
          input.label,
          input.basisPoints,
          component,
        ],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "tax.created",
        detail: { rateId: id, basisPoints: input.basisPoints },
      });
      return loadTaxRows(db, session.practice.id);
    }),
  );
}

export function applyUsStateRate(
  db: DatabaseSync,
  session: ActiveSession,
  basisPoints: number,
  now: Date,
): TaxPresetRow[] {
  return finish(() =>
    withTransaction(db, () => {
      const next = supplyUsStateRate(
        loadTaxRows(db, session.practice.id),
        basisPoints,
      );
      saveTaxRows(db, session.practice.id, next);
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "tax.updated",
        detail: { country: "US", basisPoints },
      });
      return next;
    }),
  );
}

export function listRoles(db: DatabaseSync, practiceId: string): Role[] {
  return sqlAll(
    db,
    `SELECT id, label, capabilities_json FROM roles WHERE practice_id = ? ORDER BY id`,
    [practiceId],
  ).map(parseRole);
}

export function createRole(
  db: DatabaseSync,
  session: ActiveSession,
  input: { label: string; capabilities: readonly string[] },
  now: Date,
): Role {
  const capabilities = asCapabilities(input.capabilities);
  return finish(() =>
    withTransaction(db, () => {
      const id = `custom-${randomUUID()}`;
      sqlRun(
        db,
        `INSERT INTO roles (practice_id, id, label, capabilities_json) VALUES (?, ?, ?, ?)`,
        [session.practice.id, id, input.label, JSON.stringify(capabilities)],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "role.created",
        detail: { roleId: id },
      });
      const role = findRole(db, session.practice.id, id);
      if (role === undefined) {
        throw new HttpError(500, "bad_row", "Role row was not found.");
      }
      return role;
    }),
  );
}

export function updateRole(
  db: DatabaseSync,
  session: ActiveSession,
  roleId: string,
  patch: { label?: string; capabilities?: readonly string[] },
  now: Date,
): Role {
  const capabilities =
    patch.capabilities === undefined
      ? undefined
      : asCapabilities(patch.capabilities);
  return finish(() =>
    withTransaction(db, () => {
      const current = findRole(db, session.practice.id, roleId);
      if (current === undefined) {
        throw new HttpError(404, "not_found", "That role was not found.");
      }
      const label = patch.label ?? current.label;
      const nextCapabilities = capabilities ?? current.capabilities;
      sqlRun(
        db,
        `UPDATE roles SET label = ?, capabilities_json = ? WHERE practice_id = ? AND id = ?`,
        [label, JSON.stringify(nextCapabilities), session.practice.id, roleId],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "role.updated",
        detail: { roleId },
      });
      const role = findRole(db, session.practice.id, roleId);
      if (role === undefined) {
        throw new HttpError(500, "bad_row", "Role row was not found.");
      }
      return role;
    }),
  );
}

export function listStaff(db: DatabaseSync, practiceId: string): StaffPublic[] {
  return sqlAll(
    db,
    `${STAFF_SQL} WHERE staff.practice_id = ? ORDER BY staff.label`,
    [practiceId],
  ).map((row) => toStaffPublic(parseStaff(row)));
}

export function createStaff(
  db: DatabaseSync,
  session: ActiveSession,
  input: { label: string; roleId: string; pin: string },
  now: Date,
): StaffPublic {
  const pinHash = hashPin(input.pin);
  return finish(() =>
    withTransaction(db, () => {
      if (findRole(db, session.practice.id, input.roleId) === undefined) {
        throw new HttpError(
          400,
          "unknown_role",
          "That role is not in this practice.",
        );
      }
      const id = randomUUID();
      sqlRun(
        db,
        `INSERT INTO staff (id, practice_id, label, role_id, pin_hash, failed_attempts, locked, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
        [
          id,
          session.practice.id,
          input.label,
          input.roleId,
          pinHash,
          instant(now),
        ],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "staff.created",
        detail: { staffId: id, roleId: input.roleId },
      });
      const staff = findStaff(db, session.practice.id, id);
      if (staff === undefined) {
        throw new HttpError(500, "bad_row", "Staff row was not found.");
      }
      return toStaffPublic(staff);
    }),
  );
}

export function updateStaff(
  db: DatabaseSync,
  session: ActiveSession,
  staffId: string,
  patch: { label?: string; roleId?: string; pin?: string },
  now: Date,
): StaffPublic {
  const pinHash = patch.pin === undefined ? undefined : hashPin(patch.pin);
  return finish(() =>
    withTransaction(db, () => {
      const current = findStaff(db, session.practice.id, staffId);
      if (current === undefined) {
        throw new HttpError(404, "not_found", "That staff chip was not found.");
      }
      if (
        patch.roleId !== undefined &&
        findRole(db, session.practice.id, patch.roleId) === undefined
      ) {
        throw new HttpError(
          400,
          "unknown_role",
          "That role is not in this practice.",
        );
      }
      sqlRun(
        db,
        `UPDATE staff SET label = ?, role_id = ?, pin_hash = ? WHERE id = ? AND practice_id = ?`,
        [
          patch.label ?? current.label,
          patch.roleId ?? current.roleId,
          pinHash ?? current.pinHash,
          staffId,
          session.practice.id,
        ],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "staff.updated",
        detail: { staffId },
      });
      const staff = findStaff(db, session.practice.id, staffId);
      if (staff === undefined) {
        throw new HttpError(500, "bad_row", "Staff row was not found.");
      }
      return toStaffPublic(staff);
    }),
  );
}

export function deleteStaff(
  db: DatabaseSync,
  session: ActiveSession,
  staffId: string,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      if (session.staff?.id === staffId) {
        throw new HttpError(
          409,
          "in_use",
          "Sign in with another chip before removing this one.",
        );
      }
      const current = findStaff(db, session.practice.id, staffId);
      if (current === undefined) {
        throw new HttpError(404, "not_found", "That staff chip was not found.");
      }
      sqlRun(
        db,
        `UPDATE sessions SET staff_id = NULL, owner_until = NULL WHERE practice_id = ? AND staff_id = ?`,
        [session.practice.id, staffId],
      );
      const changes = sqlRun(
        db,
        `DELETE FROM staff WHERE id = ? AND practice_id = ?`,
        [staffId, session.practice.id],
      );
      if (changes !== 1) {
        throw new HttpError(404, "not_found", "That staff chip was not found.");
      }
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "staff.deleted",
        detail: { staffId, label: current.label },
      });
    }),
  );
}

export function clearStaffLock(
  db: DatabaseSync,
  session: ActiveSession,
  staffId: string,
  now: Date,
): StaffPublic {
  return finish(() =>
    withTransaction(db, () => {
      const current = findStaff(db, session.practice.id, staffId);
      if (current === undefined) {
        throw new HttpError(404, "not_found", "That staff chip was not found.");
      }
      sqlRun(
        db,
        `UPDATE staff SET locked = 0, failed_attempts = 0 WHERE id = ? AND practice_id = ?`,
        [staffId, session.practice.id],
      );
      appendAudit(db, {
        practiceId: session.practice.id,
        at: instant(now),
        ...actorFrom(session),
        roomId: null,
        action: "staff.unlocked",
        detail: { staffId },
      });
      const staff = findStaff(db, session.practice.id, staffId);
      if (staff === undefined) {
        throw new HttpError(500, "bad_row", "Staff row was not found.");
      }
      return toStaffPublic(staff);
    }),
  );
}

export function findPractice(
  db: DatabaseSync,
  practiceId: string,
): PracticeRecord | undefined {
  const row = sqlGet(
    db,
    `SELECT id, code, country, currency, minor_unit_exponent, bill_tolerance_minor, legal_name, trading_name,
      document_address, region_state, passphrase_hash, created_at
     FROM practices WHERE id = ?`,
    [practiceId],
  );
  return row === undefined ? undefined : parsePractice(row);
}

function findPracticeByCode(
  db: DatabaseSync,
  code: string,
): PracticeRecord | undefined {
  const row = sqlGet(
    db,
    `SELECT id, code, country, currency, minor_unit_exponent, bill_tolerance_minor, legal_name, trading_name,
      document_address, region_state, passphrase_hash, created_at
     FROM practices WHERE code = ?`,
    [normalizePracticeCode(code)],
  );
  return row === undefined ? undefined : parsePractice(row);
}

export function normalizePracticeCode(code: string): string {
  return code.trim().toUpperCase();
}

function findStaff(
  db: DatabaseSync,
  practiceId: string,
  staffId: string,
): StaffRecord | undefined {
  const row = sqlGet(
    db,
    `${STAFF_SQL} WHERE staff.practice_id = ? AND staff.id = ?`,
    [practiceId, staffId],
  );
  return row === undefined ? undefined : parseStaff(row);
}

function findRole(
  db: DatabaseSync,
  practiceId: string,
  roleId: string,
): Role | undefined {
  const row = sqlGet(
    db,
    `SELECT id, label, capabilities_json FROM roles WHERE practice_id = ? AND id = ?`,
    [practiceId, roleId],
  );
  return row === undefined ? undefined : parseRole(row);
}

function loadTaxRows(db: DatabaseSync, practiceId: string): TaxPresetRow[] {
  return sqlAll(
    db,
    `SELECT id, country, category, label, basis_points, component FROM tax_rates WHERE practice_id = ? ORDER BY id`,
    [practiceId],
  ).map(parseTax);
}

function saveTaxRows(
  db: DatabaseSync,
  practiceId: string,
  rows: readonly TaxPresetRow[],
): void {
  for (const row of rows) {
    sqlRun(
      db,
      `UPDATE tax_rates SET country = ?, category = ?, label = ?, basis_points = ?, component = ?
       WHERE practice_id = ? AND id = ?`,
      [
        row.country,
        row.category,
        row.label,
        row.basisPoints,
        row.component,
        practiceId,
        row.id,
      ],
    );
  }
}

function insertPresetRates(
  db: DatabaseSync,
  practiceId: string,
  country: string,
): void {
  for (const row of listTaxPresetRows()) {
    if (row.country !== country) {
      continue;
    }
    sqlRun(
      db,
      `INSERT INTO tax_rates (practice_id, id, country, category, label, basis_points, component)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        practiceId,
        row.id,
        row.country,
        row.category,
        row.label,
        row.basisPoints,
        row.component,
      ],
    );
  }
}

function insertTemplateRoles(db: DatabaseSync, practiceId: string): void {
  const templates = [
    roles.principal,
    roles.practiceManager,
    roles.associate,
    roles.dentalNurse,
  ];
  for (const role of templates) {
    sqlRun(
      db,
      `INSERT INTO roles (practice_id, id, label, capabilities_json) VALUES (?, ?, ?, ?)`,
      [practiceId, role.id, role.label, JSON.stringify(role.capabilities)],
    );
  }
}

function insertDeviceSession(
  db: DatabaseSync,
  practiceId: string,
  now: Date,
  owner: boolean,
): SessionToken {
  const deviceId = randomUUID();
  const createdAt = instant(now);
  sqlRun(
    db,
    `INSERT INTO devices (id, practice_id, created_at) VALUES (?, ?, ?)`,
    [deviceId, practiceId, createdAt],
  );
  const token = newSessionToken();
  sqlRun(
    db,
    `INSERT INTO sessions (token_hash, practice_id, device_id, staff_id, owner_until, created_at, expires_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?)`,
    [
      token.hash,
      practiceId,
      deviceId,
      owner ? addMs(now, OWNER_ELEVATION_MS) : null,
      createdAt,
      addMs(now, SESSION_MS),
    ],
  );
  return token;
}

function rotateSession(
  db: DatabaseSync,
  session: ActiveSession,
  staffId: string,
  now: Date,
): SessionToken {
  sqlRun(db, `DELETE FROM sessions WHERE token_hash = ?`, [session.tokenHash]);
  const token = newSessionToken();
  sqlRun(
    db,
    `INSERT INTO sessions (token_hash, practice_id, device_id, staff_id, owner_until, created_at, expires_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    [
      token.hash,
      session.practice.id,
      session.deviceId,
      staffId,
      instant(now),
      addMs(now, SESSION_MS),
    ],
  );
  return token;
}

function requireSession(
  db: DatabaseSync,
  tokenHash: string,
  now: Date,
): ActiveSession {
  const row = sqlGet(
    db,
    `SELECT token_hash, practice_id, device_id, staff_id, owner_until, expires_at FROM sessions WHERE token_hash = ?`,
    [tokenHash],
  );
  if (row === undefined) {
    throw new HttpError(500, "bad_row", "Session row was not found.");
  }
  const practice = findPractice(db, text(row, "practice_id"));
  if (practice === undefined) {
    throw new HttpError(500, "bad_row", "Practice row was not found.");
  }
  const ownerUntil = textOrNull(row, "owner_until");
  return {
    tokenHash,
    practice,
    deviceId: text(row, "device_id"),
    staff: null,
    role: null,
    owner: ownerUntil !== null && isAfterInstant(ownerUntil, now),
  };
}

function assertCountry(country: string): string {
  const canonical = canonicalCountry(country);
  if (!/^[A-Z]{2}$/.test(canonical)) {
    throw new HttpError(
      400,
      "invalid_body",
      "Country must be a two-letter code.",
    );
  }
  return canonical;
}

function currencyOrThrow(
  country: string,
  requested: string | undefined,
): { currency: string; exponent: number } {
  const resolved = resolveCurrency(country, requested?.toUpperCase());
  if (resolved === "required") {
    throw new HttpError(
      400,
      "currency_required",
      "Choose a currency for this country.",
    );
  }
  if (resolved === "mismatch") {
    throw new HttpError(
      400,
      "currency_mismatch",
      "That currency does not match the country preset.",
    );
  }
  return resolved;
}

function assertCategory(value: string): "medicine" | "standard" {
  if (!isMaterialCategory(value)) {
    throw new HttpError(
      400,
      "invalid_body",
      "Tax category must be medicine or standard.",
    );
  }
  return value;
}

function assertComponent(value: string): TaxComponentCode {
  if (value !== "VAT" && value !== "sales_tax") {
    throw new HttpError(
      400,
      "invalid_body",
      "Tax component must be VAT or sales_tax.",
    );
  }
  return value;
}

function asCapabilities(values: readonly string[]): Capability[] {
  const seen = new Set<Capability>();
  const list: Capability[] = [];
  for (const value of values) {
    if (!isCapability(value)) {
      throw new HttpError(400, "invalid_body", "Capability is not recognized.");
    }
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    list.push(value);
  }
  if (list.length === 0) {
    throw new HttpError(400, "invalid_body", "Choose at least one capability.");
  }
  return list;
}

function throwPin(attemptsRemaining: number): never {
  throw new HttpError(401, "bad_pin", "PIN was not accepted.", {
    attemptsRemaining,
  });
}
