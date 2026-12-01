import Link from "next/link";
import { ActionLink } from "@/components/app/action-link";
import { BeeResting, BeeUnplugged } from "@/components/app/bee";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { InboxEmptyState } from "./inbox-empty";

type Shown = Exclude<InboxEmptyState, "caught-up">;

/** The list side's one line under the tabs, beside the bee. */
export const EMPTY_LIST_LINE: Record<Shown, string> = {
  connect: "Messages show up once an account is connected.",
  "no-replies": "Replies that went out show up here.",
  "nothing-hidden":
    "Spam Waggle hid and messages that needed no reply show up here. Anything here can go back to For you.",
};

/**
 * An empty Answered or Hidden tab, or an Inbox with no account connected (board "Inbox empty
 * tabs", approved 30 Nov): the bee and one line where a conversation would be, like For you's
 * caught-up bee. On phones there's no right pane, so it sits centered in the list (`phone`).
 * Reduced motion stops the bee (globals.css).
 */
export function InboxEmptyCard({
  state,
  connectHref,
  canConnect,
  phone = false,
}: {
  state: Shown;
  connectHref: string;
  canConnect: boolean;
  phone?: boolean;
}) {
  const id = phone ? "inbox-empty-phone" : "inbox-empty";
  const title =
    state === "connect"
      ? "Connect an account to get started"
      : state === "no-replies"
        ? "No replies yet"
        : "Nothing hidden";
  const body =
    state === "connect"
      ? canConnect
        ? "Waggle reads your comments and messages once Instagram, Facebook or another account is connected. It also catches up on the last 30 days."
        : "Waggle reads your comments and messages once an Owner or Admin connects Instagram, Facebook or another account. It also catches up on the last 30 days."
      : state === "no-replies"
        ? phone
          ? "When Waggle answers on its own, or you approve a reply, it lands here."
          : "When Waggle answers on its own, or you approve a reply, it lands here with what was sent and where."
        : "Spam and messages that need no reply land here. Anything here can go back to For you.";
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-3 text-center",
        phone
          ? "px-3 pt-6 pb-8 lg:hidden"
          : "border-line hidden rounded-2xl border px-6 py-10 md:px-10 lg:flex",
      )}
    >
      {state === "connect" ? (
        <BeeUnplugged className="h-auto w-[168px]" />
      ) : (
        <BeeResting className={phone ? "-my-2 h-auto w-[200px]" : "-my-2"} />
      )}
      <h2 id={id} className="display-title">
        {title}
      </h2>
      <p className="text-ink-2 max-w-[360px] text-sm">{body}</p>
      {state === "connect" ? (
        canConnect && (
          <Link href={connectHref} className={cn(buttonVariants({ variant: "primary" }), "mt-1")}>
            Connect an account
          </Link>
        )
      ) : (
        <ActionLink href="/inbox">See what needs you</ActionLink>
      )}
    </section>
  );
}
