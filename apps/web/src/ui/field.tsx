import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  mono?: boolean;
  labelVisibility?: "visible" | "hidden";
} & Omit<ComponentProps<"input">, "children">;

export function Field({
  label,
  hint,
  error,
  mono = false,
  labelVisibility = "visible",
  className,
  id,
  ref,
  required,
  ...rest
}: FieldProps): ReactNode {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const invalid = Boolean(error);
  const describedBy = [hint ? hintId : null, invalid ? errorId : null].filter(
    (value): value is string => value !== null,
  );

  return (
    <div className={cn("min-w-0 max-w-full", className)}>
      <label
        htmlFor={fieldId}
        className={labelVisibility === "hidden" ? "sr-only" : "field-label"}
      >
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        required={required}
        className="field-control"
        {...(mono
          ? {
              "data-mono": "true" as const,
              autoCapitalize: "off" as const,
              autoCorrect: "off" as const,
              spellCheck: false,
            }
          : {})}
        {...rest}
        {...(describedBy.length > 0
          ? { "aria-describedby": describedBy.join(" ") }
          : {})}
        {...(invalid
          ? { "aria-invalid": true, "data-invalid": "true" as const }
          : {})}
      />
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {invalid ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
