import { createElement, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "./cn";

export type TypeVariant =
  | "display"
  | "headline"
  | "title"
  | "section"
  | "reading"
  | "body"
  | "label"
  | "caption"
  | "mono";

export type TypeTone =
  | "inherit"
  | "ink"
  | "secondary"
  | "accent"
  | "warning"
  | "quarantine"
  | "paper";

export type TypeTag =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "p"
  | "span"
  | "div"
  | "label"
  | "dd"
  | "dt"
  | "li";

const variantClass: Record<TypeVariant, string> = {
  display: "font-serif text-display text-balance",
  headline: "font-serif text-headline text-balance",
  title: "font-sans text-title font-medium text-balance",
  section: "font-sans text-section font-medium",
  reading: "font-reading text-reading text-pretty",
  body: "font-sans text-body",
  label: "font-sans text-label font-medium",
  caption: "font-sans text-caption",
  mono: "font-mono text-mono tabular-nums",
};

const toneClass: Record<TypeTone, string> = {
  inherit: "text-inherit",
  ink: "text-ink",
  secondary: "text-secondary",
  accent: "text-accent",
  warning: "text-warning",
  quarantine: "text-quarantine",
  paper: "text-paper",
};

const defaultTone: Record<TypeVariant, TypeTone> = {
  display: "inherit",
  headline: "inherit",
  title: "inherit",
  section: "inherit",
  reading: "inherit",
  body: "inherit",
  label: "inherit",
  caption: "secondary",
  mono: "inherit",
};

const defaultTag: Record<TypeVariant, TypeTag> = {
  display: "h1",
  headline: "h2",
  title: "h2",
  section: "h3",
  reading: "p",
  body: "p",
  label: "span",
  caption: "p",
  mono: "span",
};

type TypeProps = {
  as?: TypeTag;
  variant?: TypeVariant;
  tone?: TypeTone;
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "className" | "children" | "color">;

export function Type({
  as,
  variant = "body",
  tone,
  className,
  children,
  ...rest
}: TypeProps) {
  const Tag = as ?? defaultTag[variant];

  return createElement(
    Tag,
    {
      className: cn(
        "max-w-full break-words",
        variantClass[variant],
        toneClass[tone ?? defaultTone[variant]],
        className,
      ),
      ...rest,
    },
    children,
  );
}
