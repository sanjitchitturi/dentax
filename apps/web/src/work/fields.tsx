import {
  useId,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "../ui";

export function SelectField({
  id,
  label,
  hint,
  error,
  children,
  ...rest
}: {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "children">) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(
    (item): item is string => item !== null,
  );
  return (
    <div className="min-w-0">
      <label className="field-label" htmlFor={fieldId}>
        {label}
      </label>
      <select
        id={fieldId}
        className="field-control"
        {...rest}
        {...(describedBy.length > 0
          ? { "aria-describedby": describedBy.join(" ") }
          : {})}
        {...(error
          ? { "aria-invalid": true as const, "data-invalid": "true" as const }
          : {})}
      >
        {children}
      </select>
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextAreaField({
  id,
  label,
  hint,
  error,
  ...rest
}: {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(
    (item): item is string => item !== null,
  );
  return (
    <div className="min-w-0">
      <label className="field-label" htmlFor={fieldId}>
        {label}
      </label>
      <textarea
        id={fieldId}
        className="field-control min-h-28 py-3"
        {...rest}
        {...(describedBy.length > 0
          ? { "aria-describedby": describedBy.join(" ") }
          : {})}
        {...(error
          ? { "aria-invalid": true as const, "data-invalid": "true" as const }
          : {})}
      />
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ChoiceButton({
  pressed,
  onClick,
  children,
  disabled = false,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "min-h-12 rounded-full border px-4 text-left font-sans text-label font-medium",
        pressed
          ? "border-accent bg-sheet text-accent"
          : "border-hairline bg-mist text-ink",
      )}
    >
      {children}
    </button>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: "alert" | "status";
  children: string;
}) {
  if (tone === "alert") {
    return (
      <p role="alert" className="field-error">
        {children}
      </p>
    );
  }
  return (
    <p role="status" className="font-sans text-body">
      {children}
    </p>
  );
}
