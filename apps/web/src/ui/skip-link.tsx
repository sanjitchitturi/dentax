import { type ReactNode } from "react";
import { cn } from "./cn";

export function SkipLink({
  href = "#main",
  children = "Skip to content",
  className,
}: {
  href?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <a href={href} className={cn("skip-link", className)}>
      {children}
    </a>
  );
}

export function Main({
  id = "main",
  children,
  className,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <main
      id={id}
      tabIndex={-1}
      className={cn("anchor-offset focus-visible:outline-none", className)}
    >
      {children}
    </main>
  );
}
