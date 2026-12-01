export const autoLockChoices = [5, 15, 30, 60] as const;

export type AutoLockMinutes = (typeof autoLockChoices)[number];
export type RoomWord = "Surgery" | "Operatory" | "Chair";
export type LotWord = "Lot" | "Batch";
export type ActionWord = "Dispense" | "Use";
export type SupplierWord = "Supplier" | "Depot";

export const roomWords = [
  "Surgery",
  "Operatory",
  "Chair",
] as const satisfies readonly RoomWord[];
export const lotWords = ["Lot", "Batch"] as const satisfies readonly LotWord[];
export const actionWords = [
  "Dispense",
  "Use",
] as const satisfies readonly ActionWord[];
export const supplierWords = [
  "Supplier",
  "Depot",
] as const satisfies readonly SupplierWord[];

export const dashboardCards = [
  { id: "expiring", label: "Expiring lots" },
  { id: "lowStock", label: "Low stock" },
  { id: "today", label: "Today's dispenses" },
  { id: "bills", label: "Bills outside tolerance" },
  { id: "orders", label: "Open purchase orders" },
  { id: "recall", label: "Recall" },
] as const;

export type DashboardCardId = (typeof dashboardCards)[number]["id"];
export type DashboardFlags = Record<DashboardCardId, boolean>;

export type PracticePreferences = {
  autoLockMinutes: AutoLockMinutes;
  roomWord: RoomWord;
  lotWord: LotWord;
  actionWord: ActionWord;
  supplierWord: SupplierWord;
  documentPrefix: string;
  dashboard: DashboardFlags;
  barcodeWedge: boolean;
  barcodeCamera: boolean;
  tonesMuted: boolean;
  logoDataUrl: string | null;
};

const STORAGE_KEY = "dentax.preferences.v1";

export function defaultPreferences(): PracticePreferences {
  return {
    autoLockMinutes: 15,
    roomWord: "Surgery",
    lotWord: "Lot",
    actionWord: "Dispense",
    supplierWord: "Supplier",
    documentPrefix: "",
    dashboard: {
      expiring: true,
      lowStock: true,
      today: true,
      bills: true,
      orders: true,
      recall: true,
    },
    barcodeWedge: true,
    barcodeCamera: false,
    tonesMuted: false,
    logoDataUrl: null,
  };
}

export function loadPreferences(practiceId: string): PracticePreferences {
  const stored = readStore()[practiceId];
  return normalizePreferences(stored);
}

export function savePreferences(
  practiceId: string,
  preferences: PracticePreferences,
): void {
  const store = readStore();
  store[practiceId] = preferences;
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // The browser refused the write. The choice still applies in this session.
  }
}

function readStore(): Record<string, unknown> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null || raw.trim() === "") return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return {};
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

function normalizePreferences(value: unknown): PracticePreferences {
  const base = defaultPreferences();
  if (typeof value !== "object" || value === null) return base;
  const record = value as Record<string, unknown>;
  return {
    autoLockMinutes: autoLock(record.autoLockMinutes),
    roomWord: oneOf(record.roomWord, roomWords, base.roomWord),
    lotWord: oneOf(record.lotWord, lotWords, base.lotWord),
    actionWord: oneOf(record.actionWord, actionWords, base.actionWord),
    supplierWord: oneOf(record.supplierWord, supplierWords, base.supplierWord),
    documentPrefix: prefix(record.documentPrefix),
    dashboard: flags(record.dashboard, base.dashboard),
    barcodeWedge: record.barcodeWedge === false ? false : base.barcodeWedge,
    barcodeCamera: record.barcodeCamera === true,
    tonesMuted: record.tonesMuted === true,
    logoDataUrl: logo(record.logoDataUrl),
  };
}

function autoLock(value: unknown): AutoLockMinutes {
  if (value === 5 || value === 15 || value === 30 || value === 60) return value;
  return 15;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof value !== "string") return fallback;
  const found = allowed.find((item) => item === value);
  return found ?? fallback;
}

function prefix(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9-]{0,12}$/.test(trimmed)) return "";
  return trimmed;
}

function flags(value: unknown, fallback: DashboardFlags): DashboardFlags {
  const source =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    expiring: source.expiring === false ? false : fallback.expiring,
    lowStock: source.lowStock === false ? false : fallback.lowStock,
    today: source.today === false ? false : fallback.today,
    bills: source.bills === false ? false : fallback.bills,
    orders: source.orders === false ? false : fallback.orders,
    recall: source.recall === false ? false : fallback.recall,
  };
}

function logo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(value))
    return null;
  if (value.length > 500_000) return null;
  return value;
}
