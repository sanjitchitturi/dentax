import { Sheet, Type } from "../ui";
import { formatMinor } from "../site/format";

export function BillMeter({
  currency,
  computedMinor,
  printedMinor,
  toleranceMinor,
  absoluteGapMinor,
  insideTolerance,
}: {
  currency: string;
  computedMinor: number;
  printedMinor: number;
  toleranceMinor: number;
  absoluteGapMinor: number;
  insideTolerance: boolean;
}) {
  return (
    <Sheet
      className={
        insideTolerance
          ? "grid gap-2 border-accent p-4"
          : "grid gap-2 border-warning bg-warning-wash p-4"
      }
    >
      <Type variant="label" tone={insideTolerance ? "accent" : "warning"}>
        {insideTolerance
          ? "Within the practice tolerance"
          : "Outside the practice tolerance"}
      </Type>
      <Type variant="mono" tone={insideTolerance ? "accent" : "warning"}>
        Computed {formatMinor(computedMinor, currency)}
      </Type>
      <Type variant="mono">Printed {formatMinor(printedMinor, currency)}</Type>
      <Type variant="caption">
        Gap {formatMinor(absoluteGapMinor, currency)}. Tolerance{" "}
        {formatMinor(toleranceMinor, currency)}.
      </Type>
    </Sheet>
  );
}
