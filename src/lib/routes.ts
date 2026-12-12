// Where each page and section lives (routes, 16 Nov): places are paths, filters stay `?`.
//
//   /contacts (People) · /contacts/people · /contacts/leads · /contacts/ad-leads · /contacts/broadcasts
//   /teach (Overview) · /teach/business-info · /teach/lab
//   /automations (Chat) · /automations?view=mine (My automations) · /automations/new
//   /inbox (For you) · /inbox/answered · /inbox/hidden          (?item= ?by= ?q= stay query)
//   /insights (Overview) · /insights/work · /insights/posts · /insights/audience   (?period= …)
//   /settings (Connected accounts) · /settings/<section>
//   /orgs/settings (Team) · /orgs/settings/<section>
//
// The old addresses (?section=, ?tab=, /leads, /knowledge-base, /teach/automations, /lab, /analytics)
// forward here through `legacyPath`, used by the proxy. Pure.

/** Request header the proxy sets to the page asked for (pathname and query). */
export const PATH_HEADER = "x-waggle-path";

/** Settings sections, in the order of the side menu. */
export const SETTINGS_SECTIONS = [
  "account",
  "general",
  "team",
  "billing",
  "accounts",
  "notifications",
  "business",
  // T88: Settings › Google listing, while a Google Business Profile is connected.
  "google",
  // Ignore a person (approved 9 Dec): Settings › Ignored people, under the business.
  "ignored",
  "ai-assistants",
  "whatsapp",
  "phone",
  "messaging",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export const DEFAULT_SETTINGS_SECTION: SettingsSection = "accounts";

export function isSettingsSection(value: string | undefined): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value ?? "");
}

type Query = Record<string, string | number | undefined | null>;

function withQuery(path: string, query: Query = {}, hash = ""): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return `${path}${s ? `?${s}` : ""}${hash}`;
}

/** `/settings/accounts?connected=bluesky` */
export function settingsHref(section: SettingsSection, query?: Query, hash = ""): string {
  return withQuery(`/settings/${section}`, query, hash);
}

/** Organization settings sections (the page outside a brand). */
export const ORG_SETTINGS_SECTIONS = ["account", "general", "team", "billing"] as const;
export type OrgSettingsSection = (typeof ORG_SETTINGS_SECTIONS)[number];
export const DEFAULT_ORG_SETTINGS_SECTION: OrgSettingsSection = "team";

export function isOrgSettingsSection(value: string | undefined): value is OrgSettingsSection {
  return (ORG_SETTINGS_SECTIONS as readonly string[]).includes(value ?? "");
}

export function orgSettingsHref(section: OrgSettingsSection): string {
  return `/orgs/settings/${section}`;
}

/** Insights sections; Overview is the bare /insights. */
export const INSIGHTS_SECTIONS = ["overview", "work", "posts", "audience"] as const;
export type InsightsSection = (typeof INSIGHTS_SECTIONS)[number];

export function isInsightsSection(value: string | undefined): value is InsightsSection {
  return (INSIGHTS_SECTIONS as readonly string[]).includes(value ?? "");
}

export function insightsHref(section: InsightsSection = "overview", query?: Query): string {
  return withQuery(section === "overview" ? "/insights" : `/insights/${section}`, query);
}

/** Inbox tabs as places. The "ignored" tab is called Hidden. */
export type InboxTabKey = "for_you" | "answered" | "ignored";
const INBOX_PATHS: Record<InboxTabKey, string> = {
  for_you: "/inbox",
  answered: "/inbox/answered",
  ignored: "/inbox/hidden",
};

export function inboxHref(tab: InboxTabKey = "for_you", query?: Query): string {
  return withQuery(INBOX_PATHS[tab], query);
}

/** Old ?tab= values, including the older To approve / Needs you / Sent names. */
function legacyInboxTab(value: string | null): InboxTabKey {
  if (value === "answered" || value === "sent") return "answered";
  if (value === "ignored" || value === "hidden") return "ignored";
  return "for_you";
}

/** Teach Waggle's parts. */
export const TEACH_BUSINESS_INFO = "/teach/business-info";
export const TEACH_LAB = "/teach/lab";

/**
 * Automations has its own page (board "RAutomationsPage", approved 11 Dec), no longer a Teach
 * Waggle tab: the chat (bare), My automations (`?view=mine`) and Build one step by step (/new).
 */
export const AUTOMATIONS = "/automations";
export type AutomationsView = "chat" | "mine" | "new";

export function automationsHref(view: AutomationsView = "chat", query?: Query, hash = ""): string {
  if (view === "new") return withQuery(`${AUTOMATIONS}/new`, query, hash);
  return withQuery(AUTOMATIONS, view === "mine" ? { view: "mine", ...query } : query, hash);
}

/** The old kind tabs' names (/teach/automations/comment, ?kind=flows…): all open My automations. */
export const OLD_AUTOMATION_KINDS = ["comment", "comments", "flows", "sequences", "links"] as const;

/**
 * Pure: where an old Automations address lives now. /teach/automations[/…] and the older
 * /automations?kind= move to /automations, keeping the query (?view, ?followups; the browser
 * keeps #follow-ups). Null for an address that's already current.
 */
function legacyAutomationsPath(path: string, search: URLSearchParams): string | null {
  const TEACH = "/teach/automations";
  if (path === AUTOMATIONS) {
    if (!search.has("kind")) return null;
    return automationsHref("mine", rest(search, ["kind", "view"]));
  }
  if (path !== TEACH && !path.startsWith(`${TEACH}/`)) return null;
  const sub = path.slice(TEACH.length + 1);
  if (!sub) {
    if (search.has("kind")) return automationsHref("mine", rest(search, ["kind", "view"]));
    return withQuery(AUTOMATIONS, rest(search, []));
  }
  if ((OLD_AUTOMATION_KINDS as readonly string[]).includes(sub)) {
    return automationsHref("mine", rest(search, ["view"]));
  }
  return withQuery(`${AUTOMATIONS}/${sub}`, rest(search, []));
}

export function businessInfoHref(topic?: string): string {
  return withQuery(TEACH_BUSINESS_INFO, { topic });
}

export const CONTACTS_LEADS = "/contacts/leads";

export function leadsHref(query?: Query): string {
  return withQuery(CONTACTS_LEADS, query);
}

/** The query minus some keys, as a plain object. */
function rest(search: URLSearchParams, drop: string[]): Query {
  const out: Query = {};
  for (const [k, v] of search) if (!drop.includes(k)) out[k] = v;
  return out;
}

/**
 * Pure: where an old address lives now, or null when it's already current. Keeps every query
 * value the new page still reads (item, by, q, topic, period, email, connected…).
 */
export function legacyPath(pathname: string, search: URLSearchParams): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";

  // Onboarding's pages renamed (2 Dec): connect → catch up → reply → connect more. Old links
  // (emails, a connect already on its way back) keep their query.
  const RENAMED: Record<string, string> = {
    "/welcome": "/connect",
    "/missed": "/catch-up",
    "/missed/answer": "/catch-up/reply",
    "/add-accounts": "/connect-more",
  };
  if (RENAMED[path]) return withQuery(RENAMED[path], rest(search, []));

  if (path === "/leads") return withQuery(CONTACTS_LEADS, rest(search, []));
  if (path === "/leads/export") return withQuery(`${CONTACTS_LEADS}/export`, rest(search, []));

  if (path === "/knowledge-base") return withQuery(TEACH_BUSINESS_INFO, rest(search, []));
  const automations = legacyAutomationsPath(path, search);
  if (automations) return automations;
  if (path === "/lab") return withQuery(TEACH_LAB, rest(search, []));

  if (path === "/analytics" || path === "/analytics/posts.csv") {
    if (path === "/analytics/posts.csv") return withQuery("/insights/posts.csv", rest(search, []));
    const section = search.get("section") ?? undefined;
    return insightsHref(
      isInsightsSection(section) ? section : "overview",
      rest(search, ["section"]),
    );
  }

  if (path === "/settings" && search.has("section")) {
    const section = search.get("section") ?? undefined;
    if (section === "replies") return "/teach#replies";
    return withQuery(
      `/settings/${isSettingsSection(section) ? section : DEFAULT_SETTINGS_SECTION}`,
      rest(search, ["section"]),
    );
  }

  if (path === "/orgs/settings" && search.has("section")) {
    const section = search.get("section") ?? undefined;
    return withQuery(
      orgSettingsHref(isOrgSettingsSection(section) ? section : DEFAULT_ORG_SETTINGS_SECTION),
      rest(search, ["section"]),
    );
  }

  if (path === "/inbox" && search.has("tab")) {
    return inboxHref(legacyInboxTab(search.get("tab")), rest(search, ["tab"]));
  }

  return null;
}
