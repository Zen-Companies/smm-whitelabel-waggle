import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountSection } from "@/features/account";
import { AccountsCard, ConnectedCount } from "@/features/accounts";
import { NotificationSettings } from "@/features/alerts";
import { IgnoredPeopleSection } from "@/features/approvals";
import { AssistantsCard } from "@/features/mcp";
import { listMyOrgs, OrgGeneralSection, TeamSection } from "@/features/orgs";
import { BusinessSettings, getCurrentTenant } from "@/features/tenants";
import { googleAccounts, GoogleListingSection } from "@/features/google-listing";
import { messagingOn, MessagingSection } from "@/features/messaging";
import { phoneOn, PhoneSection } from "@/features/phone";
import { whatsappAccount, WhatsAppTemplatesSection } from "@/features/whatsapp";
import {
  DEFAULT_SETTINGS_SECTION,
  isSettingsSection,
  settingsHref,
  type SettingsSection,
} from "@/lib/routes";
import { getServiceClient } from "@/lib/supabase/service";
import { cn } from "cn";
import { phoneShowsList } from "./phone-list";

// Design v2: sections, not one long scroll. Each section is its own path, /settings/<section>
// (routes, 16 Nov); /settings is Connected accounts. T54–T57 (design v3 "Organizations"): two groups,
// the organization's (general, team, plan) and the open brand's. T74c (design "7 · Settings"):
// the redesign's names; how Waggle replies lives in Teach Waggle (/settings/replies goes there).
// HIG (board "6 · Settings", approved 8 Dec): on a phone /settings is the grouped list (one
// rounded panel per group, hairlines, 56px rows, ›) and each section opens on its own with
// "← Settings" top-left; a computer keeps the side list beside the section. Group labels are
// 13px ink-3 (ink-4 is for large text only).
const ORG_SECTIONS = [
  { key: "general", label: "General" },
  { key: "team", label: "Team" },
  { key: "billing", label: "Your plan" },
] as const;
const BRAND_SECTIONS = [
  { key: "accounts", label: "Connected accounts" },
  { key: "notifications", label: "Tell me when" },
  { key: "business", label: "Business profile" },
  // T88: only listed while the brand has a Google Business Profile connected.
  { key: "google", label: "Google listing" },
  // Ignore a person (approved 9 Dec): a row under the business.
  { key: "ignored", label: "Ignored people" },
  // MCP (docs/mcp/PLAN.md §4.2): per login, not per brand.
  { key: "ai-assistants", label: "AI assistants" },
  // T67: only listed while the brand has WhatsApp connected.
  { key: "whatsapp", label: "WhatsApp templates" },
  // T82a: only listed once staff switch Phone on for the brand.
  { key: "phone", label: "Phone" },
  // T83: only listed once staff switch Messaging (RCS, iMessage) on for the brand.
  { key: "messaging", label: "Messaging" },
] as const;
type Section = SettingsSection;

function NavLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium",
        active ? "bg-subtle text-honey-text" : "text-ink-2 hover:bg-subtle",
      )}
    >
      {children}
    </Link>
  );
}

function GroupLabel({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return (
    <span
      className={cn(
        "text-ink-3 truncate px-3 pb-1 text-[13px] font-semibold",
        first ? "pt-1" : "pt-4",
      )}
    >
      {children}
    </span>
  );
}

type PhoneRow = { href: string; label: string; extra?: React.ReactNode };

/** One group of the phone's Settings list: a label, then one rounded panel of 56px rows. */
function PhoneGroup({ label, rows }: { label: React.ReactNode; rows: PhoneRow[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-ink-3 truncate px-4 text-[13px] font-semibold">{label}</h2>
      <ul className="border-line bg-surface divide-line divide-y overflow-hidden rounded-2xl border">
        {rows.map((r) => (
          <li key={r.href}>
            <Link
              href={r.href}
              className="hover:bg-subtle text-ink flex min-h-14 items-center gap-3 px-4 no-underline"
            >
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.extra}
              <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Plain props type: the generated route types need `next typegen`.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export type SettingsProps = {
  params?: Promise<{ section?: string }>;
  searchParams: SearchParams;
  /** /settings/<section>: on a phone the page title gives way to "← Settings". */
  inSection?: boolean;
};

async function Body({ params: route, searchParams }: SettingsProps) {
  const [{ section: raw } = {}, params] = await Promise.all([route, searchParams]);
  if (raw === "replies") redirect("/teach#replies");
  // Your plan has its own page since 18 Nov (/plan); old links and Stripe returns land there.
  if (raw === "billing") {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string") q.set(k, v);
    redirect(q.size ? `/plan?${q}` : "/plan");
  }
  if (raw !== undefined && !isSettingsSection(raw)) notFound();
  const section: Section = raw ?? DEFAULT_SETTINGS_SECTION;
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  const hasWhatsApp = !!(await whatsappAccount(getServiceClient(), tenant.id));
  const [hasPhone, hasMessaging, google] = await Promise.all([
    phoneOn(getServiceClient(), tenant.id),
    messagingOn(getServiceClient(), tenant.id),
    googleAccounts(getServiceClient(), tenant.id),
  ]);
  const hasGoogle = google.length > 0;
  const showList = phoneShowsList(raw, params);
  const orgRows: PhoneRow[] = [
    ...ORG_SECTIONS.map((s) => ({
      href: s.key === "billing" ? "/plan" : settingsHref(s.key),
      label: s.label,
    })),
    { href: "/orgs/new", label: "Create an organization" },
  ];
  const brandSections = BRAND_SECTIONS.filter(
    (s) =>
      (s.key !== "whatsapp" || hasWhatsApp) &&
      (s.key !== "phone" || hasPhone) &&
      (s.key !== "google" || hasGoogle) &&
      (s.key !== "messaging" || hasMessaging),
  );
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start">
      {showList && (
        <nav aria-label="Settings sections" className="flex flex-col gap-5 md:hidden">
          <PhoneGroup
            label="You"
            rows={[{ href: settingsHref("account"), label: "Your account" }]}
          />
          <PhoneGroup label={`Organization · ${org?.name ?? ""}`} rows={orgRows} />
          <PhoneGroup
            label={`Brand · ${tenant.name}`}
            rows={brandSections.map((s) => ({
              href: settingsHref(s.key),
              label: s.label,
              extra: s.key === "accounts" ? <ConnectedCount /> : undefined,
            }))}
          />
        </nav>
      )}
      <nav
        aria-label="Settings sections"
        className="hidden flex-col gap-0.5 md:flex md:w-56 md:shrink-0"
      >
        <GroupLabel first>You</GroupLabel>
        <NavLink href={settingsHref("account")} active={section === "account"}>
          Your account
        </NavLink>
        <GroupLabel>Organization · {org?.name}</GroupLabel>
        {ORG_SECTIONS.map((s) => (
          <NavLink
            key={s.key}
            href={s.key === "billing" ? "/plan" : settingsHref(s.key)}
            active={s.key === section}
          >
            {s.label}
          </NavLink>
        ))}
        {/* Moved here from the account menu (8 Dec), to keep that menu short. */}
        <NavLink href="/orgs/new" active={false}>
          Create an organization
        </NavLink>
        <GroupLabel>Brand · {tenant.name}</GroupLabel>
        {brandSections.map((s) => (
          <NavLink key={s.key} href={settingsHref(s.key)} active={s.key === section}>
            {s.label}
            {s.key === "accounts" && <ConnectedCount />}
          </NavLink>
        ))}
      </nav>
      <div className={cn("min-w-0 flex-1", showList && "max-md:hidden")}>
        {!showList && (
          <Link
            href="/settings"
            className="text-honey-text mb-2 -ml-3 inline-flex min-h-11 items-center px-3 font-medium md:hidden"
          >
            ← Settings
          </Link>
        )}
        {section === "account" && (
          <AccountSection
            emailNotice={typeof params.email === "string" ? params.email : undefined}
          />
        )}
        {section === "general" && <OrgGeneralSection orgId={tenant.organizationId} />}
        {section === "team" && <TeamSection orgId={tenant.organizationId} />}
        {section === "accounts" && <AccountsCard searchParams={searchParams} />}
        {section === "notifications" && <NotificationSettings />}
        {section === "business" && (
          <div className="flex flex-col gap-4">
            <BusinessSettings />
            <Link href="/teach" className="action-link with-arrow">
              Write answers in Teach Waggle
            </Link>
          </div>
        )}
        {section === "google" && <GoogleListingSection />}
        {section === "ignored" && <IgnoredPeopleSection />}
        {section === "ai-assistants" && <AssistantsCard />}
        {section === "whatsapp" && <WhatsAppTemplatesSection />}
        {section === "phone" && hasPhone && <PhoneSection />}
        {section === "messaging" && hasMessaging && <MessagingSection />}
      </div>
    </div>
  );
}

export function SettingsView(props: SettingsProps) {
  return (
    <main className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 px-4 py-6 md:px-8">
      <div className={cn("flex flex-col gap-1", props.inSection && "max-md:hidden")}>
        <h1 className="page-title">Settings</h1>
        <p className="text-ink-2">
          How Waggle replies lives in{" "}
          <Link href="/teach" className="link-inline">
            Teach Waggle
          </Link>
          . Everything else is here.
        </p>
      </div>
      <Suspense fallback={<PageLoading words={LOADING_WORDS.settings} />}>
        <Body {...props} />
      </Suspense>
    </main>
  );
}
