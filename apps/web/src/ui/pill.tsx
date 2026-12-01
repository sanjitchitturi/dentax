import { type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";

export type PillVariant = "primary" | "quiet" | "ghost";

type PillShared = {
  variant?: PillVariant;
};

type PillLinkProps = PillShared &
  Omit<ComponentProps<"a">, "href"> & {
    href: string;
  };

type PillButtonProps = PillShared &
  Omit<ComponentProps<"button">, "href"> & {
    href?: never;
  };

export type PillProps = PillLinkProps | PillButtonProps;

function isLink(props: PillProps): props is PillLinkProps {
  return typeof props.href === "string";
}

export function Pill(props: PillProps): ReactNode {
  if (isLink(props)) {
    const { variant = "primary", className, href, children, ...rest } = props;
    return (
      <a
        href={href}
        data-variant={variant}
        className={cn("pill", className)}
        {...rest}
      >
        {children}
      </a>
    );
  }

  const {
    variant = "primary",
    className,
    type = "button",
    children,
    ...rest
  } = props;
  return (
    <button
      type={type}
      data-variant={variant}
      className={cn("pill", className)}
      {...rest}
    >
      {children}
    </button>
  );
}
