import { UNDO_WINDOW_MS } from "@dentax/domain";
import { useEffect, useState } from "react";
import { Pill, Sheet, Type } from "../ui";
import { formatWindow } from "../site/format";
import { messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import {
  civilToday,
  loadCatalog,
  loadDispenses,
  loadLots,
  undoDispense,
  type Dispense,
  type LotItem,
} from "./clinic";
import { useClinical } from "./offline";
import { useWork } from "./session";

export function UndoDock({
  onPresence,
}: {
  onPresence: (visible: boolean) => void;
}) {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const allowed =
    workspace !== null &&
    workspace.session.staff !== null &&
    sessionCan(workspace.session, workspace.roles, "dispense.undo");
  const [dispense, setDispense] = useState<Dispense | null>(null);
  const [itemName, setItemName] = useState("Material");
  const [lotLabel, setLotLabel] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!allowed) {
      setDispense(null);
      return;
    }
    let live = true;
    Promise.all([loadDispenses(), loadLots(civilToday()), loadCatalog()])
      .then(([dispenses, lots, catalog]) => {
        if (!live) return;
        noteReachable();
        const current = latestOpen(dispenses, Date.now());
        setDispense(current);
        if (current === null) return;
        const item = catalog.find(
          (entry) => entry.id === current.catalogItemId,
        );
        setItemName(item?.name ?? "Material");
        setLotLabel(drawLabel(current, lots, words.lot));
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
      });
    return () => {
      live = false;
    };
  }, [allowed, revision, noteReachable, reportFailure, words.lot]);

  const remaining =
    dispense === null
      ? -1
      : Date.parse(dispense.savedAt) + UNDO_WINDOW_MS - now;
  const visible =
    allowed &&
    dispense !== null &&
    Number.isFinite(remaining) &&
    remaining >= 0;

  useEffect(() => {
    onPresence(visible);
  }, [onPresence, visible]);

  if (!visible || dispense === null) return null;
  const fraction = Math.min(1, Math.max(0, remaining / UNDO_WINDOW_MS));

  return (
    <aside className="undo-dock fixed z-40 right-4 left-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] min-[1024px]:right-6 min-[1024px]:bottom-6 min-[1024px]:left-auto min-[1024px]:w-96">
      <Sheet elevated className="grid gap-3 p-4">
        <div className="flex items-center gap-3">
          <UndoRing fraction={fraction} />
          <div className="min-w-0">
            <Type variant="label">{itemName}</Type>
            <Type variant="mono">{lotLabel}</Type>
            <Type variant="caption">{formatWindow(remaining)} remaining</Type>
          </div>
        </div>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <Pill
          disabled={busy}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            setError(null);
            void undoDispense(dispense.id)
              .then(() => {
                noteReachable();
                bump();
              })
              .catch((caught: unknown) => setError(messageOf(caught)))
              .finally(() => setBusy(false));
          }}
        >
          {words.action === "Use" ? "Undo this use" : "Undo this dispense"}
        </Pill>
      </Sheet>
    </aside>
  );
}

function UndoRing({ fraction }: { fraction: number }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      viewBox="0 0 40 40"
      width="44"
      height="44"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="20"
        cy="20"
        r={radius}
        fill="none"
        stroke="var(--color-mist)"
        strokeWidth="3"
      />
      <circle
        cx="20"
        cy="20"
        r={radius}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeLinecap="butt"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
        transform="rotate(-90 20 20)"
      />
    </svg>
  );
}

function latestOpen(
  dispenses: readonly Dispense[],
  now: number,
): Dispense | null {
  const open = dispenses
    .filter(
      (item) =>
        !item.undone && Date.parse(item.savedAt) + UNDO_WINDOW_MS >= now,
    )
    .sort((left, right) =>
      left.savedAt < right.savedAt ? 1 : left.savedAt > right.savedAt ? -1 : 0,
    );
  return open[0] ?? null;
}

function drawLabel(
  dispense: Dispense,
  lots: readonly LotItem[],
  lotWord: string,
): string {
  if (dispense.draws.length === 0) return lotWord;
  return dispense.draws
    .map((draw) => {
      const lot = lots.find((item) => item.id === draw.lotId);
      return `${lotWord} ${lot?.lotCode ?? "recorded"}`;
    })
    .join(", ");
}
