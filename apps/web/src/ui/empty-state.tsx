import { type ReactNode } from "react";
import { cn } from "./cn";
import { Sheet } from "./sheet";
import { Type } from "./type-scale";

export function EmptyState({
  title,
  description,
  action,
  align = "start",
  titleAs = "h2",
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  align?: "start" | "center";
  titleAs?: "h2" | "h3";
  className?: string;
}) {
  return (
    <Sheet
      className={cn(
        "flex flex-col gap-5 px-6 py-10 md:px-8 md:py-12",
        align === "center"
          ? "items-center text-center"
          : "items-start text-left",
        className,
      )}
    >
      <Type as={titleAs} variant="title">
        {title}
      </Type>
      {description ? (
        <Type variant="reading" tone="secondary" className="max-w-reading">
          {description}
        </Type>
      ) : null}
      {action}
    </Sheet>
  );
}
