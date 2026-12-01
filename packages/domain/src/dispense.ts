import { drawFifo, type FifoDraw, type StockLot } from "./fifo.ts";
import { assertStockLot, parseInstantMs, requireLabel } from "./lot.ts";
import { authorizeDispense, authorizeUndo, type Role } from "./permissions.ts";
import { err, ok, type Result } from "./result.ts";
import { DomainError } from "./errors.ts";

/** Inclusive window. The instant five minutes after the saved timestamp is still allowed. */
export const UNDO_WINDOW_MS = 5 * 60 * 1000;

export interface DispenseRecord {
  readonly id: string;
  readonly material: string;
  readonly practiceId: string;
  readonly roomId: string;
  readonly savedAt: string;
  readonly dispenserId: string;
  readonly highRisk: boolean;
  readonly witnessId: string | null;
  readonly draws: readonly FifoDraw[];
  readonly undone: boolean;
}

export interface DispenseCommit {
  readonly lots: readonly StockLot[];
  readonly record: DispenseRecord;
}

export type DispenseFailure =
  | "forbidden"
  | "witness_required"
  | "witness_same_as_dispenser"
  | "quantity_not_positive"
  | "none_in_date"
  | "insufficient_in_date";

export type UndoFailure =
  "forbidden" | "already_undone" | "window_closed" | "lot_missing";

export function withinUndoWindow(savedAt: string, now: string): boolean {
  return parseInstantMs(now) - parseInstantMs(savedAt) <= UNDO_WINDOW_MS;
}

export function commitDispense(input: {
  lots: readonly StockLot[];
  material: string;
  quantityClinicalUnits: number;
  asOfDate: string;
  practiceId: string;
  roomId: string;
  savedAt: string;
  id: string;
  role: Role;
  dispenserId: string;
  highRisk: boolean;
  witnessId: string | null;
}): Result<DispenseCommit, DispenseFailure> {
  const authorization = authorizeDispense({
    role: input.role,
    highRisk: input.highRisk,
    dispenserId: input.dispenserId,
    witnessId: input.witnessId,
  });
  if (!authorization.ok) {
    return authorization;
  }
  const id = requireLabel(input.id, "Dispense id");
  parseInstantMs(input.savedAt);
  const drawn = drawFifo({
    lots: input.lots,
    material: input.material,
    quantityClinicalUnits: input.quantityClinicalUnits,
    asOfDate: input.asOfDate,
    practiceId: input.practiceId,
    roomId: input.roomId,
  });
  if (!drawn.ok) {
    return drawn;
  }
  const record: DispenseRecord = {
    id,
    material: input.material.trim(),
    practiceId: input.practiceId.trim(),
    roomId: input.roomId.trim(),
    savedAt: input.savedAt,
    dispenserId: authorization.value.dispenserId,
    highRisk: input.highRisk,
    witnessId: authorization.value.witnessId,
    draws: drawn.value.draws.map((draw) => ({ ...draw })),
    undone: false,
  };
  return ok({ lots: drawn.value.lots, record });
}

export function undoDispense(input: {
  lots: readonly StockLot[];
  record: DispenseRecord;
  now: string;
  role: Role;
}): Result<DispenseCommit, UndoFailure> {
  const permission = authorizeUndo(input.role);
  if (!permission.ok) {
    return permission;
  }
  if (input.record.undone) {
    return err("already_undone");
  }
  if (!withinUndoWindow(input.record.savedAt, input.now)) {
    return err("window_closed");
  }
  if (input.record.draws.length === 0) {
    throw new DomainError(
      "bad_quantity",
      "A dispense record has no lot draws.",
    );
  }

  const lots = input.lots.map((lot) => {
    assertStockLot(lot);
    return { ...lot };
  });
  const index = new Map<string, number>();
  lots.forEach((lot, position) => {
    if (index.has(lot.id)) {
      throw new DomainError("duplicate_lot", "Lot ids must be unique.");
    }
    index.set(lot.id, position);
  });

  const restores = new Map<string, number>();
  for (const draw of input.record.draws) {
    if (!Number.isSafeInteger(draw.clinicalUnits) || draw.clinicalUnits <= 0) {
      throw new DomainError(
        "bad_quantity",
        "A dispense draw must be a positive integer.",
      );
    }
    if (!index.has(draw.lotId)) {
      return err("lot_missing");
    }
    const next = (restores.get(draw.lotId) ?? 0) + draw.clinicalUnits;
    if (!Number.isSafeInteger(next)) {
      throw new DomainError(
        "unsafe_integer",
        "Restored quantity exceeds the safe integer range.",
      );
    }
    restores.set(draw.lotId, next);
  }

  for (const [lotId, clinicalUnits] of restores) {
    const position = index.get(lotId);
    const current = position === undefined ? undefined : lots[position];
    if (current === undefined || position === undefined) {
      return err("lot_missing");
    }
    const restored = current.clinicalUnits + clinicalUnits;
    if (!Number.isSafeInteger(restored)) {
      throw new DomainError(
        "unsafe_integer",
        "Restored quantity exceeds the safe integer range.",
      );
    }
    lots[position] = { ...current, clinicalUnits: restored };
  }

  return ok({
    lots,
    record: {
      ...input.record,
      draws: input.record.draws.map((draw) => ({ ...draw })),
      undone: true,
    },
  });
}
