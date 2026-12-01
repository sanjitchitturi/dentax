import { useEffect, useState, type FormEvent } from "react";
import { Pill, Type } from "../ui";
import { ChoiceButton, Notice, SelectField } from "./fields";
import { prefixError } from "./numbers";
import {
  actionWords,
  autoLockChoices,
  dashboardCards,
  lotWords,
  roomWords,
  supplierWords,
  type ActionWord,
  type LotWord,
  type RoomWord,
  type SupplierWord,
} from "./preferences";
import { SettingsSection } from "./settings-shared";
import { useWork } from "./session";

export function LocalSettings() {
  const { preferences, setPreferences } = useWork();
  const [prefix, setPrefix] = useState(preferences.documentPrefix);
  const [prefixMessage, setPrefixMessage] = useState<string | null>(null);
  const [prefixStatus, setPrefixStatus] = useState<string | null>(null);

  useEffect(
    () => setPrefix(preferences.documentPrefix),
    [preferences.documentPrefix],
  );

  function onPrefix(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = prefixError(prefix);
    if (message) {
      setPrefixMessage(message);
      setPrefixStatus(null);
      return;
    }
    setPreferences({ ...preferences, documentPrefix: prefix.trim() });
    setPrefixMessage(null);
    setPrefixStatus("Document prefix saved on this browser.");
  }

  return (
    <>
      <SettingsSection
        title="Words"
        hint="These words are kept for this practice on this browser. Later screens will use them."
      >
        <div className="grid gap-4">
          <SelectField
            id="settings-room-word"
            label="Room"
            value={preferences.roomWord}
            onChange={(event) =>
              setPreferences({
                ...preferences,
                roomWord: event.target.value as RoomWord,
              })
            }
          >
            {roomWords.map((word) => (
              <option key={word} value={word}>
                {word}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="settings-lot-word"
            label="Lot"
            value={preferences.lotWord}
            onChange={(event) =>
              setPreferences({
                ...preferences,
                lotWord: event.target.value as LotWord,
              })
            }
          >
            {lotWords.map((word) => (
              <option key={word} value={word}>
                {word}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="settings-action-word"
            label="Dispense"
            value={preferences.actionWord}
            onChange={(event) =>
              setPreferences({
                ...preferences,
                actionWord: event.target.value as ActionWord,
              })
            }
          >
            {actionWords.map((word) => (
              <option key={word} value={word}>
                {word}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="settings-supplier-word"
            label="Supplier"
            value={preferences.supplierWord}
            onChange={(event) =>
              setPreferences({
                ...preferences,
                supplierWord: event.target.value as SupplierWord,
              })
            }
          >
            {supplierWords.map((word) => (
              <option key={word} value={word}>
                {word}
              </option>
            ))}
          </SelectField>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Auto-lock"
        hint="The screen locks after this many quiet minutes. The choice is kept for this practice on this browser."
      >
        <div
          role="radiogroup"
          aria-labelledby="auto-lock-label"
          className="flex flex-wrap gap-3"
        >
          <span id="auto-lock-label" className="sr-only">
            Auto-lock
          </span>
          {autoLockChoices.map((minutes) => (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={preferences.autoLockMinutes === minutes}
              className={
                preferences.autoLockMinutes === minutes
                  ? "min-h-12 rounded-full border border-accent bg-sheet px-4 font-sans text-label font-medium text-accent"
                  : "min-h-12 rounded-full border border-hairline bg-mist px-4 font-sans text-label font-medium text-ink"
              }
              onClick={() =>
                setPreferences({ ...preferences, autoLockMinutes: minutes })
              }
            >
              {minutes} minutes
            </button>
          ))}
        </div>
      </SettingsSection>
      <SettingsSection
        title="Document prefix"
        hint="Used later on documents prepared from this workstation. Letters, digits, and hyphens, up to 12."
      >
        <form className="grid gap-4" noValidate onSubmit={onPrefix}>
          {prefixMessage ? <Notice tone="alert">{prefixMessage}</Notice> : null}
          {prefixStatus ? <Notice tone="status">{prefixStatus}</Notice> : null}
          <label className="field-label" htmlFor="settings-prefix">
            Prefix
          </label>
          <input
            id="settings-prefix"
            className="field-control"
            data-mono="true"
            maxLength={12}
            autoCapitalize="off"
            spellCheck={false}
            value={prefix}
            onChange={(event) => {
              setPrefix(event.target.value);
              setPrefixMessage(null);
            }}
          />
          <Pill type="submit">Save prefix</Pill>
        </form>
      </SettingsSection>
      <SettingsSection
        title="Dashboard cards"
        hint="Hidden cards stay off the home screen."
      >
        <div className="flex flex-wrap gap-3">
          {dashboardCards.map((card) => (
            <ChoiceButton
              key={card.id}
              pressed={preferences.dashboard[card.id]}
              onClick={() =>
                setPreferences({
                  ...preferences,
                  dashboard: {
                    ...preferences.dashboard,
                    [card.id]: !preferences.dashboard[card.id],
                  },
                })
              }
            >
              {card.label}
            </ChoiceButton>
          ))}
        </div>
      </SettingsSection>
      <SettingsSection
        title="Barcodes"
        hint="Each switch is kept for this practice on this browser. This page does not open the camera."
      >
        <div className="flex flex-wrap gap-3">
          <ChoiceButton
            pressed={preferences.barcodeWedge}
            onClick={() =>
              setPreferences({
                ...preferences,
                barcodeWedge: !preferences.barcodeWedge,
              })
            }
          >
            Barcode wedge
          </ChoiceButton>
          <ChoiceButton
            pressed={preferences.barcodeCamera}
            onClick={() =>
              setPreferences({
                ...preferences,
                barcodeCamera: !preferences.barcodeCamera,
              })
            }
          >
            Camera
          </ChoiceButton>
        </div>
        <Type variant="caption">
          The camera switch stays off until the practice turns it on.
        </Type>
      </SettingsSection>
      <SettingsSection
        title="Tones"
        hint="A short tone plays after a dispense. A lower tone plays when the material crosses its reorder point. Nothing is loaded from an audio file."
      >
        <ChoiceButton
          pressed={preferences.tonesMuted}
          onClick={() =>
            setPreferences({
              ...preferences,
              tonesMuted: !preferences.tonesMuted,
            })
          }
        >
          Mute tones
        </ChoiceButton>
      </SettingsSection>
    </>
  );
}
