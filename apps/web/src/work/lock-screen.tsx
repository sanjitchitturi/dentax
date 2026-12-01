import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { passphraseError } from "../site/validate";
import { Dialog, EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { ApiError, api, messageOf, pinFailureText, resourcePath } from "./api";
import { practiceTitle, roleTitle } from "./labels";
import { Mark } from "./icons";
import { Notice } from "./fields";
import { useWork } from "./session";

export function LockScreen() {
  const navigate = useNavigate();
  const { workspace, preferences, signInPin, elevate, lock, forget } =
    useWork();
  const [staffId, setStaffId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [clearId, setClearId] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [clearError, setClearError] = useState<string | null>(null);
  const [clearPending, setClearPending] = useState(false);
  const [forgetOpen, setForgetOpen] = useState(false);
  const [forgetError, setForgetError] = useState<string | null>(null);

  if (workspace === null) return null;
  const { practice, staff } = workspace;
  const title = practiceTitle(practice);
  const selected = staff.find((person) => person.id === staffId) ?? null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected === null) {
      setError("Choose a staff label.");
      document.getElementById("lock-staff")?.focus();
      return;
    }
    if (selected.locked) {
      setError("This staff chip is locked until the owner clears it.");
      return;
    }
    if (!/^\d{4,6}$/.test(pin.trim())) {
      setError("Use 4 to 6 digits.");
      document.getElementById("lock-pin")?.focus();
      return;
    }
    setPending(true);
    setError(null);
    try {
      await signInPin(selected.id, pin.trim());
      setPin("");
    } catch (caught) {
      setPin("");
      setError(
        caught instanceof ApiError ? pinFailureText(caught) : messageOf(caught),
      );
    } finally {
      setPending(false);
    }
  }

  async function onClear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (clearId === null) return;
    const passphraseMessage = passphraseError(passphrase);
    if (passphraseMessage) {
      setClearError(passphraseMessage);
      return;
    }
    setClearPending(true);
    setClearError(null);
    try {
      await elevate(passphrase);
      await api(resourcePath("/api/staff", clearId) + "/clear-lock", {
        method: "POST",
      });
      setClearId(null);
      setPassphrase("");
      await lock();
    } catch (caught) {
      setClearError(messageOf(caught));
    } finally {
      setClearPending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-reading flex-col justify-center page-x py-10">
      <Sheet className="grid gap-6 p-6 md:p-8">
        <div className="flex items-center gap-4">
          <Mark logoUrl={preferences.logoDataUrl} title={title} />
          <div>
            <Type as="h1" variant="title">
              {title}
            </Type>
            <Type variant="caption">
              Choose a staff label, then enter that label's PIN.
            </Type>
          </div>
        </div>
        {staff.length === 0 ? (
          <EmptyState
            title="No staff label yet"
            description="The owner passphrase opens settings, where a label and PIN can be added."
          />
        ) : (
          <form className="grid gap-5" noValidate onSubmit={onSubmit}>
            {error ? <Notice tone="alert">{error}</Notice> : null}
            <div
              id="lock-staff"
              className="grid gap-3"
              role="group"
              aria-label="Staff"
            >
              {staff.map((person) => {
                const pressed = person.id === staffId;
                return (
                  <button
                    key={person.id}
                    type="button"
                    aria-pressed={pressed}
                    className={
                      person.locked
                        ? "flex min-h-12 flex-col items-start justify-center rounded-sheet border border-quarantine bg-quarantine-wash px-4 py-3 text-left text-quarantine"
                        : pressed
                          ? "flex min-h-12 flex-col items-start justify-center rounded-sheet border border-accent bg-sheet px-4 py-3 text-left text-ink"
                          : "flex min-h-12 flex-col items-start justify-center rounded-sheet border border-hairline bg-sheet px-4 py-3 text-left text-ink"
                    }
                    onClick={() => {
                      setStaffId(person.id);
                      setError(null);
                    }}
                  >
                    <span className="font-sans text-label font-medium">
                      {person.label}
                    </span>
                    <span className="font-sans text-caption text-secondary">
                      {roleTitle({
                        id: person.roleId,
                        label: person.roleLabel,
                      })}
                    </span>
                    {person.locked ? (
                      <span className="font-sans text-caption">Locked</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {selected?.locked ? (
              <div className="grid gap-3">
                <p
                  role="status"
                  className="font-sans text-body text-quarantine"
                >
                  This staff chip is locked until the owner clears it.
                </p>
                <Pill variant="quiet" onClick={() => setClearId(selected.id)}>
                  Clear lock
                </Pill>
              </div>
            ) : null}
            <Field
              id="lock-pin"
              label="PIN"
              type="password"
              name="pin"
              inputMode="numeric"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={6}
              value={pin}
              hint="4 to 6 digits for the chosen label."
              onChange={(event) => {
                setPin(event.target.value);
                setError(null);
              }}
            />
            <Pill type="submit" disabled={pending || selected?.locked === true}>
              {pending ? "Checking the PIN" : "Unlock"}
            </Pill>
          </form>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Pill
            variant="quiet"
            onClick={() => {
              navigate("/app/settings");
            }}
          >
            Owner settings
          </Pill>
          <Pill variant="ghost" onClick={() => setForgetOpen(true)}>
            Use a different practice
          </Pill>
        </div>
        <Type variant="mono">{practice.code}</Type>
        <Type variant="caption">
          Another browser trusts this device with the practice code and the
          passphrase.
        </Type>
      </Sheet>
      <Dialog
        open={clearId !== null}
        title="Clear a locked label"
        onClose={() => {
          if (clearPending) return;
          setClearId(null);
          setPassphrase("");
          setClearError(null);
        }}
      >
        <form className="grid gap-5" noValidate onSubmit={onClear}>
          {clearError ? <Notice tone="alert">{clearError}</Notice> : null}
          <Type variant="body">
            The owner passphrase clears the lock. The screen then returns to the
            staff labels.
          </Type>
          <Field
            id="lock-clear-passphrase"
            label="Practice passphrase"
            type="password"
            name="passphrase"
            autoComplete="current-password"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={200}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <Pill type="submit" disabled={clearPending}>
            {clearPending ? "Clearing the lock" : "Clear lock"}
          </Pill>
        </form>
      </Dialog>
      <Dialog
        open={forgetOpen}
        title="Use a different practice"
        onClose={() => {
          setForgetOpen(false);
          setForgetError(null);
        }}
      >
        <div className="grid gap-5">
          {forgetError ? <Notice tone="alert">{forgetError}</Notice> : null}
          <Type variant="body">
            This browser will need the practice code and passphrase again.
          </Type>
          <Pill
            onClick={() => {
              void forget().catch((caught: unknown) =>
                setForgetError(messageOf(caught)),
              );
            }}
          >
            Forget this device
          </Pill>
        </div>
      </Dialog>
    </div>
  );
}
