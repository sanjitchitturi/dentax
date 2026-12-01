/** Tailwind `md`: 768px when the root font size is 16px. */
export const tabletRem = 48;

/** Tailwind `xl`: 1280px when the root font size is 16px. */
export const desktopRem = 80;

export const layoutClass = {
  pageX: "page-x",
  app: "mx-auto w-full max-w-app page-x",
  reading: "mx-auto w-full max-w-reading page-x",
  section: "section-y anchor-offset",
} as const;
