import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { api, messageOf } from "./api";
import { Notice } from "./fields";
import { loadGroup, type GroupView } from "./clinic";
import { practiceTitle } from "./labels";
import { useWork } from "./session";
import { SettingsSection, runOwned } from "./settings-shared";

export function GroupSettings() {
  const { workspace, expireOwner } = useWork();
  const [group, setGroup] = useState<GroupView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    loadGroup()
      .then((next) => {
        if (!live) return;
        setGroup(next);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!live) return;
        setError(messageOf(caught));
        setGroup(null);
      });
    return () => {
      live = false;
    };
  }, [workspace]);

  if (workspace === null) return null;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === "") {
      setError("Enter a group name.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/groups", { method: "POST", body: { name: name.trim() } });
      setGroup(await loadGroup());
      setName("");
    });
    setPending(false);
    if (!ok) return;
  }

  async function join(event: FormEvent) {
    event.preventDefault();
    if (code.trim() === "") {
      setError("Enter a group code.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/groups/join", {
        method: "POST",
        body: { code: code.trim() },
      });
      setGroup(await loadGroup());
      setCode("");
    });
    setPending(false);
    if (!ok) return;
  }

  async function leave() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/group", { method: "DELETE" });
      setGroup(null);
      setCopied(null);
    });
    setPending(false);
    if (!ok) return;
  }

  return (
    <SettingsSection
      title="Group"
      hint="A group is a record of member practices. It can move stock between them. Each practice keeps its own catalog, rooms, tax, and PINs."
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {group === undefined ? (
        <Type variant="body">Loading the group.</Type>
      ) : null}
      {group === null ? (
        <div className="grid gap-6">
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => void create(event)}
          >
            <Field
              label="New group name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Pill type="submit" disabled={pending}>
              Create a group
            </Pill>
          </form>
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => void join(event)}
          >
            <Field
              label="Group code"
              mono
              maxLength={16}
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
            <Pill type="submit" variant="quiet" disabled={pending}>
              Join with a code
            </Pill>
          </form>
        </div>
      ) : null}
      {group ? (
        <div className="grid gap-4">
          <Type variant="label">{group.name}</Type>
          {group.code ? (
            <div className="flex flex-wrap items-center gap-3">
              <Type variant="mono">{group.code}</Type>
              <Pill
                variant="quiet"
                onClick={() => {
                  const value = group.code;
                  if (value === null || navigator.clipboard === undefined)
                    return;
                  void navigator.clipboard.writeText(value).then(
                    () => setCopied("Code copied."),
                    () => setCopied(null),
                  );
                }}
              >
                Copy code
              </Pill>
            </div>
          ) : null}
          {copied ? <Notice tone="status">{copied}</Notice> : null}
          {group.members.length === 0 ? (
            <EmptyState title="No members" />
          ) : null}
          {group.members.map((member) => (
            <Sheet key={member.practiceId} className="grid gap-1 p-4">
              <Type variant="label">{practiceTitle(member)}</Type>
              <Type variant="mono">{member.code}</Type>
            </Sheet>
          ))}
          <Pill variant="quiet" disabled={pending} onClick={() => void leave()}>
            Leave the group
          </Pill>
          <Type variant="caption">
            Leaving removes this practice. The last practice to leave removes
            the group.
          </Type>
        </div>
      ) : null}
    </SettingsSection>
  );
}
