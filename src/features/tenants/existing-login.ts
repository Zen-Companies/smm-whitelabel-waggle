// Fix 9 (approved 4 Dec): signing up again with an email that already has a login. Supabase answers
// "User already registered" (code `user_already_exists`); the sign-up shows the three ways in
// instead, as the invite sign-up does (orgs/join-actions.ts). Pure, tested.

import { z } from "zod";
import { signupStartPath, type StartPlan } from "@/lib/checkout-link";

export const EXISTING_LOGIN = "You already have a Waggle login with this email.";

/** Pure: Supabase's "this email already has a login" answer to a sign-up. */
export function isAlreadyRegistered(error: { code?: string | null; message?: string }): boolean {
  if (error.code === "user_already_exists" || error.code === "email_exists") return true;
  return /already (been )?registered|already exists/i.test(error.message ?? "");
}

const emailParam = z.email().max(254);

/** Pure: an email from a link (`?email=`) to fill the field with, or undefined. Never trusted. */
export function prefillEmail(value: unknown): string | undefined {
  const v = typeof value === "string" ? value.trim() : "";
  const ok = emailParam.safeParse(v);
  return ok.success ? ok.data : undefined;
}

/**
 * Pure: where "Sign in" and "Forgot your password?" go, the email filled in. A plan picked on the
 * site rides along as sign-in's `next` (it opens that plan's checkout, as Google's sign-up does);
 * otherwise a `next` the form had is kept.
 */
export function existingLoginLinks(
  email: string,
  { plan, next }: { plan?: StartPlan; next?: string } = {},
): { signIn: string; forgot: string } {
  const filled = prefillEmail(email);
  const login = new URLSearchParams();
  if (filled) login.set("email", filled);
  const carry = plan ? signupStartPath(plan) : next;
  if (carry) login.set("next", carry);
  const forgot = new URLSearchParams();
  if (filled) forgot.set("email", filled);
  const q = (p: URLSearchParams) => (p.size ? `?${p.toString()}` : "");
  return { signIn: `/login${q(login)}`, forgot: `/forgot${q(forgot)}` };
}
