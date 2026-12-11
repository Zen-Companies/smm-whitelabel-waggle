// The app's tabs (design.md §4). Today is the home (T71). Each tab owns its paths: Contacts covers
// /contacts/… (People, Leads, Ad leads, Broadcasts), Teach Waggle /teach/… and Insights
// /insights/… (routes, 16 Nov; src/lib/routes.ts).

export type NavItem = {
  href: string;
  label: string;
  also?: readonly string[];
  /** A shorter word for the phone's bottom bar ("Teach" for Teach Waggle, HIG part 2, 8 Dec). */
  short?: string;
  /** Only in the computer's sidebar; a phone reaches it from the avatar menu (bar stays at 5). */
  desktopOnly?: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/today", label: "Today" },
  { href: "/inbox", label: "Inbox" },
  { href: "/contacts", label: "Contacts" },
  { href: "/posts", label: "Posts" },
  { href: "/teach", label: "Teach Waggle" },
  { href: "/insights", label: "Insights" },
];

/** Phone bottom tabs: the daily ones; Posts, Insights and Settings live under More. */
export const BOTTOM_TABS: readonly NavItem[] = [
  { href: "/today", label: "Today" },
  { href: "/inbox", label: "Inbox" },
  { href: "/contacts", label: "Contacts" },
  { href: "/teach", label: "Teach" },
  { href: "/more", label: "More", also: ["/posts", "/insights", "/settings"] },
];

/**
 * Combined onboarding, part 4 (decision 8, approved 5 Dec; QUIET_PATH_ENABLED): Walter's tabs.
 * Insights (named "Results" until HIG part 2, 8 Dec: the tab and the page share one name), Teach
 * Waggle the teach pages ("Teach" on the phone's bottom bar). A computer shows all eight in the
 * sidebar; a phone shows five at the bottom, with Automations and Settings under the avatar.
 * Automations has its own page after Posts (board "RAutomationsPage", approved 11 Dec).
 * Contacts is a tab again on a computer, after Inbox (11 Dec); a phone keeps it under the avatar.
 */
export const SHELL_TABS: readonly NavItem[] = [
  { href: "/today", label: "Today" },
  { href: "/inbox", label: "Inbox" },
  { href: "/contacts", label: "Contacts", desktopOnly: true },
  { href: "/posts", label: "Posts" },
  { href: "/automations", label: "Automations", desktopOnly: true },
  { href: "/insights", label: "Insights" },
  { href: "/teach", label: "Teach Waggle", short: "Teach" },
  { href: "/settings", label: "Settings", desktopOnly: true },
];

/** Pure: the tabs for the sidebar (desktop) or the bottom bar (phone, at most 5: design.md §9.6). */
export function shellTabs(place: "desktop" | "phone"): readonly NavItem[] {
  return place === "desktop" ? SHELL_TABS : SHELL_TABS.filter((t) => !t.desktopOnly);
}

/** Pure: the word a tab shows; the phone's bottom bar uses the short one when there is one. */
export function tabLabel(item: NavItem, place: "desktop" | "phone"): string {
  return place === "phone" ? (item.short ?? item.label) : item.label;
}

export function isActive(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.also ?? [])].some(
    (href) => pathname === href || pathname.startsWith(`${href}/`),
  );
}
