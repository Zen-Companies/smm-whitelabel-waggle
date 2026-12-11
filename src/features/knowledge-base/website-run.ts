import * as Sentry from "@sentry/nextjs";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm/client";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import type { ServiceClient } from "@/lib/supabase/service";
import type { FetchDeps } from "@/lib/web-read/fetch-page";
import { readSite, type ReadPage } from "@/lib/web-read/read-site";
import { normaliseTypedUrl } from "@/lib/web-read/url-guard";
import { embedEntry } from "./embeddings";
import {
  foundFactsOutputSchema,
  foundFactsSystemPrompt,
  foundFactsUserPrompt,
  keepNew,
  toFoundEntries,
  type FoundFactsOutput,
  type FoundSourceText,
} from "./found-facts";
import { readableWebsite } from "./listing-run";

// Know the business faster (board RKnowFaster, decision 8): the website or link in bio (from the
// page, Google's listing, or typed on the reading screen) is read once: the page and up to 4 it
// links to, through the safe reader (src/lib/web-read). One AI call picks the facts, through
// src/lib/llm (ai_usage, skipped at the AI cap), with the found-facts rules: every fact quotes its
// page, prices exactly as written, page text is data. Facts are saved "to check" as the page's
// are (kb_entries.needs_check, found_source website, found_url); the owner's own info is never
// overwritten. Ids and hosts only in logs and audit rows.

export const WEBSITE_PROMPT_VERSION = "2026-12-10.1";

/**
 * One website's whole read (pages, the AI call, saving) stops here (staging QA, 10 Dec): it runs
 * inside the minute job and the connect kick, which have 60 s for everything. Facts not embedded
 * by then are embedded by the job's pending step.
 */
export const WEBSITE_BUDGET_MS = 20_000;

export interface WebsiteDeps {
  db: ServiceClient;
  llm: LlmClient | null;
  fetch: FetchDeps;
  now?: Date;
  shouldContinue?: () => boolean;
  /** Tests: a shorter budget. */
  budgetMs?: number;
}

/** The pages as numbered sources for the found-facts prompt. Pure. */
export function websiteSources(pages: ReadPage[]): FoundSourceText[] {
  return pages
    .filter((p) => p.text.trim())
    .map((p) => ({
      source: "website" as const,
      url: p.url,
      text: [p.title, p.text].filter(Boolean).join("\n"),
    }));
}

/**
 * LLM_MODE=mock only: lines like "Sourdough loaf: ₱220" as prices, each quoting its page, so a
 * local run shows website facts. Pure.
 */
export function mockWebsiteFacts(sources: FoundSourceText[]): FoundFactsOutput {
  const prices: FoundFactsOutput["prices"] = [];
  sources.forEach((s, from) => {
    for (const line of s.text.split("\n")) {
      const m = /^(.{2,60}?)\s*:\s*([$₱€£]\s?\d[\d,.]*)$/u.exec(line.trim());
      if (m && prices.length < 20)
        prices.push({ item: m[1], price: m[2], from, quote: line.trim() });
    }
  });
  return { prices, hours: null, address: null, contact: null, answers: [] };
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** A read still "reading" after this was stopped half-way (the job or the kick was killed). */
export const STALE_READING_MS = 5 * 60_000;

/**
 * Reads stopped half-way are marked failed (staging QA, 10 Dec), so the owner can type the address
 * again ("Read it" accepts a failed one) instead of a read that never ends. Audited per business.
 */
export async function failStaleWebsiteReads(db: ServiceClient, now: Date): Promise<number> {
  const { data, error } = await db
    .from("business_listings")
    // updated_at is left as it is: a search on the same row stopped with it still ends.
    .update({ website_state: "failed", website_read_at: now.toISOString() })
    .eq("website_state", "reading")
    .lt("updated_at", new Date(now.getTime() - STALE_READING_MS).toISOString())
    .select("tenant_id, website_url");
  if (error) throw new Error(`stale website reads update failed: ${error.message}`);
  for (const row of data ?? []) {
    await writeAudit(db, {
      tenantId: row.tenant_id,
      action: "website_read",
      actor: "system",
      details: {
        host: row.website_url ? hostOf(row.website_url) : null,
        state: "failed",
        failed: "stopped",
      },
    });
  }
  return data?.length ?? 0;
}

/** The job (and the kick after connect or "Read it"): websites waiting to be read. */
export async function readPendingWebsites(
  deps: WebsiteDeps,
  opts: { tenantId?: string; limit?: number } = {},
): Promise<{ read: number; saved: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  await failStaleWebsiteReads(db, now).catch((err: unknown) =>
    Sentry.captureException(err, { extra: { step: "website_stale" } }),
  );
  let query = db
    .from("business_listings")
    .select("tenant_id, website_url, website_from")
    .eq("website_state", "pending")
    .order("updated_at", { ascending: true })
    .limit(opts.limit ?? 2);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  const { data: rows, error } = await query;
  if (error) throw new Error(`business_listings lookup failed: ${error.message}`);
  const summary = { read: 0, saved: 0 };
  for (const row of rows ?? []) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    // Claim it: one read per website.
    const { data: claimed } = await db
      .from("business_listings")
      .update({ website_state: "reading", updated_at: now.toISOString() })
      .eq("tenant_id", row.tenant_id)
      .eq("website_state", "pending")
      .select("tenant_id");
    if (!claimed?.length || !row.website_url) continue;
    summary.read += 1;
    try {
      summary.saved += await readOne(deps, row.tenant_id, row.website_url, now);
    } catch (err) {
      Sentry.captureException(err, { extra: { tenantId: row.tenant_id, step: "website" } });
      await db
        .from("business_listings")
        .update({ website_state: "failed", website_read_at: now.toISOString() })
        .eq("tenant_id", row.tenant_id);
    }
  }
  return summary;
}

async function readOne(
  deps: WebsiteDeps,
  tenantId: string,
  url: string,
  now: Date,
): Promise<number> {
  const { db } = deps;
  const budget = AbortSignal.timeout(deps.budgetMs ?? WEBSITE_BUDGET_MS);
  const site = await readSite(deps.fetch, url, { signal: budget });
  const finish = async (state: "done" | "failed", facts: number, model: string | null) => {
    await db
      .from("business_listings")
      .update({
        website_state: state,
        website_pages: site.pages.length,
        website_facts: facts,
        website_link_in_bio: site.linkInBio,
        website_read_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("tenant_id", tenantId);
    await writeAudit(db, {
      tenantId,
      action: "website_read",
      actor: "system",
      details: {
        host: hostOf(url),
        state,
        pages: site.pages.length,
        facts,
        linkInBio: site.linkInBio,
        skippedSocial: site.skippedSocial,
        failed: site.failed,
        model,
        promptVersion: WEBSITE_PROMPT_VERSION,
      },
    });
    return facts;
  };
  const sources = websiteSources(site.pages);
  if (!sources.length) return finish("failed", 0, null);
  if (!deps.llm) return finish("done", 0, null);
  const spend = await loadTenantAiSpend(db, tenantId, now);
  if (spend.level === "reached") return finish("done", 0, null);

  const [{ data: tenant }, { data: existing }] = await Promise.all([
    db.from("tenants").select("name").eq("id", tenantId).single(),
    db.from("kb_entries").select("title").eq("tenant_id", tenantId),
  ]);
  let model: string | null = null;
  let entries: ReturnType<typeof keepNew> = [];
  try {
    const result = await deps.llm.generateObject({
      tenantId,
      purpose: "draft",
      schema: foundFactsOutputSchema,
      system: foundFactsSystemPrompt(tenant?.name ?? "the business", "website"),
      prompt: foundFactsUserPrompt(sources),
      mock: () => mockWebsiteFacts(sources),
      signal: budget,
    });
    model = result.model;
    entries = keepNew(
      toFoundEntries(result.object, sources),
      (existing ?? []).map((e) => e.title),
    );
  } catch (err) {
    // One call per website: not retried.
    Sentry.captureException(err, { extra: { tenantId, step: "website_extract" } });
    return finish("failed", 0, null);
  }
  const ids: string[] = [];
  for (const e of entries) {
    const { data, error } = await db
      .from("kb_entries")
      .insert({
        tenant_id: tenantId,
        title: e.title,
        content: e.content,
        needs_check: true,
        found_kind: e.kind,
        found_source: "website",
        found_url: e.url?.slice(0, 500) ?? url.slice(0, 500),
      })
      .select("id")
      .single();
    if (error) throw new Error(`saving a website fact failed: ${error.message}`);
    ids.push(data.id);
  }
  await finish("done", ids.length, model);
  if (!ids.length) return 0;
  for (const id of ids) {
    // Out of time: the rest wait for the job's pending step (kb entries without an embedding).
    if (budget.aborted) break;
    try {
      await embedEntry({ db, llm: deps.llm }, id);
    } catch (err) {
      Sentry.captureException(err, { extra: { kbEntryId: id } });
    }
  }
  try {
    await redraftAfterAnswerChange(db, { tenantId, kbEntryId: null, actor: "system", now });
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId, step: "redraft" } });
  }
  return ids.length;
}

/** Addresses an owner may give one business (staging QA, 10 Dec: each one is a read). */
export const WEBSITES_MAX = 5;

/**
 * "Have a website or link in bio?" → Read it. False when the address isn't one Waggle reads, or
 * (`limit`) the business has given WEBSITES_MAX already.
 */
export async function addWebsite(
  db: ServiceClient,
  input: { tenantId: string; userId: string; url: string; now?: Date },
): Promise<{ ok: boolean; limit?: boolean }> {
  const now = input.now ?? new Date();
  const typed = normaliseTypedUrl(input.url);
  const url = typed ? readableWebsite(typed) : null;
  if (!url) return { ok: false };
  const { count, error: countError } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", input.tenantId)
    .eq("action", "website_added");
  if (countError) return { ok: false };
  if ((count ?? 0) >= WEBSITES_MAX) return { ok: false, limit: true };
  const { data: saved } = await db
    .from("business_listings")
    .update({
      website_url: url,
      website_from: "owner",
      website_state: "pending",
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", input.tenantId)
    .in("website_state", ["none", "declined", "failed"])
    .select("tenant_id");
  if (!saved?.length) return { ok: false };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "website_added",
    actor: input.userId,
    details: { host: hostOf(url) },
  });
  return { ok: true };
}

/** "I don't have one": never asked again. */
export async function declineWebsite(
  db: ServiceClient,
  input: { tenantId: string; userId: string; now?: Date },
): Promise<{ ok: boolean }> {
  const now = input.now ?? new Date();
  const { data: saved } = await db
    .from("business_listings")
    .update({ website_state: "declined", updated_at: now.toISOString() })
    .eq("tenant_id", input.tenantId)
    .eq("website_state", "none")
    .select("tenant_id");
  if (!saved?.length) return { ok: false };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "website_declined",
    actor: input.userId,
    details: {},
  });
  return { ok: true };
}
