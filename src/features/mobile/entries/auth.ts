import "server-only";
import { z } from "zod";
import { savePhoneAfterSignup } from "@/features/account";
import { acceptInviteAndOpen, inviteTokenSchema } from "@/features/orgs";
import {
  makeNamedBrand,
  requestPasswordReset,
  setupTenantForUser,
  signUp,
} from "@/features/tenants";
import { mobileContext } from "@/lib/mobile/context";
import { getCurrentUser } from "@/lib/supabase/server";
import { action, formAction, type MobileAction } from "../action";

/**
 * What the website does after someone signs in, by email or Google (auth/callback, auth/confirm):
 * makes sure they have their own organization, and joins the one whose invite they opened. Safe on
 * every sign-in.
 */
async function afterSignIn({ invite }: { invite?: string }) {
  const user = await getCurrentUser();
  const { organizationId } = await setupTenantForUser(user);
  const joined = !!invite && (await acceptInviteAndOpen(invite, user.id));
  // Joining opened the other organization, for this request only: the app has to be told which.
  return { organizationId: (joined && mobileContext()?.orgId) || organizationId, joined };
}

/** The open organization's new business. Only where the app says: never one picked for it. */
async function addBrand({ name }: { name: string }) {
  const orgId = mobileContext()?.orgId;
  if (!orgId) {
    return { error: "Choose the organization this business is for, then try again." };
  }
  return makeNamedBrand({ name, orgId });
}

/** Signing up, the phone step and the first business. */
export const authEntries = {
  // No plan and no phone number here: the app sells nothing, and the phone is its own step.
  // `next` is the phone step. Its session is lost (it's made here), so the app signs in itself.
  "tenants.signUp": action({
    auth: "public",
    input: z.object({ fullName: z.string(), email: z.string(), password: z.string() }),
    run: formAction(signUp),
  }),
  "tenants.requestPasswordReset": action({
    auth: "public",
    input: z.object({ email: z.string() }),
    run: formAction(requestPasswordReset),
  }),
  "auth.afterSignIn": action({
    brand: "any",
    /** The secret part of an invite link (/invite/…) the app was opened with. */
    input: z.object({ invite: inviteTokenSchema.optional() }),
    run: afterSignIn,
  }),
  // Named by the owner. No `next`: the app opens the ids it gets back, then asks setup.current.
  "tenants.addBrand": action({
    input: z.object({ name: z.string() }),
    run: addBrand,
  }),
  "account.savePhoneAfterSignup": action({
    input: z.object({
      /** Two letters, "PH". */
      phoneCountry: z.string(),
      phone: z.string(),
      /** They agreed to texts. Only what they ticked. */
      smsConsent: z.literal("on").optional(),
    }),
    run: formAction(savePhoneAfterSignup),
  }),
} satisfies Record<string, MobileAction>;
