import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createContext, useContext } from "react";
import { useLocation, useNavigate } from "react-router";
import { ApiError, api, messageOf } from "./api";
import {
  defaultPreferences,
  loadPreferences,
  savePreferences,
  type PracticePreferences,
} from "./preferences";
import {
  parsePracticePayload,
  parseRoles,
  parseSessionPayload,
  parseStaffList,
  type PracticePublic,
  type RoleRecord,
  type SessionView,
  type StaffPublic,
} from "./types";

export type Workspace = {
  session: SessionView;
  practice: PracticePublic;
  staff: StaffPublic[];
  roles: RoleRecord[];
};

type WorkContextValue = {
  status: "loading" | "ready" | "anonymous" | "error";
  banner: string | null;
  workspace: Workspace | null;
  preferences: PracticePreferences;
  setPreferences: (next: PracticePreferences) => void;
  refresh: () => Promise<void>;
  lock: () => Promise<void>;
  forget: () => Promise<void>;
  signInPin: (staffId: string, pin: string) => Promise<void>;
  elevate: (passphrase: string) => Promise<void>;
  expireOwner: (message: string) => void;
  clearBanner: () => void;
};

const WorkContext = createContext<WorkContextValue | null>(null);

async function loadWorkspace(): Promise<Workspace> {
  const session = parseSessionPayload(await api<unknown>("/api/session"));
  const [practice, staff, roles] = await Promise.all([
    api<unknown>("/api/practice").then(parsePracticePayload),
    api<unknown>("/api/staff").then(parseStaffList),
    api<unknown>("/api/roles").then(parseRoles),
  ]);
  return { session, practice, staff, roles };
}

export function WorkProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [status, setStatus] = useState<WorkContextValue["status"]>("loading");
  const [banner, setBanner] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [preferences, setPreferencesState] =
    useState<PracticePreferences>(defaultPreferences);
  const readyRef = useRef(false);
  const lockingRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const next = await loadWorkspace();
      readyRef.current = true;
      setWorkspace(next);
      setPreferencesState(loadPreferences(next.practice.id));
      setStatus("ready");
      setBanner(null);
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === "unauthenticated")
      ) {
        readyRef.current = false;
        setWorkspace(null);
        setStatus("anonymous");
        return;
      }
      if (!readyRef.current) setStatus("error");
      setBanner(messageOf(error));
      throw error;
    }
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  const setPreferences = useCallback(
    (next: PracticePreferences) => {
      const practiceId = workspace?.practice.id;
      if (practiceId === undefined) return;
      savePreferences(practiceId, next);
      setPreferencesState(next);
    },
    [workspace?.practice.id],
  );

  const expireOwner = useCallback((message: string) => {
    setWorkspace((current) => {
      if (current === null) return current;
      return { ...current, session: { ...current.session, owner: false } };
    });
    setBanner(message);
  }, []);

  const lock = useCallback(async () => {
    if (lockingRef.current) return;
    lockingRef.current = true;
    try {
      await api("/api/session/lock", { method: "POST" });
      await refresh();
      navigate("/app", { replace: true });
    } catch (error) {
      setBanner(messageOf(error));
    } finally {
      lockingRef.current = false;
    }
  }, [navigate, refresh]);

  const forget = useCallback(async () => {
    await api("/api/session", { method: "DELETE" });
    readyRef.current = false;
    setWorkspace(null);
    navigate("/signin", { replace: true });
  }, [navigate]);

  const signInPin = useCallback(
    async (staffId: string, pin: string) => {
      try {
        await api("/api/session/pin", {
          method: "POST",
          body: { staffId, pin },
        });
      } catch (error) {
        try {
          const staff = parseStaffList(await api<unknown>("/api/staff"));
          setWorkspace((current) =>
            current === null ? current : { ...current, staff },
          );
        } catch {
          // The PIN error is the one the lock screen shows.
        }
        throw error;
      }
      await refresh();
    },
    [refresh],
  );

  const elevate = useCallback(
    async (passphrase: string) => {
      await api("/api/session/owner", { method: "POST", body: { passphrase } });
      await refresh();
    },
    [refresh],
  );

  const armed =
    workspace !== null &&
    (workspace.session.staff !== null ||
      (workspace.session.owner &&
        location.pathname.startsWith("/app/settings")));
  const minutes = preferences.autoLockMinutes;
  const lockRef = useRef(lock);
  lockRef.current = lock;

  useEffect(() => {
    if (!armed) return;
    const limit = minutes * 60 * 1000;
    let last = Date.now();
    const mark = () => {
      last = Date.now();
    };
    window.addEventListener("pointerdown", mark);
    window.addEventListener("keydown", mark);
    window.addEventListener("scroll", mark, true);
    const timer = window.setInterval(() => {
      if (Date.now() - last >= limit) {
        last = Date.now();
        void lockRef.current();
      }
    }, 5000);
    return () => {
      window.removeEventListener("pointerdown", mark);
      window.removeEventListener("keydown", mark);
      window.removeEventListener("scroll", mark, true);
      window.clearInterval(timer);
    };
  }, [armed, minutes]);

  const value = useMemo<WorkContextValue>(
    () => ({
      status,
      banner,
      workspace,
      preferences,
      setPreferences,
      refresh,
      lock,
      forget,
      signInPin,
      elevate,
      expireOwner,
      clearBanner: () => setBanner(null),
    }),
    [
      status,
      banner,
      workspace,
      preferences,
      setPreferences,
      refresh,
      lock,
      forget,
      signInPin,
      elevate,
      expireOwner,
    ],
  );

  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

export function useWork(): WorkContextValue {
  const value = useContext(WorkContext);
  if (value === null) {
    throw new Error("Work session is missing.");
  }
  return value;
}
