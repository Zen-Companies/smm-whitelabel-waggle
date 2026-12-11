import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { shortTime } from "@/components/app/time";
import { StateLabel } from "@/components/app/state-mark";
import { Button, buttonVariants } from "@/components/ui/button";
import { can } from "@/features/orgs";
import { getCurrentTenant, RoleGate } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import { cn } from "cn";
import { checkFoundFact } from "./actions";
import { dismissSuggestion } from "./gap-actions";
import { GAP_HELPER_MIN_QUESTIONS } from "./gap-helper";
import { loadGaps, loadPendingSuggestions } from "./gaps";
import { KbEntryForm } from "./kb-entry-form";
import { KB_TITLE_MAX } from "./limits";
import { MenuPhotoCard } from "./menu-photo";
import { pictureUrl } from "@/lib/pictures";
import { SuggestButton } from "./suggest-button";
import { TopicRows } from "./topic-undo";
import { matchTopics, usageByEntry, usageText } from "./usage";
import { TeachHeader } from "@/components/app/teach-header";
import { GoogleMapsCredit } from "@/components/app/google-maps-credit";
import { getServiceClient } from "@/lib/supabase/service";
import { foundOnWords, sourceLabel } from "./know-faster-data";
import { checkGoogleFactAction } from "./listing-actions";
import { pendingGoogleFacts, type PendingGoogleFact } from "./listing-run";

// Business info (design v2): topics with search and how often each was used | the one topic being
// edited | questions customers asked that the info didn't answer, with "Add an answer" and the gap
// helper's suggested topics (T33). HIG (approved 8 Dec): on a phone the list comes first (rows
// with ›) and a topic opens as its own view with "← Business info" top-left; a computer keeps
// list | topic side by side. Delete topic is undone in the row's place (topic-undo.tsx).

/** A Google fact to check (Know the business faster, 10 Dec): ?topic=google-hours. */
const GOOGLE_TOPIC = "google-";

/** "10 Dec": the day Waggle found the topics to check. */
const foundDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The small source chip on a not-checked row ("From Google"). */
function SourceChip({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span className="bg-subtle text-ink-2 rounded-full px-2 py-0.5 text-[12px] font-medium">
      {label}
    </span>
  );
}

const weekAgo = () => new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();

/** "today" instead of a clock time. */
const dayOnly = (label: string) => (/\d:\d/.test(label) ? "today" : label);

function href(p: { topic?: string; q?: string; from?: string; suggestion?: string }) {
  const s = new URLSearchParams();
  if (p.q) s.set("q", p.q);
  if (p.topic) s.set("topic", p.topic);
  if (p.from) s.set("from", p.from);
  if (p.suggestion) s.set("suggestion", p.suggestion);
  const out = s.toString();
  return out ? `/teach/business-info?${out}` : "/teach/business-info";
}

export async function KbList({
  searchParams,
  top,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  /** Under the Teach Waggle tabs (the "Get Waggle ready" line). */
  top?: React.ReactNode;
}) {
  const params = await searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const q = str("q") ?? "";
  const topicParam = str("topic");
  const from = str("from");
  const suggestionParam = str("suggestion");

  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const since = weekAgo();
  const [{ data: entryRows }, { data: drafts }, gaps, suggestions, { data: menu }] =
    await Promise.all([
      supabase
        .from("kb_entries")
        .select(
          "id, title, content, embedding, created_at, updated_at, needs_check, found_source, found_url",
        )
        .eq("tenant_id", tenant.id)
        .order("created_at"),
      supabase
        .from("drafts")
        .select("kb_entry_ids")
        .eq("tenant_id", tenant.id)
        .gte("created_at", since),
      // Questions the info couldn't answer that are still waiting for the owner.
      loadGaps(supabase, tenant.id, 5),
      loadPendingSuggestions(supabase, tenant.id),
      // The menu photo (Teach redesign part 3, decision 6b).
      supabase.from("tenants").select("menu_photo_path").eq("id", tenant.id).maybeSingle(),
    ]);
  const entries = entryRows ?? [];
  // Google facts to check (decision 3): shown from the held details, saved only when checked.
  // Read with the service role after getCurrentTenant (members may read their own row anyway).
  const { data: listing } = await getServiceClient()
    .from("business_listings")
    .select("state, candidates, pending_facts, answered_at, updated_at")
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  const google: PendingGoogleFact[] = listing ? pendingGoogleFacts(listing) : [];
  const googleSelected = topicParam?.startsWith(GOOGLE_TOPIC)
    ? google.find((g) => `${GOOGLE_TOPIC}${g.key}` === topicParam)
    : undefined;
  const toCheck = entries.filter((e) => e.needs_check);
  const toCheckCount = toCheck.length + google.length;
  const firstFound = [
    ...toCheck.map((e) => e.created_at),
    // Found in the background (11 Dec): no answer, so when it was found.
    ...(google.length && listing ? [listing.answered_at ?? listing.updated_at] : []),
  ].sort()[0];
  const usage = usageByEntry(drafts ?? []);
  const shown = matchTopics(entries, q);
  const isNew = topicParam === "new" || (entries.length === 0 && !googleSelected);
  const selected =
    isNew || googleSelected ? undefined : (entries.find((e) => e.id === topicParam) ?? shown[0]);
  const gap = from ? gaps.find((g) => g.itemId === from) : undefined;
  const suggestion = suggestionParam
    ? suggestions.find((s) => s.id === suggestionParam)
    : undefined;
  const prefill = suggestion?.title ?? gap?.text.slice(0, KB_TITLE_MAX);
  const mayEdit = can(tenant.role, "brand.settings");
  // Phones: a topic (or a new one) is its own view; without ?topic= only the list shows.
  const topicView = topicParam !== undefined;
  const listHref = href({ q });

  return (
    <>
      <div className={topicView ? "max-md:hidden md:contents" : "contents"}>
        <TeachHeader>{top}</TeachHeader>
      </div>
      <header
        className={cn("flex flex-wrap items-center gap-x-6 gap-y-3", topicView && "max-md:hidden")}
      >
        <div className="flex min-w-[200px] flex-1 flex-col gap-1">
          <h2 className="section-title">Business info</h2>
          <p className="text-ink-2">
            The only facts Waggle uses in replies. If it isn&apos;t here, it asks you.
          </p>
        </div>
      </header>

      {/* Each area scrolls on its own; on a wide screen the page fits it (approved 16 Nov). */}
      <div className="grid gap-5 lg:grid-cols-[minmax(220px,280px)_minmax(0,1fr)] xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(220px,280px)_minmax(0,1fr)_minmax(260px,320px)] xl:grid-rows-[minmax(0,1fr)]">
        <div className={cn("card flex min-h-0 flex-col gap-2 p-3", topicView && "max-md:hidden")}>
          {entries.length > 0 || google.length > 0 ? (
            <>
              <form action="/teach/business-info" className="flex flex-col gap-2" role="search">
                <label htmlFor="find" className="meta">
                  Find a topic
                </label>
                <input
                  id="find"
                  name="q"
                  type="search"
                  defaultValue={q}
                  placeholder="e.g. parking"
                  className="field"
                />
              </form>
              <p className="meta px-1">
                {entries.length === 1 ? "1 topic" : `${entries.length} topics`}
                {toCheckCount > 0 &&
                  ` · ${toCheckCount} to check${firstFound ? ` · Waggle found these on ${foundDay(firstFound)}` : ""}`}
              </p>
              {/* Google facts to check, then the topics: one scrolling list. */}
              <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1">
                {google.length > 0 && (
                  <ul aria-label="From Google, to check" className="flex flex-col">
                    {google.map((g) => {
                      const id = `${GOOGLE_TOPIC}${g.key}`;
                      return (
                        <li key={g.key}>
                          <Link
                            href={href({ topic: id, q })}
                            aria-current={topicParam === id ? "true" : undefined}
                            className={cn(
                              "flex min-h-11 items-center gap-2 rounded-md px-3 py-2.5 transition-colors duration-150",
                              topicParam === id ? "md:bg-subtle" : "hover:bg-subtle",
                            )}
                          >
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span
                                className={topicParam === id ? "md:font-semibold" : "font-medium"}
                              >
                                {g.title}
                              </span>
                              <span className="flex flex-wrap items-center gap-1.5">
                                <StateLabel state="waiting" className="meta">
                                  Not checked
                                </StateLabel>
                                <SourceChip label="From Google" />
                              </span>
                            </span>
                            <ChevronRight
                              className="text-ink-3 size-4 shrink-0 md:hidden"
                              aria-hidden
                            />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <TopicRows
                  label="Topics"
                  className="flex flex-col"
                  items={shown.map((e) => ({
                    id: e.id,
                    createdAt: e.created_at,
                    row: (
                      <li>
                        <Link
                          href={href({ topic: e.id, q })}
                          aria-current={e.id === selected?.id ? "true" : undefined}
                          className={cn(
                            "flex min-h-11 items-center gap-2 rounded-md px-3 py-2.5 transition-colors duration-150",
                            e.id === selected?.id ? "md:bg-subtle" : "hover:bg-subtle",
                          )}
                        >
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span
                              className={e.id === selected?.id ? "md:font-semibold" : "font-medium"}
                            >
                              {e.title}
                            </span>
                            {e.needs_check ? (
                              <span className="flex flex-wrap items-center gap-1.5">
                                <StateLabel state="waiting" className="meta">
                                  Not checked
                                </StateLabel>
                                <SourceChip label={sourceLabel(e.found_source, e.found_url)} />
                              </span>
                            ) : (
                              <span className="meta">{usageText(usage.get(e.id) ?? 0)}</span>
                            )}
                          </span>
                          <ChevronRight
                            className="text-ink-3 size-4 shrink-0 md:hidden"
                            aria-hidden
                          />
                        </Link>
                      </li>
                    ),
                  }))}
                  after={
                    shown.length === 0 ? (
                      <li className="meta px-3 py-2">No topic matches.</li>
                    ) : null
                  }
                />
              </div>
            </>
          ) : (
            <>
              <TopicRows items={[]} className="flex flex-col" />
              <p className="meta px-1">
                No topics yet. Start with the basics: hours, location, prices and what you offer.
              </p>
            </>
          )}
          {mayEdit && (
            <Link
              href={href({ topic: "new", q })}
              className={cn(
                buttonVariants({ variant: "primary" }),
                // The phone list's one honey button; beside an open topic (computer) its Save is.
                "md:border-line-strong md:bg-surface md:hover:bg-subtle mt-auto w-full md:border",
              )}
            >
              + Add a topic
            </Link>
          )}
        </div>

        <div className={cn("min-h-0 overflow-y-auto", !topicView && "max-md:hidden")}>
          <Link
            href={listHref}
            className="text-honey-text mb-2 -ml-3 inline-flex min-h-11 items-center px-3 font-medium md:hidden"
          >
            ← Business info
          </Link>
          <RoleGate allowed={mayEdit} role={tenant.role} what="the business info">
            {googleSelected && <GoogleFactPanel fact={googleSelected} />}
            {selected?.needs_check && (
              <section
                aria-label="Not checked"
                className="card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 p-4"
              >
                <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
                  <StateLabel state="waiting">Not checked</StateLabel>
                  <p className="text-ink-2 text-sm">
                    Waggle found this on {foundOnWords(selected.found_source, selected.found_url)}.
                    It won&apos;t use it in a reply on its own until you check it&apos;s right. Fix
                    anything below and save, or:
                  </p>
                </div>
                <form action={checkFoundFact}>
                  <input type="hidden" name="id" value={selected.id} />
                  <Button type="submit" variant="secondary">
                    Mark as checked
                  </Button>
                </form>
              </section>
            )}
            {googleSelected ? null : selected ? (
              <KbEntryForm
                key={selected.id}
                entry={{
                  id: selected.id,
                  title: selected.title,
                  content: selected.content,
                  searchable: selected.embedding !== null,
                }}
                changed={dayOnly(shortTime(selected.updated_at))}
                backHref={listHref}
              />
            ) : (
              <KbEntryForm
                key={`new-${from ?? ""}-${suggestion?.id ?? ""}`}
                prefillTitle={prefill}
                prefillContent={suggestion?.content}
                suggestionId={suggestion?.id}
              />
            )}
          </RoleGate>
        </div>

        <aside
          aria-labelledby="gaps"
          className={cn(
            "card flex min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:col-start-2 xl:col-start-3",
            topicView && "max-md:hidden",
          )}
        >
          <h2 id="gaps" className="font-semibold">
            Questions your info didn&apos;t answer
          </h2>
          {gaps.length === 0 ? (
            <p className="meta">
              None waiting. When a customer asks something your info doesn&apos;t cover, it shows up
              here.
            </p>
          ) : (
            <>
              <p className="meta">Add an answer once and Waggle can reply next time.</p>
              <ul className="flex flex-col divide-y">
                {gaps.map((g) => (
                  <li key={g.itemId} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
                    <span className="text-sm">&ldquo;{g.text}&rdquo;</span>
                    <span className="meta">
                      {g.authorName ?? "A customer"} · {shortTime(g.createdAt)}
                    </span>
                    <Link
                      href={href({ topic: "new", from: g.itemId })}
                      className="text-honey-text -ml-3 flex min-h-11 items-center self-start px-3 text-sm font-medium"
                    >
                      Add an answer
                    </Link>
                  </li>
                ))}
              </ul>
              {mayEdit && gaps.length >= GAP_HELPER_MIN_QUESTIONS && <SuggestButton />}
            </>
          )}
          {mayEdit && suggestions.length > 0 && (
            <section aria-labelledby="suggested" className="flex flex-col gap-2 border-t pt-3">
              <h3 id="suggested" className="font-semibold">
                Suggested topics
              </h3>
              <p className="meta">
                Grouped from these questions. You fill in the details; nothing is used until you add
                it.
              </p>
              <ul className="flex flex-col divide-y">
                {suggestions.map((s) => (
                  <li key={s.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
                    <span className="text-sm font-medium">{s.title}</span>
                    <span className="meta">
                      {s.questions === 1
                        ? "Answers 1 question"
                        : `Answers ${s.questions} questions`}
                    </span>
                    <div className="flex items-center gap-1">
                      <Link
                        href={href({ topic: "new", suggestion: s.id })}
                        className="text-honey-text -ml-3 flex min-h-11 items-center px-3 text-sm font-medium"
                      >
                        Add this topic
                      </Link>
                      <form action={dismissSuggestion}>
                        <input type="hidden" name="id" value={s.id} />
                        <button
                          type="submit"
                          className="hover:text-ink text-ink-2 flex min-h-11 items-center px-3 text-sm"
                        >
                          Not needed
                        </button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* The menu photo (Teach redesign part 3, decision 6b): automations can send it. */}
          <MenuPhotoCard url={pictureUrl(menu?.menu_photo_path)} canEdit={mayEdit} />
        </aside>
      </div>
    </>
  );
}

/**
 * A Google fact to check (board RKnowFaster, "Later · Business info"): Not checked, where it came
 * from with Google's credit, Mark as checked, and the text to fix before Save. Either one makes it
 * the owner's own topic (checkGoogleFactAction); until then nothing of it is saved or used.
 */
function GoogleFactPanel({ fact }: { fact: PendingGoogleFact }) {
  return (
    <>
      <section
        aria-label="Not checked"
        className="card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 p-4"
      >
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <StateLabel state="waiting">Not checked</StateLabel>
          <p className="text-ink-2 text-sm">
            Waggle found this on your Google listing (<GoogleMapsCredit />
            ). It won&apos;t use it in a reply on its own until you check it&apos;s right. Fix
            anything below and save, or:
          </p>
        </div>
        <form action={checkGoogleFactAction}>
          <input type="hidden" name="key" value={fact.key} />
          <Button type="submit" variant="secondary">
            Mark as checked
          </Button>
        </form>
      </section>
      <form
        action={checkGoogleFactAction}
        aria-labelledby={`google-${fact.key}`}
        className="card-lifted flex flex-col gap-4 p-5"
      >
        <span className="flex items-start justify-between gap-3">
          <h2 id={`google-${fact.key}`} className="section-title">
            {fact.title}
          </h2>
          <GoogleMapsCredit />
        </span>
        <input type="hidden" name="key" value={fact.key} />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Topic</span>
          <span>{fact.title}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`google-content-${fact.key}`} className="text-sm font-medium">
            What customers should be told
          </label>
          <textarea
            id={`google-content-${fact.key}`}
            name="content"
            defaultValue={fact.content}
            rows={6}
            required
            className="field"
          />
        </div>
        <div>
          <Button type="submit" variant="primary">
            Save
          </Button>
        </div>
      </form>
    </>
  );
}
