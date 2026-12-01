import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { Type } from "./type-scale";
import { useOverlay } from "./use-overlay";

export function Sheet({
  as = "div",
  elevated = false,
  className,
  id,
  children,
}: {
  as?: "div" | "section" | "article" | "aside";
  elevated?: boolean;
  className?: string;
  id?: string;
  children: ReactNode;
}) {
  const Tag = as;

  return (
    <Tag
      className={cn("sheet", className)}
      {...(id === undefined ? {} : { id })}
      {...(elevated ? { "data-elevated": "true" } : {})}
    >
      {children}
    </Tag>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  closeLabel = "Close",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlay(open, onClose, panelRef);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="overlay-inset fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="rise relative z-10 flex max-h-full min-h-0 w-full max-w-reading flex-col"
      >
        <Sheet
          elevated
          className="max-h-full overflow-y-auto overscroll-contain p-6 md:p-8"
        >
          <div className="sticky top-0 z-10 mb-5 flex items-start justify-between gap-4 bg-sheet pb-2">
            <Type as="h2" id={titleId} variant="title" className="min-w-0">
              {title}
            </Type>
            <button
              className="glass-control dismiss shrink-0"
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          {children}
        </Sheet>
      </div>
    </div>,
    document.body,
  );
}
