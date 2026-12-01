import { useEffect, useState, type FormEvent } from "react";
import { Field, Pill, Section, Sheet, Type } from "../../ui";
import { api, messageOf } from "../../work/api";
import { Notice, SelectField } from "../../work/fields";
import { templateRoles } from "../../work/labels";
import {
  countryCodeError,
  currencyCodeError,
  parseNonNegativeInt,
} from "../../work/numbers";
import { loadPreferences, savePreferences } from "../../work/preferences";
import {
  countryForPreset,
  currencyForCountry,
  euCountries,
  gulfCountries,
  presetHint,
  presetOptions,
  type PresetId,
} from "../../work/regions";
import { parsePracticePayload, type PracticePublic } from "../../work/types";
import { setupPage } from "../content";
import { Closing, PageHero, RoutePill } from "../page";
import {
  boundedTextError,
  duplicateRoomsError,
  errorProp,
  legalNameError,
  passphraseError,
  pinError,
  roomFieldError,
  staffLabelError,
} from "../validate";

type SetupErrors = {
  legalName?: string;
  tradingName?: string;
  address?: string;
  state?: string;
  preset?: string;
  country?: string;
  currency?: string;
  usRate?: string;
  passphrase?: string;
  confirm?: string;
  staffLabel?: string;
  pin?: string;
  role?: string;
  rooms?: string;
};

type Progress = {
  practice: PracticePublic;
  staffDone: boolean;
  createdRooms: string[];
  usBasis: number | null;
  taxDone: boolean;
};

function isPreset(value: string): value is PresetId {
  return presetOptions.some((option) => option.id === value);
}

export function SetupPage() {
  const [legalName, setLegalName] = useState("");
  const [tradingName, setTradingName] = useState("");
  const [documentAddress, setDocumentAddress] = useState("");
  const [preset, setPreset] = useState("");
  const [country, setCountry] = useState("");
  const [currency, setCurrency] = useState("");
  const [stateName, setStateName] = useState("");
  const [usRate, setUsRate] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [staffLabel, setStaffLabel] = useState("");
  const [roleId, setRoleId] = useState("principal");
  const [showState, setShowState] = useState(false);
  const [pin, setPin] = useState("");
  const [rooms, setRooms] = useState<string[]>([""]);
  const [errors, setErrors] = useState<SetupErrors>({});
  const [roomErrors, setRoomErrors] = useState<Array<string | null>>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancel = false;
    void api("/api/session")
      .then(() => {
        if (!cancel) setTrusted(true);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  function choosePreset(next: string) {
    setPreset(next);
    setErrors({});
    setSummary(null);
    if (next === "uk") setCountry("GB");
    if (next === "us") setCountry("US");
    if (next === "in") setCountry("IN");
    if (next === "eu")
      setCountry((current) =>
        euCountries.some((item) => item.code === current) ? current : "IE",
      );
    if (next === "gulf")
      setCountry((current) =>
        gulfCountries.some((item) => item.code === current) ? current : "AE",
      );
  }

  function validate(): { usBasis: number | null } | null {
    const next: SetupErrors = {};
    const fieldMessages = rooms.map((room) => roomFieldError(room));
    const legalMessage = legalNameError(legalName);
    const tradingMessage = boundedTextError(tradingName, 200);
    const addressMessage = boundedTextError(documentAddress, 500);
    const passphraseMessage = passphraseError(passphrase);
    const staffMessage = staffLabelError(staffLabel);
    const pinMessage = pinError(pin, passphrase);
    const roomsMessage =
      rooms.length === 0
        ? "Add at least one room."
        : duplicateRoomsError(rooms);
    if (legalMessage) next.legalName = legalMessage;
    if (tradingMessage) next.tradingName = tradingMessage;
    if (addressMessage) next.address = addressMessage;
    if (!isPreset(preset)) next.preset = "Choose a region preset.";
    const stateMessage = boundedTextError(stateName, 80);
    if (stateMessage) next.state = stateMessage;
    if (passphraseMessage) next.passphrase = passphraseMessage;
    if (passphrase !== confirm)
      next.confirm = "Enter the same passphrase again.";
    if (staffMessage) next.staffLabel = staffMessage;
    if (pinMessage) next.pin = pinMessage;
    if (roomsMessage) next.rooms = roomsMessage;
    let usBasis: number | null = null;
    if (preset === "us" && usRate.trim() !== "") {
      usBasis = parseNonNegativeInt(usRate);
      if (usBasis === null)
        next.usRate = "Enter the state rate as a whole number of basis points.";
    }
    if (isPreset(preset)) {
      const resolved = countryForPreset(preset, country);
      if (
        (preset === "eu" || preset === "gulf" || preset === "custom") &&
        countryCodeError(resolved)
      ) {
        next.country = countryCodeError(resolved) ?? "Choose a country.";
      }
      if (!currencyForCountry(resolved) && preset === "custom") {
        const currencyMessage = currencyCodeError(currency);
        if (currencyMessage) next.currency = currencyMessage;
      }
    }
    setErrors(next);
    setRoomErrors(fieldMessages);
    const roomIndex = fieldMessages.findIndex((message) => message !== null);
    if (Object.keys(next).length > 0 || roomIndex >= 0) {
      setSummary("Some fields need attention.");
      const focusId = next.legalName
        ? "setup-legal-name"
        : next.preset
          ? "setup-region"
          : next.country
            ? "setup-country"
            : next.currency
              ? "setup-currency"
              : next.usRate
                ? "setup-us-rate"
                : next.state
                  ? "setup-state"
                  : next.passphrase
                    ? "setup-passphrase"
                    : next.confirm
                      ? "setup-confirm"
                      : next.staffLabel
                        ? "setup-staff"
                        : next.pin
                          ? "setup-pin"
                          : `setup-room-${String(Math.max(roomIndex, 0))}`;
      document.getElementById(focusId)?.focus();
      return null;
    }
    return { usBasis };
  }

  async function finish(current: Progress) {
    let next = current;
    if (!next.staffDone) {
      await api("/api/staff", {
        method: "POST",
        body: { label: staffLabel.trim(), roleId, pin: pin.trim() },
      });
      next = { ...next, staffDone: true };
      setProgress(next);
      setPin("");
    }
    for (const room of rooms.map((item) => item.trim())) {
      if (next.createdRooms.includes(room)) continue;
      await api("/api/rooms", { method: "POST", body: { name: room } });
      next = { ...next, createdRooms: [...next.createdRooms, room] };
      setProgress(next);
    }
    if (!next.taxDone && next.usBasis !== null) {
      await api("/api/tax-rates/us-state", {
        method: "POST",
        body: { basisPoints: next.usBasis },
      });
      next = { ...next, taxDone: true };
      setProgress(next);
    }
    setDone(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSummary(null);
    if (progress) {
      if (!progress.staffDone) {
        const staffMessage = staffLabelError(staffLabel);
        const pinMessage = pinError(pin, "");
        if (staffMessage || pinMessage) {
          setSummary(staffMessage ?? pinMessage);
          return;
        }
      }
      const invalidRoom = rooms.some((room) => roomFieldError(room) !== null);
      const roomMessage =
        duplicateRoomsError(rooms) ??
        (invalidRoom ? "Check the room names." : null);
      if (roomMessage) {
        setSummary(roomMessage);
        return;
      }
      setPending(true);
      try {
        await finish(progress);
      } catch (caught) {
        setSummary(messageOf(caught));
      } finally {
        setPending(false);
      }
      return;
    }

    const checked = validate();
    if (checked === null || !isPreset(preset)) return;
    const resolved = countryForPreset(preset, country);
    const known = currencyForCountry(resolved);
    const body: {
      country: string;
      passphrase: string;
      legalName: string;
      tradingName: string;
      documentAddress: string;
      state?: string;
      currency?: string;
    } = {
      country: resolved,
      passphrase,
      legalName: legalName.trim(),
      tradingName: tradingName.trim(),
      documentAddress: documentAddress.trim(),
    };
    if (stateName.trim() !== "") body.state = stateName.trim();
    if (!known) body.currency = currency.trim().toUpperCase();

    setPending(true);
    try {
      const created = parsePracticePayload(
        await api<unknown>("/api/practices", { method: "POST", body }),
      );
      savePreferences(created.id, loadPreferences(created.id));
      const next: Progress = {
        practice: created,
        staffDone: false,
        createdRooms: [],
        usBasis: checked.usBasis,
        taxDone: checked.usBasis === null,
      };
      setProgress(next);
      setPassphrase("");
      setConfirm("");
      await finish(next);
    } catch (caught) {
      setSummary(messageOf(caught));
    } finally {
      setPending(false);
    }
  }

  const created = progress?.practice ?? null;

  return (
    <>
      <PageHero page={setupPage} />
      <Section band="mist">
        <Sheet className="max-w-reading p-6 md:p-8">
          {done && created ? (
            <div className="grid gap-5">
              <Type as="h2" variant="title">
                Practice opened
              </Type>
              <Type variant="body">
                {created.legalName.trim() === ""
                  ? "The practice is open."
                  : `${created.legalName} is open.`}{" "}
                Sample materials were not loaded.
              </Type>
              <Field
                id="setup-code"
                label="Practice code"
                mono
                readOnly
                value={created.code}
                hint="Another browser uses this code with the passphrase."
              />
              <RoutePill to="/app">Continue to the lock screen</RoutePill>
            </div>
          ) : (
            <form className="grid gap-5" noValidate onSubmit={onSubmit}>
              {trusted && created === null ? (
                <Notice tone="status">
                  This browser already has a practice session. Opening a
                  practice replaces it.
                </Notice>
              ) : null}
              {summary ? <Notice tone="alert">{summary}</Notice> : null}
              {created ? (
                <Field
                  id="setup-code"
                  label="Practice code"
                  mono
                  readOnly
                  value={created.code}
                  hint="The practice exists. Finish the remaining steps, or continue and complete them in settings."
                />
              ) : null}
              {created === null ? (
                <>
                  <Field
                    id="setup-legal-name"
                    label="Legal name"
                    name="legal-name"
                    autoComplete="organization"
                    maxLength={200}
                    value={legalName}
                    hint="The practice chooses this name. Nothing is filled in for you."
                    onChange={(event) => setLegalName(event.target.value)}
                    {...(errorProp(errors.legalName) ?? {})}
                  />
                  <Field
                    id="setup-trading-name"
                    label="Trading name"
                    name="trading-name"
                    maxLength={200}
                    value={tradingName}
                    hint="Optional."
                    onChange={(event) => setTradingName(event.target.value)}
                    {...(errorProp(errors.tradingName) ?? {})}
                  />
                  <Field
                    id="setup-address"
                    label="Document address"
                    name="document-address"
                    maxLength={500}
                    value={documentAddress}
                    hint="Optional."
                    onChange={(event) => setDocumentAddress(event.target.value)}
                    {...(errorProp(errors.address) ?? {})}
                  />
                  <SelectField
                    id="setup-region"
                    label="Region preset"
                    hint={presetHint(preset)}
                    value={preset}
                    onChange={(event) => choosePreset(event.target.value)}
                    {...(errors.preset ? { error: errors.preset } : {})}
                  >
                    <option value="">Choose a region</option>
                    {presetOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </SelectField>
                  {preset === "eu" ? (
                    <SelectField
                      id="setup-country"
                      label="Country"
                      value={country}
                      onChange={(event) => setCountry(event.target.value)}
                      {...(errors.country ? { error: errors.country } : {})}
                    >
                      {euCountries.map((item) => (
                        <option key={item.code} value={item.code}>
                          {item.name}
                        </option>
                      ))}
                    </SelectField>
                  ) : null}
                  {preset === "gulf" ? (
                    <SelectField
                      id="setup-country"
                      label="Country"
                      value={country}
                      onChange={(event) => setCountry(event.target.value)}
                      {...(errors.country ? { error: errors.country } : {})}
                    >
                      {gulfCountries.map((item) => (
                        <option key={item.code} value={item.code}>
                          {item.name}
                        </option>
                      ))}
                    </SelectField>
                  ) : null}
                  {preset === "custom" ? (
                    <Field
                      id="setup-country"
                      label="Country code"
                      name="country"
                      maxLength={2}
                      mono
                      value={country}
                      onChange={(event) =>
                        setCountry(event.target.value.toUpperCase())
                      }
                      {...(errorProp(errors.country) ?? {})}
                    />
                  ) : null}
                  {preset === "custom" && !currencyForCountry(country) ? (
                    <Field
                      id="setup-currency"
                      label="Currency"
                      name="currency"
                      maxLength={3}
                      mono
                      value={currency}
                      hint="Three letters."
                      onChange={(event) =>
                        setCurrency(event.target.value.toUpperCase())
                      }
                      {...(errorProp(errors.currency) ?? {})}
                    />
                  ) : null}
                  {preset === "us" || preset === "in" || showState ? (
                    <Field
                      id="setup-state"
                      label={
                        preset === "in" ? "Practice state" : "State or region"
                      }
                      name="state"
                      maxLength={80}
                      value={stateName}
                      hint={
                        preset === "in"
                          ? "Optional. India GST uses it when a delivery is posted."
                          : "Optional."
                      }
                      onChange={(event) => setStateName(event.target.value)}
                      {...(errorProp(errors.state) ?? {})}
                    />
                  ) : (
                    <Pill variant="quiet" onClick={() => setShowState(true)}>
                      Add a state or region
                    </Pill>
                  )}
                  {preset === "us" ? (
                    <Field
                      id="setup-us-rate"
                      label="State sales tax, basis points"
                      name="us-rate"
                      inputMode="numeric"
                      value={usRate}
                      hint="Optional. 100 basis points is 1 percent. Leave blank to keep the rows at 0."
                      onChange={(event) => setUsRate(event.target.value)}
                      {...(errorProp(errors.usRate) ?? {})}
                    />
                  ) : null}
                  <Field
                    id="setup-passphrase"
                    label="Practice passphrase"
                    type="password"
                    name="passphrase"
                    autoComplete="new-password"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={200}
                    value={passphrase}
                    hint="The owner secret. At least 8 characters. It is separate from the staff PIN."
                    onChange={(event) => setPassphrase(event.target.value)}
                    {...(errorProp(errors.passphrase) ?? {})}
                  />
                  <Field
                    id="setup-confirm"
                    label="Confirm passphrase"
                    type="password"
                    name="confirm-passphrase"
                    autoComplete="new-password"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={200}
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    {...(errorProp(errors.confirm) ?? {})}
                  />
                </>
              ) : null}
              {!progress?.staffDone ? (
                <>
                  <Field
                    id="setup-staff"
                    label="Staff label"
                    name="staff-label"
                    autoComplete="off"
                    maxLength={80}
                    value={staffLabel}
                    hint="The first label on the staff list. A legal name is not required."
                    onChange={(event) => setStaffLabel(event.target.value)}
                    {...(errorProp(errors.staffLabel) ?? {})}
                  />
                  <SelectField
                    id="setup-role"
                    label="Role"
                    value={roleId}
                    onChange={(event) => setRoleId(event.target.value)}
                  >
                    {templateRoles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.title}
                      </option>
                    ))}
                  </SelectField>
                  {roleId === "dental-nurse" ? (
                    <Type variant="caption">
                      A dental nurse does not see settings. Choose Principal
                      Dentist if this practice needs them.
                    </Type>
                  ) : null}
                  <Field
                    id="setup-pin"
                    label="PIN"
                    type="password"
                    name="pin"
                    inputMode="numeric"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={6}
                    value={pin}
                    hint="4 to 6 digits for this staff label."
                    onChange={(event) => setPin(event.target.value)}
                    {...(errorProp(errors.pin) ?? {})}
                  />
                </>
              ) : (
                <Type variant="body">The first staff label is saved.</Type>
              )}
              <fieldset className="grid gap-4">
                <legend className="field-label">Rooms</legend>
                <Type variant="caption">Name each stock location.</Type>
                {rooms.map((room, index) => {
                  const saved =
                    progress?.createdRooms.includes(room.trim()) ?? false;
                  return (
                    <div key={`room-${String(index)}`} className="grid gap-3">
                      <Field
                        id={`setup-room-${String(index)}`}
                        label={`Room ${String(index + 1)}`}
                        name={`room-${String(index + 1)}`}
                        maxLength={80}
                        value={room}
                        readOnly={saved}
                        onChange={(event) =>
                          setRooms((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index ? event.target.value : item,
                            ),
                          )
                        }
                        {...(errorProp(roomErrors[index]) ?? {})}
                      />
                      {rooms.length > 1 && !saved ? (
                        <Pill
                          variant="quiet"
                          onClick={() => {
                            setRooms((current) =>
                              current.filter(
                                (_, itemIndex) => itemIndex !== index,
                              ),
                            );
                            setRoomErrors([]);
                          }}
                        >
                          Remove room {index + 1}
                        </Pill>
                      ) : null}
                    </div>
                  );
                })}
                {errors.rooms ? (
                  <p className="field-error" role="alert">
                    {errors.rooms}
                  </p>
                ) : null}
                {rooms.length < 24 ? (
                  <Pill
                    variant="quiet"
                    onClick={() => setRooms((current) => [...current, ""])}
                  >
                    Add a room
                  </Pill>
                ) : null}
              </fieldset>
              <Pill type="submit" disabled={pending}>
                {pending
                  ? "Opening the practice"
                  : created
                    ? "Finish setup"
                    : "Open a practice"}
              </Pill>
              {created ? (
                <RoutePill to="/app">Continue to the lock screen</RoutePill>
              ) : null}
            </form>
          )}
        </Sheet>
      </Section>
      <Closing page={setupPage} />
    </>
  );
}
