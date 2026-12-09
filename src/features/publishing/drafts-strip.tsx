import Link from "next/link";
import { FileText } from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import { platformLabel } from "@/lib/social/platforms";
import { cn } from "cn";
import { postTitle } from "./approval";
import { DeleteHeldButton } from "./approval-buttons";
import { dateTimeIn } from "./post-time";

// Drafts (Posts Round 5, part 2; board section 3): a "Drafts" strip above the calendar (and the
// List view's Drafts filter). A draft keeps everything with no time; tap opens the composer filled
// in. Everyone who can post sees the brand's drafts; its author, Owners and Admins change them.

export interface DraftRow {
  id: string;
  content: string;
  target_account_ids: string[];
  created_by: string | null;
  updated_at: string;
  media: unknown;
}

/** The brand's drafts, newest first (read through RLS: this brand's only). */
export async function loadDrafts(tenantId: string): Promise<DraftRow[]> {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("posts")
    .select("id, content, target_account_ids, created_by, updated_at, media")
    .eq("tenant_id", tenantId)
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(50);
  return data ?? [];
}

export function DraftsStrip({
  drafts,
  platforms,
  names,
  viewerId,
  canChangeAll,
  openHref,
  timeZone,
  saved,
  layout = "strip",
}: {
  drafts: DraftRow[];
  /** Account id → platform. */
  platforms: Map<string, string>;
  /** User id → first name. */
  names: Map<string, string>;
  viewerId: string;
  /** Owners and Admins change every draft. */
  canChangeAll: boolean;
  openHref: (draftId: string) => string;
  timeZone: string;
  /** Just saved a draft: said here (no toasts). */
  saved?: boolean;
  /** The strip above the calendar, or the List view's Drafts filter. */
  layout?: "strip" | "list";
}) {
  if (!drafts.length && !saved) {
    return layout === "list" ? (
      <p className="card text-ink-2 p-5">
        No drafts. Save draft in New post keeps a post here without a time.
      </p>
    ) : null;
  }
  return (
    <section aria-labelledby="drafts-title" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="drafts-title" className="text-sm font-semibold">
          Drafts <span className="text-ink-3 font-normal">({drafts.length})</span>
        </h2>
        <span className="meta">
          Everyone who posts sees them; the person who wrote one, Owners and Admins can change it.
        </span>
      </div>
      {saved && (
        <p role="status" className="bg-success-soft text-success rounded-xl px-3 py-2 text-sm">
          Saved as a draft. Open it any time to finish it.
        </p>
      )}
      <ul
        className={cn(
          layout === "strip"
            ? "flex snap-x gap-2 overflow-x-auto pb-1"
            : "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3",
        )}
      >
        {drafts.map((d) => {
          const where = [
            ...new Set(d.target_account_ids.flatMap((id) => platforms.get(id) ?? [])),
          ].map(platformLabel);
          const author = d.created_by ? names.get(d.created_by) : null;
          const mine = canChangeAll || d.created_by === viewerId;
          const files = Array.isArray(d.media) ? d.media.length : 0;
          return (
            <li
              key={d.id}
              className={cn(
                "card flex flex-col gap-2 p-3.5",
                layout === "strip" && "w-[260px] shrink-0 snap-start",
              )}
            >
              <Link
                href={openHref(d.id)}
                scroll={false}
                className="text-ink flex min-w-0 flex-col gap-1 no-underline"
              >
                <span className="flex items-start gap-1.5 text-sm font-semibold">
                  <FileText
                    className="text-ink-3 mt-0.5 size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span className="min-w-0 break-words">
                    {d.content.trim()
                      ? postTitle(d.content, 70)
                      : files
                        ? "Photo post"
                        : "Empty draft"}
                  </span>
                </span>
                <span className="meta">
                  {[
                    author ? `By ${author}` : null,
                    `Saved ${dateTimeIn(d.updated_at, timeZone)}`,
                    where.length ? where.join(", ") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </Link>
              <div className="flex flex-wrap items-center gap-1">
                <Link
                  href={openHref(d.id)}
                  scroll={false}
                  className="action-link with-arrow text-sm"
                >
                  {mine ? "Open" : "Open a copy"}
                </Link>
                {mine && <DeleteHeldButton postId={d.id} what="draft" />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
