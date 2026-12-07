"use client";

import { Check } from "lucide-react";
import { cn } from "cn";
import type { PagePhoto } from "./first-post";
import type { IdeaDraft } from "./first-post-ideas";
import { OUTLINE } from "./first-post-parts";
import { QUIET } from "./setup-frame";

// Step 2's pieces (owner's staging feedback, 4 Dec): Worker Bee's 3 ready-to-post drafts under
// "Need an idea?", and "From your page" next to the composer's uploader.

/** Need an idea?: the drafts as cards, each with Use this; Show 3 more adds 3, once. */
export function IdeaCards({
  drafts,
  loading,
  error,
  picked,
  canMore,
  disabled,
  onUse,
  onMore,
}: {
  drafts: IdeaDraft[] | null;
  loading: boolean;
  error: string | null;
  picked: IdeaDraft | null;
  canMore: boolean;
  disabled: boolean;
  onUse: (d: IdeaDraft) => void;
  onMore: () => void;
}) {
  return (
    <section className="flex flex-col gap-2.5" aria-label="Post ideas" aria-busy={loading}>
      {loading ? (
        <>
          <p className="flex items-center gap-2 text-[14px] font-semibold" role="status">
            <span aria-hidden>🐝</span> Worker Bee is writing 3 posts for you…
          </p>
          <div className="grid gap-2.5 md:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className="skeleton h-[150px] rounded-2xl" />
            ))}
          </div>
        </>
      ) : (
        drafts && (
          <>
            <p className="flex items-center gap-2 text-[14px] font-semibold">
              <span aria-hidden>🐝</span> Ready to post. Pick one:
            </p>
            <ul className="grid gap-2.5 md:grid-cols-3">
              {drafts.map((d) => {
                const on = picked?.text === d.text;
                return (
                  <li
                    key={`${d.title}-${d.text.slice(0, 24)}`}
                    className={cn(
                      "card flex flex-col gap-2 p-3.5",
                      on && "border-honey ring-honey ring-2",
                    )}
                  >
                    <b className="text-[14px] font-semibold">{d.title}</b>
                    <p className="text-ink-2 flex-1 text-[13.5px] leading-relaxed whitespace-pre-line">
                      {d.text}
                    </p>
                    <button
                      type="button"
                      className={cn(OUTLINE, "self-start", on && "border-ink")}
                      aria-pressed={on}
                      disabled={disabled}
                      onClick={() => onUse(d)}
                    >
                      {on ? (
                        <>
                          <Check className="size-4" aria-hidden /> Picked
                        </>
                      ) : (
                        "Use this"
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {canMore && (
              <div>
                <button type="button" className={QUIET} disabled={disabled} onClick={onMore}>
                  Show 3 more
                </button>
              </div>
            )}
          </>
        )
      )}
      {error && (
        <p role="alert" className="text-danger text-[13.5px]">
          {error}
        </p>
      )}
    </section>
  );
}

/** "From your page": up to 6 photos from the page's last posts; tap one to use it. */
export function PagePhotos({
  photos,
  chosenId,
  platformName,
  onPick,
}: {
  photos: PagePhoto[] | null;
  chosenId: string | null;
  platformName: string;
  onPick: (p: PagePhoto | null) => void;
}) {
  return (
    <section className="card flex flex-col gap-2 p-4" aria-label="From your page">
      <h3 className="text-[14px] font-semibold">From your page</h3>
      <p className="text-ink-3 text-[13px]">Photos from your last posts on {platformName}</p>
      {photos === null ? (
        <div className="grid grid-cols-3 gap-2" aria-busy>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="skeleton aspect-square rounded-lg" />
          ))}
        </div>
      ) : (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p) => {
            const on = chosenId === p.id;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`Photo from your page${on ? ", chosen" : ""}`}
                  onClick={() => onPick(on ? null : p)}
                  className={cn(
                    "bg-subtle relative block aspect-square w-full overflow-hidden rounded-lg",
                    on && "ring-honey ring-[3px]",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- the page's own photo */}
                  <img src={p.picture} alt="" className="size-full object-cover" />
                  {on && (
                    <span
                      aria-hidden
                      className="bg-honey text-ink absolute top-1 right-1 flex size-5 items-center justify-center rounded-full"
                    >
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {chosenId && <p className="text-ink-3 text-[12.5px]">{chosenLine(photos, chosenId)}</p>}
    </section>
  );
}

/** "1 chosen · from 12 Nov" under the page's photos. */
function chosenLine(photos: PagePhoto[] | null, id: string): string {
  const at = photos?.find((p) => p.id === id)?.createdTime;
  const day = at ? new Date(at) : null;
  if (!day || Number.isNaN(day.getTime())) return "1 chosen";
  return `1 chosen · from ${day.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}
