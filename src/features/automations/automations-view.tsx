import * as Sentry from "@sentry/nextjs";
import QRCode from "qrcode";
import Link from "next/link";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import type { ChatFlow, CommentAutomation, Sequence } from "@/lib/social/types";
import { createServerSupabase } from "@/lib/supabase/server";
import { AutomationsList } from "./automations-list";
import { FLOW_PLATFORMS } from "./chat-flow";
import { supportsCommentAutomation } from "./comment-dm";
import { FlowsSection } from "./flows-section";
import { isChatLink, LINK_PLATFORMS } from "./links";
import { LinksSection, type LinkFlow } from "./links-section";
import { SEQUENCE_PLATFORMS } from "./sequence";
import { SequencesSection, type SequenceTemplate } from "./sequences-section";
import { FollowupsCard } from "./followups-card";
import { isFollowupPlatform } from "./quiet-leads";
import { FOLLOWUP_SEQUENCE_NAME, loadFollowupSettings } from "./quiet-leads-store";
import { planAllowsFollowUps } from "@/features/billing";
import { getServiceClient } from "@/lib/supabase/service";
import { TeachHeader } from "@/components/app/teach-header";
import { loadAutomationWeeks } from "./week-data";
import { weekLine } from "./week";

const KINDS = [
  { key: "comment", label: "Comment to DM" },
  { key: "flows", label: "Chat flows" },
  { key: "sequences", label: "Sequences" },
  { key: "links", label: "Links and QR" },
] as const;
type Kind = (typeof KINDS)[number]["key"];

/** /teach/automations/<kind>: only these. */
export function isAutomationKind(value: string): value is Kind {
  return KINDS.some((k) => k.key === value);
}

/**
 * Teach Waggle → Automations (T77, design "Automations"): replies that happen on their own, set
 * up once: comment to DM, chat flows, sequences, and links with QR codes.
 */
export async function AutomationsView({
  kind: raw,
  top,
  followupsOn = false,
}: {
  kind?: string;
  /** After paying for follow-ups (Playbook round 2): the card opens switched on, to check. */
  followupsOn?: boolean;
  /** Under the Teach Waggle tabs (the "Get Waggle ready" line). */
  top?: React.ReactNode;
}) {
  const kind: Kind = KINDS.some((k) => k.key === raw) ? (raw as Kind) : "comment";
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const { data: rows } = await supabase
    .from("social_accounts")
    .select("platform, username, zernio_account_id")
    .eq("tenant_id", tenant.id)
    .eq("status", "active")
    .order("created_at");
  const all = (rows ?? []).map((a) => ({
    zernioId: a.zernio_account_id,
    platform: a.platform,
    username: a.username,
  }));
  const canEdit = can(tenant.role, "brand.settings");

  let automations: CommentAutomation[] = [];
  const weekLines: Record<string, string> = {};
  let flows: ChatFlow[] = [];
  let sequences: Sequence[] = [];
  const templates: Record<string, SequenceTemplate[]> = {};
  let unavailable = false;
  if (tenant.zernioProfileId) {
    try {
      const social = getSocialProvider();
      const opts = { profileId: tenant.zernioProfileId, signal: AbortSignal.timeout(10_000) };
      if (kind === "comment") {
        automations = await social.listCommentAutomations(opts);
        // Automations round 2 (approved 9 Dec): each one's week, from Zernio's run logs. One that
        // can't be read keeps its old line.
        const now = new Date();
        const weeks = await loadAutomationWeeks(social, automations, now);
        for (const a of automations) {
          const week = weeks.get(a.id);
          if (week) weekLines[a.id] = weekLine(a, week, now);
        }
      } else if (kind === "flows" || kind === "links") flows = await social.listWorkflows(opts);
      else {
        // The follow-ups' own sequences live on their card, not in this list.
        sequences = (await social.listSequences(opts)).filter(
          (s) => s.name !== FOLLOWUP_SEQUENCE_NAME,
        );
      }
      // WhatsApp follow-ups a day or more later need an approved template (≤ 1 placeholder):
      // for Sequences and for following up quiet leads.
      {
        for (const a of all.filter((x) => x.platform === "whatsapp")) {
          const list = await social
            .listWhatsAppTemplates({ accountId: a.zernioId, signal: AbortSignal.timeout(10_000) })
            .catch(() => []);
          templates[a.zernioId] = list
            .filter((t) => t.status === "APPROVED" && t.variables <= 1)
            .map((t) => ({
              name: t.name,
              language: t.language,
              variables: t.variables,
              body: t.body,
            }));
        }
      }
    } catch (error) {
      Sentry.captureException(error, {
        extra: { tenantId: tenant.id, step: `automations:${kind}` },
      });
      unavailable = true;
    }
  }

  const db = getServiceClient();
  const [followups, followupsIncluded] = await Promise.all([
    loadFollowupSettings(db, tenant.id),
    planAllowsFollowUps(db, tenant.id),
  ]);
  const whatsappTemplates = Object.values(templates).flat();

  // Link flows (T77d) keep their ig.me / m.me link as the description; the rest are chat flows.
  const links: LinkFlow[] = await Promise.all(
    flows
      .filter((f) => isChatLink(f.description))
      .map(async (f) => ({
        ...f,
        qrSvg: await QRCode.toString(f.description, { type: "svg", margin: 1 }),
      })),
  );
  const plainFlows = flows.filter((f) => !isChatLink(f.description));

  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <div className="flex flex-col gap-1">
        <TeachHeader>{top}</TeachHeader>
        <h2 className="section-title mt-2">Automations</h2>
        <p className="text-ink-2">Replies that happen on their own, set up once.</p>
      </div>
      <FollowupsCard
        settings={
          followups && {
            enabled: followups.enabled,
            waitHours: Math.round(followups.waitMinutes / 60),
            message: followups.message,
            template: followups.whatsappTemplate
              ? `${followups.whatsappTemplate.name}|${followups.whatsappTemplate.language}|${followups.whatsappTemplate.variables}`
              : null,
          }
        }
        platforms={[...new Set(all.map((a) => a.platform).filter(isFollowupPlatform))]}
        templates={whatsappTemplates}
        canEdit={canEdit}
        included={followupsIncluded}
        startOn={followupsOn}
      />
      <nav aria-label="Automation kinds" className="tabs">
        {KINDS.map((k) => (
          <Link
            key={k.key}
            href={`/teach/automations/${k.key}`}
            aria-current={k.key === kind ? "page" : undefined}
          >
            {k.label}
          </Link>
        ))}
      </nav>
      {unavailable ? (
        <p className="danger-box">
          Your automations couldn&apos;t be loaded right now. Try again in a moment.
        </p>
      ) : kind === "comment" ? (
        <>
          <AutomationsList
            automations={automations}
            weekLines={weekLines}
            accounts={all.filter((a) => supportsCommentAutomation(a.platform))}
            canEdit={canEdit}
          />
          <p className="meta">
            Instagram and Facebook get the DM. TikTok, Threads, LinkedIn and YouTube get the public
            reply only.
          </p>
        </>
      ) : kind === "links" ? (
        <LinksSection
          links={links}
          accounts={all.filter((a) => LINK_PLATFORMS.has(a.platform))}
          canEdit={canEdit}
        />
      ) : kind === "flows" ? (
        <FlowsSection
          flows={plainFlows}
          accounts={all.filter((a) => FLOW_PLATFORMS.has(a.platform))}
          canEdit={canEdit}
        />
      ) : (
        <SequencesSection
          sequences={sequences}
          accounts={all.filter((a) => SEQUENCE_PLATFORMS.has(a.platform))}
          templates={templates}
          canEdit={canEdit}
        />
      )}
    </div>
  );
}
