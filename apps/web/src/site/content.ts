export type PageCopy = {
  kicker: string;
  title: string;
  lede: string;
  closingTitle: string;
  closingLede: string;
  closingHref: string;
  closingLabel: string;
};

export const setupPage: PageCopy = {
  kicker: "Shared-device setup",
  title: "Set up a practice device",
  lede: "Choose the practice region, add the rooms and set up the first staff PIN.",
  closingTitle: "Sign in on another device",
  closingLede:
    "Use the practice code and passphrase to trust a new browser. Each staff member unlocks it with their own PIN.",
  closingHref: "/signin",
  closingLabel: "Shared-device sign-in",
};
