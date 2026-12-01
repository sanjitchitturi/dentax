import { useState, type ChangeEvent, type FormEvent } from "react";
import { formatBasisPoints } from "../site/format";
import { boundedTextError, legalNameError } from "../site/validate";
import { Field, Pill, Type } from "../ui";
import { api, resourcePath } from "./api";
import { SelectField, Notice, TextAreaField } from "./fields";
import { Mark } from "./icons";
import { canManageStock, practiceTitle } from "./labels";
import {
  countryCodeError,
  currencyCodeError,
  parseNonNegativeInt,
} from "./numbers";
import {
  countryForPreset,
  currencyForCountry,
  euCountries,
  gulfCountries,
  presetForCountry,
  presetHint,
  presetOptions,
  type PresetId,
} from "./regions";
import {
  SettingsSection,
  runOwned,
  type SettingsLists,
} from "./settings-shared";
import { useWork } from "./session";
import {
  parseCatalogCount,
  parsePracticePayload,
  type PracticePatch,
  type TaxRateRecord,
} from "./types";

export function RecordSettings({ lists }: { lists: SettingsLists }) {
  const { workspace } = useWork();
  if (workspace === null) return null;
  const canEdit = canManageStock(workspace.session, workspace.roles);
  return (
    <>
      <IdentityForm />
      <RegionForm lists={lists} />
      <TaxForm rates={lists.taxRates} reload={lists.reload} />
      <CatalogActions canEdit={canEdit} />
    </>
  );
}

function IdentityForm() {
  const { workspace, preferences, setPreferences, refresh, expireOwner } =
    useWork();
  const practice = workspace?.practice;
  const [legalName, setLegalName] = useState(practice?.legalName ?? "");
  const [tradingName, setTradingName] = useState(practice?.tradingName ?? "");
  const [documentAddress, setDocumentAddress] = useState(
    practice?.documentAddress ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (practice === undefined) return null;
  const title = practiceTitle(practice);

  function onLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      file.type !== "image/png" &&
      file.type !== "image/jpeg" &&
      file.type !== "image/webp"
    ) {
      setLogoError("Use a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 350_000) {
      setLogoError("Use an image under 350 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (
        typeof result !== "string" ||
        !/^data:image\/(png|jpeg|webp);base64,/i.test(result)
      ) {
        setLogoError("That image could not be read.");
        return;
      }
      setPreferences({ ...preferences, logoDataUrl: result });
      setLogoError(null);
    };
    reader.readAsDataURL(file);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const legalMessage = legalNameError(legalName);
    const tradingMessage = boundedTextError(tradingName, 200);
    const addressMessage = boundedTextError(documentAddress, 500);
    if (legalMessage || tradingMessage || addressMessage) {
      setError(
        legalMessage ??
          tradingMessage ??
          addressMessage ??
          "Some fields need attention.",
      );
      return;
    }
    setPending(true);
    const patch: PracticePatch = {
      legalName: legalName.trim(),
      tradingName: tradingName.trim(),
      documentAddress: documentAddress.trim(),
    };
    const ok = await runOwned(expireOwner, setError, async () => {
      const saved = parsePracticePayload(
        await api<unknown>("/api/practice", { method: "PATCH", body: patch }),
      );
      setLegalName(saved.legalName);
      setTradingName(saved.tradingName);
      setDocumentAddress(saved.documentAddress);
      await refresh();
    });
    setPending(false);
    if (ok) setStatus("Names and address saved.");
  }

  return (
    <SettingsSection
      title="Names"
      hint="A practice logo is optional and stays on this browser."
    >
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {status ? <Notice tone="status">{status}</Notice> : null}
        <div className="flex items-center gap-4">
          <Mark logoUrl={preferences.logoDataUrl} title={title} />
          <Type variant="caption">
            {preferences.logoDataUrl ? "Practice logo" : "Dentax logo"}
          </Type>
        </div>
        <Field
          id="settings-legal-name"
          label="Legal name"
          name="legal-name"
          maxLength={200}
          value={legalName}
          onChange={(event) => setLegalName(event.target.value)}
        />
        <Field
          id="settings-trading-name"
          label="Trading name"
          name="trading-name"
          maxLength={200}
          value={tradingName}
          hint="Optional. Shown when it differs from the legal name."
          onChange={(event) => setTradingName(event.target.value)}
        />
        <TextAreaField
          id="settings-address"
          label="Document address"
          name="document-address"
          maxLength={500}
          value={documentAddress}
          hint="Optional."
          onChange={(event) => setDocumentAddress(event.target.value)}
        />
        <div>
          <label className="field-label" htmlFor="settings-logo">
            Logo
          </label>
          <input
            id="settings-logo"
            className="field-control"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={onLogo}
          />
          <p className="field-hint">
            PNG, JPEG, or WebP under 350 KB. Removing it returns to the
            monogram.
          </p>
          {logoError ? (
            <p className="field-error" role="alert">
              {logoError}
            </p>
          ) : null}
        </div>
        {preferences.logoDataUrl ? (
          <Pill
            variant="quiet"
            onClick={() => {
              setPreferences({ ...preferences, logoDataUrl: null });
            }}
          >
            Remove logo
          </Pill>
        ) : null}
        <Pill type="submit" disabled={pending}>
          {pending ? "Saving names" : "Save names"}
        </Pill>
      </form>
    </SettingsSection>
  );
}

function RegionForm({ lists }: { lists: SettingsLists }) {
  const { workspace, refresh, expireOwner } = useWork();
  const practice = workspace?.practice;
  const [preset, setPreset] = useState<PresetId>(
    presetForCountry(practice?.country ?? ""),
  );
  const [country, setCountry] = useState(practice?.country ?? "");
  const [currency, setCurrency] = useState(practice?.currency ?? "");
  const [stateName, setStateName] = useState(practice?.state ?? "");
  const [tolerance, setTolerance] = useState(
    String(practice?.billToleranceMinor ?? ""),
  );
  const [exponent, setExponent] = useState(
    String(practice?.minorUnitExponent ?? "2"),
  );
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (practice === undefined) return null;

  function choosePreset(next: PresetId) {
    setPreset(next);
    setError(null);
    if (next === "uk") setCountry("GB");
    if (next === "us") setCountry("US");
    if (next === "in") setCountry("IN");
    if (next === "eu" && !euCountries.some((item) => item.code === country))
      setCountry("IE");
    if (next === "gulf" && !gulfCountries.some((item) => item.code === country))
      setCountry("AE");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolved = countryForPreset(preset, country);
    if (preset === "custom" && countryCodeError(resolved)) {
      setError(countryCodeError(resolved));
      return;
    }
    if ((preset === "eu" || preset === "gulf") && resolved === "") {
      setError("Choose a country.");
      return;
    }
    const known = currencyForCountry(resolved);
    const toleranceValue = parseNonNegativeInt(tolerance);
    if (toleranceValue === null) {
      setError("Enter the bill tolerance as a whole number of minor units.");
      return;
    }
    const patch: PracticePatch = {
      country: resolved,
      state: stateName.trim(),
      billToleranceMinor: toleranceValue,
    };
    if (!known) {
      const currencyMessage = currencyCodeError(currency);
      if (currencyMessage) {
        setError(currencyMessage);
        return;
      }
      patch.currency = currency.trim().toUpperCase();
      const exponentValue = parseNonNegativeInt(exponent);
      if (exponentValue === null || exponentValue > 3) {
        setError("Enter a minor unit exponent from 0 to 3.");
        return;
      }
      patch.minorUnitExponent = exponentValue;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      const saved = parsePracticePayload(
        await api<unknown>("/api/practice", { method: "PATCH", body: patch }),
      );
      setPreset(presetForCountry(saved.country));
      setCountry(saved.country);
      setCurrency(saved.currency);
      setStateName(saved.state);
      setTolerance(String(saved.billToleranceMinor));
      setExponent(String(saved.minorUnitExponent));
      await refresh();
      await lists.reload();
    });
    setPending(false);
    if (ok)
      setStatus(
        "Region saved. A country change replaces the tax rows with that preset.",
      );
  }

  const resolved = countryForPreset(preset, country);
  const known = currencyForCountry(resolved);

  return (
    <SettingsSection title="Region" hint={presetHint(preset)}>
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {status ? <Notice tone="status">{status}</Notice> : null}
        <SelectField
          id="settings-preset"
          label="Region preset"
          value={preset}
          onChange={(event) => choosePreset(event.target.value as PresetId)}
        >
          {presetOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </SelectField>
        {preset === "eu" ? (
          <SelectField
            id="settings-eu-country"
            label="Country"
            value={country}
            onChange={(event) => setCountry(event.target.value)}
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
            id="settings-gulf-country"
            label="Country"
            value={country}
            onChange={(event) => setCountry(event.target.value)}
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
            id="settings-country-code"
            label="Country code"
            name="country"
            maxLength={2}
            mono
            value={country}
            onChange={(event) => setCountry(event.target.value.toUpperCase())}
          />
        ) : null}
        {known ? (
          <Type variant="body">Currency {known}.</Type>
        ) : (
          <Field
            id="settings-currency"
            label="Currency"
            name="currency"
            maxLength={3}
            mono
            value={currency}
            hint="Three letters. Required when the country has no preset."
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          />
        )}
        {!known ? (
          <Field
            id="settings-exponent"
            label="Minor unit exponent"
            name="minor-unit-exponent"
            inputMode="numeric"
            value={exponent}
            hint="0 to 3. Preset countries keep their own exponent."
            onChange={(event) => setExponent(event.target.value)}
          />
        ) : null}
        <Field
          id="settings-state"
          label="State or region"
          name="state"
          maxLength={80}
          value={stateName}
          hint={
            resolved === "IN"
              ? "India GST compares this state with the supplier state on a delivery."
              : resolved === "US"
                ? "Optional. The sales tax rate is set with the tax rows."
                : "Optional."
          }
          onChange={(event) => setStateName(event.target.value)}
        />
        <Field
          id="settings-tolerance"
          label="Bill tolerance in minor units"
          name="bill-tolerance"
          inputMode="numeric"
          value={tolerance}
          hint="The default is 5 minor units."
          onChange={(event) => setTolerance(event.target.value)}
        />
        <Type variant="caption">
          Saving a different country replaces the tax rows with that country's
          preset.
        </Type>
        <Pill type="submit" disabled={pending}>
          {pending ? "Saving region" : "Save region"}
        </Pill>
      </form>
    </SettingsSection>
  );
}

function TaxForm({
  rates,
  reload,
}: {
  rates: readonly TaxRateRecord[];
  reload: () => Promise<void>;
}) {
  const { workspace, expireOwner } = useWork();
  const country = workspace?.practice.country ?? "";
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [usRate, setUsRate] = useState("");
  const missing = (["medicine", "standard"] as const).filter(
    (category) => !rates.some((rate) => rate.category === category),
  );
  const [addCategory, setAddCategory] = useState<(typeof missing)[number]>(
    missing[0] ?? "standard",
  );
  const [addLabel, setAddLabel] = useState("");
  const [addPoints, setAddPoints] = useState("");
  const [addComponent, setAddComponent] = useState<"VAT" | "sales_tax">(
    country === "US" ? "sales_tax" : "VAT",
  );

  async function saveRate(rate: TaxRateRecord) {
    const value = parseNonNegativeInt(
      drafts[rate.id] ?? String(rate.basisPoints),
    );
    if (value === null) {
      setError("Enter basis points as a whole number.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api(resourcePath("/api/tax-rates", rate.id), {
        method: "PATCH",
        body: { basisPoints: value },
      });
      await reload();
    });
    setPending(false);
    if (ok) setStatus(`${rate.label} saved at ${formatBasisPoints(value)}.`);
  }

  async function applyUs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = parseNonNegativeInt(usRate);
    if (value === null) {
      setError("Enter the state rate as a whole number of basis points.");
      return;
    }
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/tax-rates/us-state", {
        method: "POST",
        body: { basisPoints: value },
      });
      await reload();
    });
    setPending(false);
    if (ok) {
      setDrafts({});
      setStatus(`State rate applied at ${formatBasisPoints(value)}.`);
    }
  }

  async function addRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addLabel.trim() === "" || addLabel.trim().length > 80) {
      setError("Enter a tax label of 80 characters or fewer.");
      return;
    }
    const value = parseNonNegativeInt(addPoints);
    if (value === null) {
      setError("Enter basis points as a whole number.");
      return;
    }
    const category = missing.includes(addCategory) ? addCategory : missing[0];
    if (category === undefined) return;
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      await api("/api/tax-rates", {
        method: "POST",
        body: {
          category,
          label: addLabel.trim(),
          basisPoints: value,
          component: addComponent,
        },
      });
      await reload();
    });
    setPending(false);
    if (ok) {
      setAddLabel("");
      setAddPoints("");
      setStatus("Tax rate added.");
    }
  }

  return (
    <SettingsSection
      title="Tax rates"
      hint="Rates are basis points. 100 basis points is 1 percent. The practice can edit every filled row."
    >
      <div className="grid gap-5">
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {status ? <Notice tone="status">{status}</Notice> : null}
        {rates.length === 0 ? (
          <Type variant="body">This practice has no tax rows yet.</Type>
        ) : null}
        {rates.map((rate) => {
          const draft = drafts[rate.id] ?? String(rate.basisPoints);
          const parsed = parseNonNegativeInt(draft);
          return (
            <div
              key={rate.id}
              className="grid gap-3 border-t border-hairline pt-4"
            >
              <Type variant="label">
                {rate.category === "medicine" ? "Medicine" : "Standard"}:{" "}
                {rate.label}
              </Type>
              <Type variant="caption">
                {rate.component === "VAT" ? "VAT" : "Sales tax"}
                {parsed === null ? "" : `, ${formatBasisPoints(parsed)}`}
              </Type>
              <Field
                id={`tax-${rate.id}`}
                label="Basis points"
                inputMode="numeric"
                value={draft}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [rate.id]: event.target.value,
                  }))
                }
              />
              <Pill
                type="button"
                disabled={pending}
                onClick={() => void saveRate(rate)}
              >
                Save {rate.label}
              </Pill>
            </div>
          );
        })}
        {country === "US" ? (
          <form className="grid gap-4" noValidate onSubmit={applyUs}>
            <Field
              id="settings-us-rate"
              label="State sales tax, basis points"
              inputMode="numeric"
              value={usRate}
              hint="Applies the same rate to the United States medicine and standard rows."
              onChange={(event) => setUsRate(event.target.value)}
            />
            <Pill type="submit" disabled={pending}>
              Apply state rate
            </Pill>
          </form>
        ) : null}
        {missing.length > 0 ? (
          <form className="grid gap-4" noValidate onSubmit={addRate}>
            <Type variant="label">Add a tax rate</Type>
            <SelectField
              id="settings-tax-category"
              label="Category"
              value={
                missing.includes(addCategory)
                  ? addCategory
                  : (missing[0] ?? "standard")
              }
              onChange={(event) =>
                setAddCategory(
                  event.target.value === "medicine" ? "medicine" : "standard",
                )
              }
            >
              {missing.map((category) => (
                <option key={category} value={category}>
                  {category === "medicine" ? "Medicine" : "Standard"}
                </option>
              ))}
            </SelectField>
            <Field
              id="settings-tax-label"
              label="Label"
              maxLength={80}
              value={addLabel}
              onChange={(event) => setAddLabel(event.target.value)}
            />
            <Field
              id="settings-tax-points"
              label="Basis points"
              inputMode="numeric"
              value={addPoints}
              onChange={(event) => setAddPoints(event.target.value)}
            />
            <SelectField
              id="settings-tax-component"
              label="Component"
              value={addComponent}
              onChange={(event) =>
                setAddComponent(
                  event.target.value === "sales_tax" ? "sales_tax" : "VAT",
                )
              }
            >
              <option value="VAT">VAT</option>
              <option value="sales_tax">Sales tax</option>
            </SelectField>
            <Pill type="submit" disabled={pending}>
              Add tax rate
            </Pill>
          </form>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function CatalogActions({ canEdit }: { canEdit: boolean }) {
  const { workspace, expireOwner } = useWork();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const practice = workspace?.practice;
  if (practice === undefined) return null;
  const practiceCode = practice.code;

  async function onStarter() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      const count = parseCatalogCount(
        await api<unknown>("/api/catalog/starter", { method: "POST" }),
      );
      setStatus(
        `Starter materials loaded. The catalog returned ${String(count)} items.`,
      );
    });
    setPending(false);
    if (!ok) setStatus(null);
  }

  async function onExport() {
    setPending(true);
    const ok = await runOwned(expireOwner, setError, async () => {
      const payload = await api<unknown>("/api/export");
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dentax-${practiceCode}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    });
    setPending(false);
    if (ok) setStatus("The practice file downloaded.");
  }

  return (
    <SettingsSection
      title="Catalog and export"
      hint="Starter materials load only when this button is pressed. The export is the practice file, and it needs the owner passphrase."
    >
      <div className="grid gap-4">
        {error ? <Notice tone="alert">{error}</Notice> : null}
        {status ? <Notice tone="status">{status}</Notice> : null}
        {canEdit ? (
          <Pill disabled={pending} onClick={() => void onStarter()}>
            {pending ? "Working" : "Load starter materials"}
          </Pill>
        ) : (
          <Type variant="caption">This label cannot change the catalog.</Type>
        )}
        <Pill
          variant="quiet"
          disabled={pending}
          onClick={() => void onExport()}
        >
          Export practice file
        </Pill>
      </div>
    </SettingsSection>
  );
}
