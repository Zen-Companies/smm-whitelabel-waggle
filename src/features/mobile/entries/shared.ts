import "server-only";
import { z } from "zod";
import { ownerReplyAction, ownerReplySchema } from "@/features/approvals";
import { decideSuggestionsAction, suggestionsDecisionSchema } from "@/features/automations";
import { FEEDBACK_TYPES, sendFeedback } from "@/features/feedback";
import {
  addWebsiteAction,
  answerListingAction,
  listingAnswerSchema,
  noWebsiteAction,
  searchAgainAction,
  searchAgainSchema,
  websiteSchema,
} from "@/features/knowledge-base";
import { loadPendingInvites, respondToInvite } from "@/features/orgs";
import { mobileContext } from "@/lib/mobile/context";
import { getCurrentUser } from "@/lib/supabase/server";
import { action, formAction, plainFormAction, type MobileAction } from "../action";

const note = z.object({
  message: z.string(),
  type: z.enum(FEEDBACK_TYPES).optional(),
  /** The answer to the type's one open question. */
  followUp: z.string().optional(),
  /** They may be contacted about it. Only what they ticked. */
  contactOk: z.literal("on").optional(),
  /** The website's path for the screen it was sent from, "/setup". */
  path: z.string().max(200).optional(),
});

/** From wherever they are; the action keeps the open business only when it is theirs. */
const sendNote = (input: z.output<typeof note>) => {
  const { orgId, brandId: tenantId } = mobileContext() ?? {};
  return formAction(sendFeedback)({ ...input, orgId, tenantId });
};

/** Other features' actions that onboarding's screens use. */
export const sharedEntries = {
  // The reading screen: "Is this you?" and the website question
  "knowledge-base.answerListingAction": action({
    input: listingAnswerSchema,
    run: answerListingAction,
  }),
  "knowledge-base.searchAgainAction": action({
    input: searchAgainSchema,
    run: searchAgainAction,
  }),
  "knowledge-base.addWebsiteAction": action({ input: websiteSchema, run: addWebsiteAction }),
  "knowledge-base.noWebsiteAction": action({ input: z.object({}), run: () => noWebsiteAction() }),
  // "Waggle can do these on its own"
  "automations.decideSuggestionsAction": action({
    input: suggestionsDecisionSchema,
    run: decideSuggestionsAction,
  }),
  "approvals.ownerReplyAction": action({
    input: ownerReplySchema,
    run: formAction(ownerReplyAction),
  }),
  // Any brand: someone whose business won't open needs help most.
  "feedback.sendFeedback": action({ brand: "any", input: note, run: sendNote }),
  // Any brand: an invite is to another organization, and is checked against the login alone.
  "orgs.loadPendingInvites": action({
    brand: "any",
    input: z.object({}),
    run: async () => ({ invites: await loadPendingInvites((await getCurrentUser()).id) }),
  }),
  // Once joined, the app opens the invite's organizationId itself.
  "orgs.respondToInvite": action({
    brand: "any",
    input: z.object({ inviteId: z.uuid(), intent: z.enum(["join", "decline"]) }),
    run: plainFormAction(respondToInvite),
  }),
} satisfies Record<string, MobileAction>;
