import { type ReactNode } from "react";
import { cn } from "./cn";
import { layoutClass } from "./layout";

export function Section({
  id,
  band = "paper",
  width = "app",
  className,
  children,
}: {
  id?: string;
  band?: "paper" | "mist" | "ink";
  width?: "app" | "reading";
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      {...(id ? { id } : {})}
      className={cn(
        layoutClass.section,
        band === "paper" && "bg-paper text-ink",
        band === "mist" && "bg-mist text-ink",
        band === "ink" && "bg-ink text-paper",
        className,
      )}
    >
      <div className={width === "app" ? layoutClass.app : layoutClass.reading}>
        {children}
      </div>
    </section>
  );
}
