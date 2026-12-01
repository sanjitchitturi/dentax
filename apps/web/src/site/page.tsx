import { type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { cn, Section, Type } from "../ui";
import type { PageCopy } from "./content";

export function RoutePill({
  to,
  children,
  variant = "primary",
  className,
}: {
  to: string;
  children: ReactNode;
  variant?: "primary" | "quiet" | "ghost";
  className?: string;
}) {
  const { pathname, hash } = useLocation();
  const current = to === pathname || to === `${pathname}${hash}`;
  return (
    <Link
      to={to}
      data-variant={variant}
      className={cn("pill w-full sm:w-auto", className)}
      {...(current ? { "aria-current": "page" as const } : {})}
    >
      {children}
    </Link>
  );
}

export function PageHero({
  page,
  children,
}: {
  page: PageCopy;
  children?: ReactNode;
}) {
  return (
    <Section>
      <div className="max-w-reading">
        <Type as="p" variant="label" tone="accent">
          {page.kicker}
        </Type>
        <Type variant="display" className="mt-4">
          {page.title}
        </Type>
        <Type variant="reading" tone="secondary" className="mt-6">
          {page.lede}
        </Type>
        {children ? (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {children}
          </div>
        ) : null}
      </div>
    </Section>
  );
}

export function Closing({ page }: { page: PageCopy }) {
  return (
    <Section band="ink">
      <div className="max-w-reading">
        <Type variant="headline">{page.closingTitle}</Type>
        <Type variant="reading" className="mt-6">
          {page.closingLede}
        </Type>
        <div className="mt-8">
          <RoutePill to={page.closingHref} variant="quiet">
            {page.closingLabel}
          </RoutePill>
        </div>
      </div>
    </Section>
  );
}
