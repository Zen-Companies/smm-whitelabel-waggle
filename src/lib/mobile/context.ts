import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { User } from "@supabase/supabase-js";

/** Who a phone request runs as, and which organization and brand the app has open. */
export interface MobileContext {
  /** The login's Supabase access token. Not trusted as is: Supabase checks it on every use. */
  token: string;
  /** Only a choice, like the cookies on the website: membership and RLS still decide. */
  orgId?: string;
  brandId?: string;
  /** The phone's IANA time zone ("Asia/Manila"), as the browser's cookie. Unchecked. */
  timeZone?: string;
  /** The token's user once Supabase has checked it (getCurrentUser), for the rest of this request. */
  user?: User;
}

/** The organization or brand the app named isn't open to this login: the endpoint answers 403. */
export class BrandUnavailable extends Error {
  constructor() {
    super("the organization or brand the app has open isn't available to this login");
    this.name = "BrandUnavailable";
  }
}

const storage = new AsyncLocalStorage<MobileContext>();

/**
 * Runs `fn` as the phone app's login instead of the browser's cookies: createServerSupabase() and
 * the open organization and brand follow `ctx`, also in work left for after(). Only the phone
 * app's endpoint (a Route Handler) opens this. Not inside a page render: React's cache() keeps
 * results for the whole render there, so two logins in one render would share them.
 */
export function runAsMobile<T>(ctx: MobileContext, fn: () => Promise<T>): Promise<T> {
  // A copy: a brand opened by `fn` is open for the rest of `fn` only (setBrandCookie).
  return storage.run({ ...ctx }, fn);
}

/** The phone request this code runs in, or null: the website, jobs, webhooks and /api/mcp. */
export function mobileContext(): MobileContext | null {
  return storage.getStore() ?? null;
}
