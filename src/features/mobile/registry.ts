import "server-only";
import { z } from "zod";
import { fetchUnreadCount } from "@/features/alerts";
import { decideDraft } from "@/features/approvals";
import { addContact } from "@/features/contacts";
import { action, formAction, type MobileAction } from "./action";
import { currentScreen } from "./current";

/**
 * Every action the phone app can call, by name. Nothing else can be reached.
 *
 * Never add an action that makes a session (signIn, signUpAndJoin, openFinishLink and the like):
 * the new session would be lost here, so the app signs in with Supabase itself.
 * Never signOut or signOutEverywhere as they are: they end at /login, which answers 401 here.
 * An action that reads cookies() or headers() itself must be checked first: they aren't the app's.
 */
export const registry = {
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
  // The screen to open, asked at start, on coming back and after an onboarding action. Any brand,
  // so it can say that the open one was closed.
  "setup.current": action({
    input: z.object({
      /** The platform whose sign-in just came back, while its account is on its way. */
      connecting: z.string().max(40).optional(),
    }),
    run: currentScreen,
    brand: "any",
  }),
} satisfies Record<string, MobileAction>;
