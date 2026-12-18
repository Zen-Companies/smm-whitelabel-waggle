import "server-only";
import { z } from "zod";
import * as inbox from "@/features/approvals/app";
import { loadMissedView } from "@/features/catch-up";
import { action, formAction, type MobileAction } from "../action";

// The Inbox: its lists, one message, and what can be done with it. approvals.decideDraft and
// approvals.ownerReplyAction are the app's already (app.ts, shared.ts). Not here: search and
// filters, Updates & newsletters ("Move to For you"), WhatsApp templates, the calendar, and the
// reply settings (autonomy, pause, auto-hide).

const nothing = z.object({});
const item = z.object({ itemId: z.uuid() });

/** For a Server Action that takes the item's id itself. */
const byItem =
  <O>(fn: (itemId: string) => Promise<O>) =>
  ({ itemId }: { itemId: string }) =>
    fn(itemId);

export const inboxEntries = {
  "approvals.loadInboxList": action({
    input: z.object({
      tab: z.enum(["for_you", "answered", "ignored"]),
      /** Answered: who answered. */
      by: z.enum(["all", "auto", "approved", "wrote"]).optional(),
    }),
    run: inbox.loadInboxList,
  }),
  // A message of another of the login's businesses answers `elsewhere`, and nothing of it.
  "approvals.loadInboxItem": action({ input: item, run: byItem(inbox.loadInboxItem) }),
  "catch-up.loadMissed": action({ input: nothing, run: () => loadMissedView() }),
  // A fresh link to the photo the item offers to preview (its `preview` index).
  "approvals.attachmentPreviewUrl": action({
    input: z.object({ itemId: z.uuid(), index: z.number().int().min(0).max(19) }),
    run: async ({ itemId, index }) => ({
      url: await inbox.attachmentPreviewUrl({ itemId, index: String(index) }),
    }),
  }),
  "approvals.voicemailUrlAction": action({ input: item, run: byItem(inbox.voicemailUrlAction) }),
  // "Sending 3 of 20…", asked every few seconds while it shows. Null when nothing is queued.
  "approvals.sendingProgressAction": action({
    input: nothing,
    run: () => inbox.sendingProgressAction(),
  }),
  // Within the 8 seconds after Send.
  "approvals.undoApprovalAction": action({
    input: z.object({ itemId: z.uuid(), draftId: z.uuid() }),
    run: formAction(inbox.undoApprovalAction),
  }),
  // Today's Send all: the replies the owner was shown, each approved as is.
  "approvals.sendAllReadyAction": action({
    input: z.object({
      pairs: z
        .array(z.object({ itemId: z.uuid(), draftId: z.uuid() }))
        .min(1)
        .max(50),
    }),
    run: ({ pairs }) =>
      formAction(inbox.sendAllReadyAction)({
        pair: pairs.map((p) => `${p.itemId}:${p.draftId}`),
      }),
  }),
  "approvals.markHandledAction": action({
    input: z.object({
      itemId: z.uuid(),
      /** "It's spam: hide it". */
      asSpam: z.literal("1").optional(),
    }),
    run: formAction(inbox.markHandledAction),
  }),
  "approvals.retryItemAction": action({ input: item, run: formAction(inbox.retryItemAction) }),
  "approvals.hideSpamAction": action({ input: item, run: formAction(inbox.hideSpamAction) }),
  "approvals.unhideAction": action({ input: item, run: formAction(inbox.unhideAction) }),
  "approvals.notSpamAction": action({ input: item, run: formAction(inbox.notSpamAction) }),
  "approvals.replyPubliclyAction": action({
    input: item,
    run: formAction(inbox.replyPubliclyAction),
  }),
  "approvals.ignorePersonAction": action({ input: item, run: byItem(inbox.ignorePersonAction) }),
  "approvals.unignorePersonAction": action({
    input: z.object({ itemId: z.uuid(), from: z.enum(["undo", "conversation", "settings"]) }),
    run: ({ itemId, from }) => inbox.unignorePersonAction(itemId, from),
  }),
  // Opening a conversation: its "3 new" count starts again from now.
  "approvals.markConversationSeen": action({
    input: item,
    run: byItem(inbox.markConversationSeen),
  }),
} satisfies Record<string, MobileAction>;
