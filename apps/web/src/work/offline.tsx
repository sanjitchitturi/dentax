import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ApiError } from "./api";
import { sessionCan } from "./access";
import {
  countPending,
  enqueueDispense,
  replayPending,
  type QueuedDispense,
} from "./offline-queue";
import { useWork } from "./session";

type ClinicalContextValue = {
  revision: number;
  bump: () => void;
  offline: boolean;
  pendingCount: number;
  notice: string | null;
  clearNotice: () => void;
  noteReachable: () => void;
  reportFailure: (error: unknown) => void;
  saveDispense: (row: QueuedDispense) => Promise<void>;
};

const ClinicalContext = createContext<ClinicalContextValue | null>(null);

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { status, workspace } = useWork();
  const [revision, setRevision] = useState(0);
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine === false : false,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);
  const practiceId = workspace?.practice.id ?? null;
  const canSend =
    workspace !== null &&
    workspace.session.staff !== null &&
    sessionCan(workspace.session, workspace.roles, "dispense");

  const bump = useCallback(() => setRevision((value) => value + 1), []);
  const noteReachable = useCallback(() => {
    setOffline(false);
    setReplayNonce((value) => value + 1);
  }, []);
  const reportFailure = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 0) setOffline(true);
  }, []);
  const clearNotice = useCallback(() => setNotice(null), []);

  const saveDispense = useCallback(
    async (row: QueuedDispense) => {
      await enqueueDispense(row);
      setOffline(true);
      if (practiceId !== null) setPendingCount(await countPending(practiceId));
    },
    [practiceId],
  );

  useEffect(() => {
    const onOnline = () => setReplayNonce((value) => value + 1);
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (practiceId === null) return;
    let live = true;
    void countPending(practiceId).then((count) => {
      if (live) setPendingCount(count);
    });
    return () => {
      live = false;
    };
  }, [practiceId, revision]);

  useEffect(() => {
    if (status !== "ready" || practiceId === null || !canSend) return;
    let live = true;
    let retry: number | undefined;
    void replayPending(practiceId, (message) => {
      if (live) setNotice(message);
    }).then((result) => {
      if (!live) return;
      if (result.offline) setOffline(true);
      setPendingCount(result.pending);
      if (result.accepted > 0) bump();
      if (result.pending > 0 && result.offline) {
        retry = window.setTimeout(() => {
          if (live) setReplayNonce((value) => value + 1);
        }, 1000);
      }
    });
    return () => {
      live = false;
      if (retry !== undefined) window.clearTimeout(retry);
    };
  }, [status, practiceId, canSend, replayNonce, bump]);

  const value = useMemo<ClinicalContextValue>(
    () => ({
      revision,
      bump,
      offline,
      pendingCount,
      notice,
      clearNotice,
      noteReachable,
      reportFailure,
      saveDispense,
    }),
    [
      revision,
      bump,
      offline,
      pendingCount,
      notice,
      clearNotice,
      noteReachable,
      reportFailure,
      saveDispense,
    ],
  );

  return (
    <ClinicalContext.Provider value={value}>
      {children}
    </ClinicalContext.Provider>
  );
}

export function useClinical(): ClinicalContextValue {
  const value = useContext(ClinicalContext);
  if (value === null) throw new Error("Clinical session is missing.");
  return value;
}

export function OfflineStrip() {
  const { offline, pendingCount, notice, clearNotice } = useClinical();
  if (notice === null && !offline && pendingCount === 0) return null;
  const text =
    notice ??
    (offline
      ? "This chair is offline."
      : "A saved dispense is waiting to send.");
  return (
    <div
      className="offline-strip flex flex-wrap items-center justify-between gap-3 rounded-sheet border border-warning bg-warning-wash px-4 py-3"
      role="status"
    >
      <p className="font-sans text-body text-warning">{text}</p>
      {notice !== null ? (
        <button
          type="button"
          className="pill"
          data-variant="quiet"
          onClick={clearNotice}
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}
