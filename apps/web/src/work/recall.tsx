import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { messageOf } from "./api";
import { sessionCan, useWords } from "./access";
import { Notice } from "./fields";
import { loadRecall, quarantineLot, type RecallResult } from "./clinic";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { useSearchParams } from "react-router";

export function RecallPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { bump, noteReachable, reportFailure } = useClinical();
  const [params] = useSearchParams();
  const initial = params.get("lotCode") ?? "";
  const [code, setCode] = useState(initial);
  const [report, setReport] = useState<RecallResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (initial.trim() === "") return;
    let live = true;
    setBusy(true);
    loadRecall(initial.trim())
      .then((next) => {
        if (!live) return;
        setReport(next);
        setError(null);
        noteReachable();
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [initial, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "stock.view")) {
    return (
      <EmptyState
        title="Recall is hidden"
        description="This role cannot view stock."
      />
    );
  }
  const canQuarantine = sessionCan(
    workspace.session,
    workspace.roles,
    "stock.manage",
  );
  const practiceId = workspace.practice.id;
  const here =
    report?.byPractice.find((row) => row.practiceId === practiceId) ?? null;

  async function search(event: FormEvent) {
    event.preventDefault();
    const lotCode = code.trim();
    if (lotCode === "") {
      setError(`Enter a ${words.lot.toLowerCase()} code.`);
      return;
    }
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      setReport(await loadRecall(lotCode));
      noteReachable();
    } catch (caught) {
      reportFailure(caught);
      setReport(null);
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function quarantine() {
    if (report === null) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const result = await quarantineLot(report.lotCode);
      setReport(result.recall);
      setStatus(
        result.recall.inGroup
          ? `Quarantined ${String(result.quarantinedLotCount)} ${words.lot.toLowerCase()} rows in this practice. Other practices in the group are unchanged.`
          : `Quarantined ${String(result.quarantinedLotCount)} ${words.lot.toLowerCase()} rows in this practice.`,
      );
      noteReachable();
      bump();
    } catch (caught) {
      reportFailure(caught);
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Recall
        </Type>
        <Type variant="body" tone="secondary">
          Remaining clinical units stay visible when they are expired or
          quarantined. The figures come from the practice record
          {report?.inGroup ? ", including other practices in the group" : ""}.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {status ? <Notice tone="status">{status}</Notice> : null}
      <form
        className="grid max-w-reading gap-3"
        onSubmit={(event) => void search(event)}
      >
        <Field
          label={`${words.lot} code`}
          mono
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <Pill type="submit" disabled={busy}>
          {busy ? "Searching" : "Search"}
        </Pill>
      </form>
      {report !== null ? (
        <div className="grid gap-4">
          <Sheet className="grid gap-3 p-6">
            <Type variant="mono">{report.lotCode}</Type>
            {report.byRoom.length === 0 ? (
              <Type variant="body">
                No clinical units remain for that code.
              </Type>
            ) : null}
            {report.byRoom.map((row) => (
              <div
                key={`${row.practiceId}-${row.roomId}`}
                className="grid gap-1"
              >
                <Type variant="label">
                  {row.practiceName} · {row.roomName}
                </Type>
                <Type variant="body">
                  {String(row.clinicalUnits)} clinical units
                </Type>
              </div>
            ))}
          </Sheet>
          <Sheet className="grid gap-3 p-6">
            <Type as="h2" variant="section">
              By practice
            </Type>
            {report.byPractice.length === 0 ? (
              <Type variant="body">No practice has this code on hand.</Type>
            ) : null}
            {report.byPractice.map((row) => (
              <Type key={row.practiceId} variant="body">
                {row.practiceName} · {String(row.clinicalUnits)} clinical units
              </Type>
            ))}
            {canQuarantine && here !== null ? (
              <Pill disabled={busy} onClick={() => void quarantine()}>
                Quarantine in this practice
              </Pill>
            ) : null}
            {canQuarantine && here === null && report.byPractice.length > 0 ? (
              <Type variant="caption">
                This practice has none of that {words.lot.toLowerCase()} on
                hand.
              </Type>
            ) : null}
          </Sheet>
        </div>
      ) : null}
    </div>
  );
}
