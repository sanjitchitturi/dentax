import { useEffect, useState, type FormEvent } from "react";
import { capabilities, type Capability } from "@dentax/domain";
import { Dialog, Field, Pill, Type } from "../ui";
import { pinError, staffLabelError } from "../site/validate";
import { api, resourcePath } from "./api";
import { ChoiceButton, Notice, SelectField } from "./fields";
import { capabilityInfo, roleTitle, sortRoles } from "./labels";
import { SettingsSection, runOwned } from "./settings-shared";
import { useWork } from "./session";
import type { RoleRecord, StaffPublic } from "./types";

export function PeopleSettings() {
  const { workspace } = useWork();
  if (workspace === null) return null;
  return (
    <>
      <StaffEditor
        staff={workspace.staff}
        roles={workspace.roles}
        currentStaffId={workspace.session.staff?.id ?? null}
      />
      <RoleEditor roles={sortRoles(workspace.roles)} />
    </>
  );
}

function StaffEditor({
  staff,
  roles,
  currentStaffId,
}: {
  staff: readonly StaffPublic[];
  roles: readonly RoleRecord[];
  currentStaffId: string | null;
}) {
  const { refresh, expireOwner } = useWork();
  const [label, setLabel] = useState("");
  const [roleId, setRoleId] = useState(
    roles.some((role) => role.id === "principal")
      ? "principal"
      : (roles[0]?.id ?? ""),
  );
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const labelMessage = staffLabelError(label);
    const pinMessage = pinError(pin, "");
    if (labelMessage || pinMessage) {
      setError(labelMessage ?? pinMessage ?? "Some fields need attention.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/staff", {
        method: "POST",
        body: { label: label.trim(), roleId, pin: pin.trim() },
      });
      setLabel("");
      setPin("");
      await refresh();
    });
    setPending(false);
    if (!ok) return;
  }

  return (
    <SettingsSection
      title="Staff"
      hint="A label, a role, and a PIN. A legal name is not required. Five failed PINs lock that label until it is cleared here."
    >
      <div className="grid gap-4">
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {staff.length === 0 ? (
          <Type variant="body">No staff labels yet.</Type>
        ) : null}
        {staff.map((person) => (
          <StaffRow
            key={person.id}
            person={person}
            roles={roles}
            current={person.id === currentStaffId}
          />
        ))}
        <form
          className="grid gap-4 border-t border-hairline pt-4"
          noValidate
          onSubmit={onAdd}
        >
          <Type variant="label">New label</Type>
          <Field
            id="settings-new-staff"
            label="Staff label"
            maxLength={80}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <RoleSelect
            id="settings-new-staff-role"
            roles={roles}
            value={roleId}
            onChange={setRoleId}
          />
          <Field
            id="settings-new-staff-pin"
            label="PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            hint="4 to 6 digits."
            onChange={(event) => setPin(event.target.value)}
          />
          <Pill type="submit" disabled={pending || roles.length === 0}>
            Add staff label
          </Pill>
        </form>
      </div>
    </SettingsSection>
  );
}

function StaffRow({
  person,
  roles,
  current,
}: {
  person: StaffPublic;
  roles: readonly RoleRecord[];
  current: boolean;
}) {
  const { refresh, expireOwner } = useWork();
  const [label, setLabel] = useState(person.label);
  const [roleId, setRoleId] = useState(person.roleId);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setLabel(person.label);
    setRoleId(person.roleId);
  }, [person.label, person.roleId]);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const labelMessage = staffLabelError(label);
    const pinMessage = pin.trim() === "" ? null : pinError(pin, "");
    if (labelMessage || pinMessage) {
      setError(labelMessage ?? pinMessage ?? "Some fields need attention.");
      return;
    }
    const patch: { label: string; roleId: string; pin?: string } = {
      label: label.trim(),
      roleId,
    };
    if (pin.trim() !== "") patch.pin = pin.trim();
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/staff", person.id), {
        method: "PATCH",
        body: patch,
      });
      setPin("");
      await refresh();
    });
    setPending(false);
    if (!ok) return;
  }

  async function onClear() {
    setPending(true);
    await runOwned(expireOwner, setError, async () => {
      await api(`${resourcePath("/api/staff", person.id)}/clear-lock`, {
        method: "POST",
      });
      await refresh();
    });
    setPending(false);
  }

  async function onDelete() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/staff", person.id), { method: "DELETE" });
      await refresh();
    });
    setPending(false);
    if (ok) setConfirming(false);
  }

  return (
    <form
      className="grid gap-3 border-t border-hairline pt-4"
      noValidate
      onSubmit={onSave}
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {person.locked ? (
        <Notice tone="status">
          This staff chip is locked until the owner clears it.
        </Notice>
      ) : null}
      <Field
        id={`staff-${person.id}-label`}
        label="Staff label"
        maxLength={80}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <RoleSelect
        id={`staff-${person.id}-role`}
        roles={roles}
        value={roleId}
        onChange={setRoleId}
      />
      <Type variant="caption">
        Shown as {roleTitle({ id: person.roleId, label: person.roleLabel })}.
      </Type>
      <Field
        id={`staff-${person.id}-pin`}
        label="New PIN"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={pin}
        hint="Leave blank to keep the current PIN."
        onChange={(event) => setPin(event.target.value)}
      />
      <div className="flex flex-wrap gap-3">
        <Pill type="submit" variant="quiet" disabled={pending}>
          Save label
        </Pill>
        {person.locked ? (
          <Pill
            variant="quiet"
            disabled={pending}
            onClick={() => void onClear()}
          >
            Clear lock
          </Pill>
        ) : null}
        {current ? (
          <Type variant="caption">
            Sign in with another label before removing this one.
          </Type>
        ) : (
          <Pill
            variant="ghost"
            disabled={pending}
            onClick={() => setConfirming(true)}
          >
            Remove label
          </Pill>
        )}
      </div>
      <Dialog
        open={confirming}
        title="Remove this staff label"
        onClose={() => setConfirming(false)}
      >
        <div className="grid gap-5">
          <Type variant="body">
            Remove {person.label}. Activity already recorded stays in the log.
          </Type>
          <Pill disabled={pending} onClick={() => void onDelete()}>
            Remove label
          </Pill>
        </div>
      </Dialog>
    </form>
  );
}

function RoleSelect({
  id,
  roles,
  value,
  onChange,
}: {
  id: string;
  roles: readonly RoleRecord[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SelectField
      id={id}
      label="Role"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {sortRoles(roles).map((role) => (
        <option key={role.id} value={role.id}>
          {roleTitle(role)}
        </option>
      ))}
    </SelectField>
  );
}

function RoleEditor({ roles }: { roles: readonly RoleRecord[] }) {
  return (
    <SettingsSection
      title="Roles"
      hint="The templates are Principal Dentist, Associate Dentist, Practice Manager, and Dental Nurse. A custom role can turn capabilities on or off. At least one capability is required."
    >
      <div className="grid gap-6">
        {roles.map((role) => (
          <RoleCard key={role.id} role={role} />
        ))}
        <CustomRole />
      </div>
    </SettingsSection>
  );
}

function RoleCard({ role }: { role: RoleRecord }) {
  const { refresh, expireOwner } = useWork();
  const [label, setLabel] = useState(role.label);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => setLabel(role.label), [role.label]);
  const template = roleTitle(role) !== role.label;

  async function saveLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (label.trim() === "" || label.trim().length > 80) {
      setError("Enter a role label of 80 characters or fewer.");
      return;
    }
    setPending(true);
    await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/roles", role.id), {
        method: "PATCH",
        body: { label: label.trim() },
      });
      await refresh();
    });
    setPending(false);
  }

  async function toggle(capability: Capability) {
    const next = role.capabilities.includes(capability)
      ? role.capabilities.filter((item) => item !== capability)
      : [...role.capabilities, capability];
    const ordered = capabilities.filter((item) => next.includes(item));
    if (ordered.length === 0) {
      setError("Keep at least one capability.");
      return;
    }
    setPending(true);
    await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/roles", role.id), {
        method: "PATCH",
        body: { capabilities: ordered },
      });
      await refresh();
    });
    setPending(false);
  }

  return (
    <form
      className="grid gap-4 border-t border-hairline pt-4"
      noValidate
      onSubmit={saveLabel}
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Type variant="caption">
        {role.id.startsWith("custom-")
          ? "Custom role"
          : template
            ? `Template: ${roleTitle(role)}`
            : "Template"}
      </Type>
      <Field
        id={`role-${role.id}-label`}
        label="Label"
        maxLength={80}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <div
        className="flex flex-wrap gap-3"
        role="group"
        aria-label={`${role.label} capabilities`}
      >
        {capabilityInfo.map((item) => (
          <ChoiceButton
            key={item.id}
            pressed={role.capabilities.includes(item.id)}
            disabled={pending}
            onClick={() => void toggle(item.id)}
          >
            {item.label}
          </ChoiceButton>
        ))}
      </div>
      <Pill type="submit" variant="quiet" disabled={pending}>
        Save role label
      </Pill>
    </form>
  );
}

function CustomRole() {
  const { refresh, expireOwner } = useWork();
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState<Capability[]>(["stock.view"]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggle(capability: Capability) {
    setSelected((current) =>
      current.includes(capability)
        ? current.filter((item) => item !== capability)
        : [...current, capability],
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (label.trim() === "" || label.trim().length > 80) {
      setError("Enter a role label of 80 characters or fewer.");
      return;
    }
    const ordered = capabilities.filter((item) => selected.includes(item));
    if (ordered.length === 0) {
      setError("Keep at least one capability.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/roles", {
        method: "POST",
        body: { label: label.trim(), capabilities: ordered },
      });
      setLabel("");
      setSelected(["stock.view"]);
      await refresh();
    });
    setPending(false);
    if (!ok) return;
  }

  return (
    <form
      className="grid gap-4 border-t border-hairline pt-4"
      noValidate
      onSubmit={onSubmit}
    >
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Type variant="label">Custom role</Type>
      <Field
        id="settings-custom-role"
        label="Label"
        maxLength={80}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <div
        className="flex flex-wrap gap-3"
        role="group"
        aria-label="Custom role capabilities"
      >
        {capabilityInfo.map((item) => (
          <ChoiceButton
            key={item.id}
            pressed={selected.includes(item.id)}
            disabled={pending}
            onClick={() => toggle(item.id)}
          >
            {item.label}
          </ChoiceButton>
        ))}
      </div>
      <Pill type="submit" disabled={pending}>
        Add custom role
      </Pill>
    </form>
  );
}
