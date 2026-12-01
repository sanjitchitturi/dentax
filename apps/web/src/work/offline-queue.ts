import { ApiError } from "./api";
import { postDispense, remainedText, type DispenseBody } from "./clinic";

const DB_NAME = "dentax.dispense-queue.v1";
const STORE = "dispenses";

export type QueuedDispense = {
  idempotencyKey: string;
  practiceId: string;
  catalogItemId: string;
  roomId: string;
  quantityClinicalUnits: number;
  asOfDate: string;
  witnessId: string | null;
  itemName: string;
  clinicalUnit: string;
  lotCode: string;
  state: "pending" | "accepted" | "rejected";
};

export type ReplayResult = {
  offline: boolean;
  pending: number;
  accepted: number;
};

let inflight: Promise<ReplayResult> | null = null;

export function enqueueDispense(row: QueuedDispense): Promise<void> {
  return withStore("readwrite", (store) => {
    store.put(row);
  });
}

export async function countPending(practiceId: string): Promise<number> {
  const rows = await readAll();
  return rows.filter(
    (row) => row.practiceId === practiceId && row.state === "pending",
  ).length;
}

export function replayPending(
  practiceId: string,
  onRejected: (message: string) => void,
): Promise<ReplayResult> {
  if (inflight !== null) return inflight;
  inflight = runReplay(practiceId, onRejected).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function runReplay(
  practiceId: string,
  onRejected: (message: string) => void,
): Promise<ReplayResult> {
  const pending = (await readAll()).filter(
    (row) => row.practiceId === practiceId && row.state === "pending",
  );
  let accepted = 0;
  let offline = false;
  for (const row of pending) {
    const body = dispenseBody(row);
    try {
      await postDispense(body, row.idempotencyKey);
      await mark(row.idempotencyKey, "accepted");
      accepted += 1;
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.status === 0 ||
        error.status === 401 ||
        error.status === 403 ||
        error.status >= 500
      ) {
        offline = error instanceof ApiError && error.status === 0;
        break;
      }
      await mark(row.idempotencyKey, "rejected");
      if (
        error.code === "insufficient_in_date" ||
        error.code === "none_in_date"
      ) {
        onRejected(
          `${row.itemName}: ${remainedText(error.remainingClinicalUnits, row.clinicalUnit)} Nothing was taken twice.`,
        );
      } else if (error.code === "idempotency_mismatch") {
        onRejected(
          `${row.itemName}: this saved dispense was already used for a different request. Nothing was taken twice.`,
        );
      } else {
        onRejected(`${row.itemName}: ${error.message}`);
      }
    }
  }
  const left = await countPending(practiceId);
  return { offline, pending: left, accepted };
}

function dispenseBody(row: QueuedDispense): DispenseBody {
  return {
    catalogItemId: row.catalogItemId,
    roomId: row.roomId,
    quantityClinicalUnits: row.quantityClinicalUnits,
    asOfDate: row.asOfDate,
    witnessId: row.witnessId,
  };
}

async function mark(
  idempotencyKey: string,
  state: "accepted" | "rejected",
): Promise<void> {
  const rows = await readAll();
  const current = rows.find((row) => row.idempotencyKey === idempotencyKey);
  if (current === undefined) return;
  await enqueueDispense({ ...current, state });
}

async function readAll(): Promise<QueuedDispense[]> {
  const db = await openDb();
  const transaction = db.transaction(STORE, "readonly");
  const request = transaction.objectStore(STORE).getAll();
  const result = await requestToPromise(request);
  await transactionDone(transaction);
  db.close();
  if (!Array.isArray(result)) return [];
  return result.filter(isQueued);
}

function withStore(
  mode: IDBTransactionMode,
  write: (store: IDBObjectStore) => void,
): Promise<void> {
  return openDb().then(async (db) => {
    const transaction = db.transaction(STORE, mode);
    write(transaction.objectStore(STORE));
    await transactionDone(transaction);
    db.close();
  });
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("This browser cannot store an offline dispense."),
    );
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE))
        db.createObjectStore(STORE, { keyPath: "idempotencyKey" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB did not open."));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
  });
}

function isQueued(value: unknown): value is QueuedDispense {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  const state = row.state;
  return (
    typeof row.idempotencyKey === "string" &&
    typeof row.practiceId === "string" &&
    typeof row.catalogItemId === "string" &&
    typeof row.roomId === "string" &&
    typeof row.quantityClinicalUnits === "number" &&
    typeof row.asOfDate === "string" &&
    (row.witnessId === null || typeof row.witnessId === "string") &&
    typeof row.itemName === "string" &&
    typeof row.clinicalUnit === "string" &&
    typeof row.lotCode === "string" &&
    (state === "pending" || state === "accepted" || state === "rejected")
  );
}
