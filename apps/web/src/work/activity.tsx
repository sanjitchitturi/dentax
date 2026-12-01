import { useEffect, useState } from "react";
import { EmptyState, Sheet, Type } from "../ui";
import { formatInstant } from "../site/format";
import { api, messageOf } from "./api";
import { actionText } from "./actions";
import { sessionCan, useWords } from "./access";
import { Notice } from "./fields";
import { loadAudit, roomName, type AuditEvent } from "./clinic";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { parseRooms, type RoomRecord } from "./types";

export function ActivityPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, noteReachable, reportFailure } = useClinical();
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([loadAudit(), api<unknown>("/api/rooms").then(parseRooms)])
      .then(([nextEvents, nextRooms]) => {
        if (!live) return;
        setEvents(nextEvents);
        setRooms(nextRooms);
        setError(null);
        noteReachable();
      })
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [workspace, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "stock.view")) {
    return (
      <EmptyState
        title="Activity is hidden"
        description="This role cannot view stock."
      />
    );
  }
  if (events === null && error === null)
    return <Type variant="body">Loading activity.</Type>;
  if (events === null)
    return (
      <EmptyState
        title="Activity did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const ordered = [...events].reverse();

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Activity
        </Type>
        <Type variant="body" tone="secondary">
          Append-only. Time, staff label, role, {words.room.toLowerCase()}, and
          action.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {ordered.length === 0 ? (
        <EmptyState
          title="No activity yet"
          description="Posts on this practice will appear here."
        />
      ) : null}
      <div className="print-cards grid gap-3 print:hidden">
        {ordered.map((event) => (
          <Sheet key={event.id} className="grid gap-1 p-4">
            <Type variant="label">{actionText(event.action, words)}</Type>
            <Type variant="caption">
              {formatInstant(event.at)} · {event.staffLabel} · {event.roleLabel}{" "}
              · {event.roomId ? roomName(rooms, event.roomId) : "No room"}
            </Type>
          </Sheet>
        ))}
      </div>
      <table className="report-table hidden print:table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Staff</th>
            <th>Role</th>
            <th>{words.room}</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((event) => (
            <tr key={event.id}>
              <td>{formatInstant(event.at)}</td>
              <td>{event.staffLabel}</td>
              <td>{event.roleLabel}</td>
              <td>
                {event.roomId ? roomName(rooms, event.roomId) : "No room"}
              </td>
              <td>{actionText(event.action, words)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
