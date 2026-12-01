import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { instant } from "./clock.ts";
import { appendAudit, sqlAll, sqlGet, sqlRun, withTransaction } from "./db.ts";
import { finish } from "./guard.ts";
import { HttpError } from "./http-error.ts";
import type { Actor } from "./practice-service.ts";
import { findPractice } from "./practice-service.ts";
import { practiceCode, text } from "./rows.ts";

export interface GroupMember {
  readonly practiceId: string;
  readonly code: string;
  readonly legalName: string;
  readonly tradingName: string;
}

export interface GroupView {
  readonly id: string;
  readonly name: string;
  readonly code: string | null;
  readonly members: readonly GroupMember[];
}

export function practiceLabel(practice: {
  tradingName: string;
  legalName: string;
  code: string;
}): string {
  const trading = practice.tradingName.trim();
  if (trading !== "") return trading;
  const legal = practice.legalName.trim();
  if (legal !== "") return legal;
  return practice.code;
}

export function practiceIdsInGroup(
  db: DatabaseSync,
  practiceId: string,
): string[] {
  const groupId = groupIdFor(db, practiceId);
  if (groupId === null) return [practiceId];
  const ids = sqlAll(
    db,
    `SELECT practice_id FROM practice_group_members WHERE group_id = ? ORDER BY joined_at, practice_id`,
    [groupId],
  ).map((row) => text(row, "practice_id"));
  return ids.includes(practiceId) ? ids : [practiceId];
}

export function requireGroupPeer(
  db: DatabaseSync,
  practiceId: string,
  otherPracticeId: string,
): void {
  if (!practiceIdsInGroup(db, practiceId).includes(otherPracticeId)) {
    throw new HttpError(
      404,
      "outside_group",
      "That practice is not in this group.",
    );
  }
}

export function readGroup(
  db: DatabaseSync,
  practiceId: string,
  includeCode: boolean,
): GroupView | null {
  const row = sqlGet(
    db,
    `SELECT practice_groups.id, practice_groups.code, practice_groups.name
     FROM practice_groups
     JOIN practice_group_members ON practice_group_members.group_id = practice_groups.id
     WHERE practice_group_members.practice_id = ?`,
    [practiceId],
  );
  if (row === undefined) return null;
  const id = text(row, "id");
  return {
    id,
    name: text(row, "name"),
    code: includeCode ? text(row, "code") : null,
    members: listMembers(db, id),
  };
}

export function createGroup(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  name: string,
  now: Date,
): GroupView {
  return finish(() => {
    let last: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return insertGroup(db, practiceId, actor, name, now);
      } catch (error) {
        last = error;
        if (error instanceof HttpError) throw error;
        const message = error instanceof Error ? error.message : "";
        if (message.includes("UNIQUE constraint failed: practice_groups.code"))
          continue;
        throw error;
      }
    }
    throw last instanceof Error
      ? last
      : new HttpError(409, "duplicate", "A group code could not be chosen.");
  });
}

export function joinGroup(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  code: string,
  now: Date,
): GroupView {
  return finish(() =>
    withTransaction(db, () => {
      if (groupIdFor(db, practiceId) !== null) {
        throw new HttpError(
          409,
          "already_in_group",
          "This practice is already in a group.",
        );
      }
      const group = sqlGet(
        db,
        `SELECT id FROM practice_groups WHERE code = ?`,
        [code.trim().toUpperCase()],
      );
      if (group === undefined) {
        throw new HttpError(404, "not_found", "That group code was not found.");
      }
      const groupId = text(group, "id");
      sqlRun(
        db,
        `INSERT INTO practice_group_members (group_id, practice_id, joined_at) VALUES (?, ?, ?)`,
        [groupId, practiceId, instant(now)],
      );
      audit(db, practiceId, actor, now, "group.joined", { groupId });
      const view = readGroup(db, practiceId, true);
      if (view === null) {
        throw new HttpError(
          500,
          "bad_row",
          "The group was not found after joining.",
        );
      }
      return view;
    }),
  );
}

export function leaveGroup(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
): void {
  finish(() =>
    withTransaction(db, () => {
      const groupId = groupIdFor(db, practiceId);
      if (groupId === null) {
        throw new HttpError(
          404,
          "not_found",
          "This practice is not in a group.",
        );
      }
      sqlRun(db, `DELETE FROM practice_group_members WHERE practice_id = ?`, [
        practiceId,
      ]);
      const remaining = sqlGet(
        db,
        `SELECT COUNT(*) AS total FROM practice_group_members WHERE group_id = ?`,
        [groupId],
      );
      const total = remaining === undefined ? 0 : Number(remaining.total);
      if (total === 0) {
        sqlRun(db, `DELETE FROM practice_groups WHERE id = ?`, [groupId]);
      }
      audit(db, practiceId, actor, now, "group.left", { groupId });
    }),
  );
}

function insertGroup(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  name: string,
  now: Date,
): GroupView {
  return withTransaction(db, () => {
    if (groupIdFor(db, practiceId) !== null) {
      throw new HttpError(
        409,
        "already_in_group",
        "This practice is already in a group.",
      );
    }
    const id = randomUUID();
    const code = practiceCode();
    const createdAt = instant(now);
    sqlRun(
      db,
      `INSERT INTO practice_groups (id, code, name, created_at) VALUES (?, ?, ?, ?)`,
      [id, code, name, createdAt],
    );
    sqlRun(
      db,
      `INSERT INTO practice_group_members (group_id, practice_id, joined_at) VALUES (?, ?, ?)`,
      [id, practiceId, createdAt],
    );
    audit(db, practiceId, actor, now, "group.created", { groupId: id });
    const view = readGroup(db, practiceId, true);
    if (view === null) {
      throw new HttpError(
        500,
        "bad_row",
        "The group was not found after it was created.",
      );
    }
    return view;
  });
}

function listMembers(db: DatabaseSync, groupId: string): GroupMember[] {
  return sqlAll(
    db,
    `SELECT practices.id, practices.code, practices.legal_name, practices.trading_name
     FROM practice_group_members
     JOIN practices ON practices.id = practice_group_members.practice_id
     WHERE practice_group_members.group_id = ?
     ORDER BY practices.code`,
    [groupId],
  ).map((row) => ({
    practiceId: text(row, "id"),
    code: text(row, "code"),
    legalName: text(row, "legal_name"),
    tradingName: text(row, "trading_name"),
  }));
}

function groupIdFor(db: DatabaseSync, practiceId: string): string | null {
  const row = sqlGet(
    db,
    `SELECT group_id FROM practice_group_members WHERE practice_id = ?`,
    [practiceId],
  );
  return row === undefined ? null : text(row, "group_id");
}

function audit(
  db: DatabaseSync,
  practiceId: string,
  actor: Actor,
  now: Date,
  action: string,
  detail: Record<string, string | number | boolean | null>,
): void {
  if (findPractice(db, practiceId) === undefined) {
    throw new HttpError(404, "not_found", "That practice was not found.");
  }
  appendAudit(db, {
    practiceId,
    at: instant(now),
    staffId: actor.staffId,
    staffLabel: actor.staffLabel,
    roleLabel: actor.roleLabel,
    roomId: null,
    action,
    detail,
  });
}
