"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { pageInitials, pageSubline, type PickerPage } from "./facebook-page";
import { connectFacebookPage, type PickPageState } from "./facebook-page-actions";

// "Which Page is <business>?" (board "One Facebook Page per business", step 1, approved 8 Dec).
// One choice, round buttons; a Page already on another business is greyed and can't be picked.
// Errors are said in place, under the Pages (no toasts).

const LINK =
  "text-honey-text inline-flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4 hover:text-ink";

export function FacebookPagePicker({
  pages,
  preselected,
  backHref,
  restartBack,
  restart,
}: {
  pages: PickerPage[];
  preselected: string | null;
  /** Where the connect started (Back). */
  backHref: string;
  /** The origin a restarted Facebook connect comes back to. */
  restartBack: string;
  /** Starts the Facebook connect again (Facebook's own permission screen). */
  restart: (formData: FormData) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string | null>(preselected);
  const [state, action, pending] = useActionState<PickPageState, FormData>(connectFacebookPage, {});
  return (
    <form action={action} className="flex w-full flex-col gap-4">
      {/* The restart button posts these to the connect action instead (formAction). */}
      <input type="hidden" name="platform" value="facebook" />
      <input type="hidden" name="back" value={restartBack} />
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Facebook Pages</legend>
        {pages.map((page) => {
          const taken = !!page.takenBy;
          const sub = pageSubline(page);
          return (
            <label
              key={page.id}
              data-active={picked === page.id || undefined}
              aria-disabled={taken || undefined}
              className={cn(
                "border-line bg-surface flex min-h-14 items-center gap-3 rounded-xl border px-3.5 py-2.5",
                "has-[:focus-visible]:ring-ink/10 has-[:focus-visible]:ring-3",
                taken
                  ? "cursor-not-allowed opacity-55"
                  : "hover:bg-subtle data-[active]:border-honey data-[active]:bg-honey-tint/50 cursor-pointer",
              )}
            >
              <input
                type="radio"
                name="pageId"
                value={page.id}
                checked={picked === page.id}
                disabled={taken || pending}
                onChange={() => setPicked(page.id)}
                className="accent-honey size-5 shrink-0"
              />
              <span
                aria-hidden
                className="bg-subtle text-ink-2 grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold"
              >
                {pageInitials(page.name)}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[15px] font-semibold">{page.name}</span>
                {(taken || sub) && (
                  <span className="text-ink-3 truncate text-sm">
                    {taken ? `On ${page.takenBy}` : sub}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className="text-ink-2 text-sm">
        Don&apos;t see your Page?{" "}
        <button type="submit" formAction={restart} formNoValidate className={LINK}>
          Allow it on Facebook
        </button>
      </p>
      {state.expired ? (
        <p role="alert" className="text-danger text-sm">
          That link expired.{" "}
          <button type="submit" formAction={restart} formNoValidate className={LINK}>
            Connect Facebook again
          </button>
        </p>
      ) : (
        state.error && (
          <p role="alert" className="text-danger text-sm">
            {state.error}
          </p>
        )
      )}
      <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
        <Link href={backHref} className={cn(buttonVariants({ variant: "quiet" }), "mr-auto")}>
          Back
        </Link>
        <Button
          type="submit"
          variant="primary"
          disabled={!picked}
          data-busy={pending || undefined}
          aria-busy={pending || undefined}
        >
          {pending ? "Connecting…" : "Connect this Page"}
        </Button>
      </div>
    </form>
  );
}
