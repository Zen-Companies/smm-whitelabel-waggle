import "server-only";
import { z } from "zod";
import { fetchUnreadCount } from "@/features/alerts";
import { decideDraft } from "@/features/approvals";
import { addContact } from "@/features/contacts";
import { action, formAction, type MobileAction } from "../action";

/** The app's own tabs. */
export const appEntries = {
  "alerts.fetchUnreadCount": action({
    input: z.object({}),
    run: () => fetchUnreadCount(),
  }),
  "approvals.decideDraft": action({
    input: z.object({
      intent: z.enum(["approve", "reject"]),
      itemId: z.uuid(),
      draftId: z.uuid(),
      body: z.string().optional(),
      replyVia: z.enum(["public", "dm"]).optional(),
    }),
    run: formAction(decideDraft),
  }),
  "contacts.addContact": action({
    input: z.object({
      name: z.string(),
      phone: z.string().optional(),
      /** Digits only, for a number typed without its country code. */
      countryCode: z.string().optional(),
      email: z.string().optional(),
      /** Separated by commas. */
      tags: z.string().optional(),
      /** The person agreed to get messages. Only what the owner ticked, as on the website. */
      consent: z.literal("yes").optional(),
    }),
    run: formAction(addContact),
  }),
} satisfies Record<string, MobileAction>;
