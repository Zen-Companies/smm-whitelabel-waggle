// One Facebook Page per business (board "One Facebook Page per business", approved 8 Dec).
// Pure: no I/O.
//
// Facebook connects through Zernio's headless mode: after the Facebook sign-in the browser comes
// back to /connect/facebook/return with the sign-in data, and Waggle shows its own one-choice
// picker (/connect/facebook/page) instead of Zernio's screen, where every ticked Page became a
// connected account on the same business. Once a Page is picked, the browser goes on to the same
// return address a connect uses today, with the params Zernio sends on a success, so everything
// after (connect trace, reconcile, setup step 2, Settings) runs unchanged.

import { z } from "zod";
import type { FacebookPage, FacebookUserProfile } from "@/lib/social/types";
import {
  connectReturnHref,
  DEFAULT_RETURN,
  firstConnectHref,
  safeReturnPath,
  withParams,
} from "./connect-return";

/** Platforms that connect through Waggle's own picker (Facebook only for now, decision 4). */
const OWN_PICKER: readonly string[] = ["facebook"];

export const usesOwnPicker = (platform: string): boolean => OWN_PICKER.includes(platform);

export const FACEBOOK_RETURN_PATH = "/connect/facebook/return";
export const FACEBOOK_PICKER_PATH = "/connect/facebook/page";

/** How long the sign-in waits for a pick (the cookie's life). */
export const PICK_WINDOW_MS = 10 * 60 * 1000;

/**
 * Where the connect started and how it comes back: `here` (this tab, the page it started from or
 * setup step 2 for the brand's first account) or `tab` (the new tab's /connect/done).
 */
export interface ReturnContext {
  via: "here" | "tab";
  origin: string;
  firstAccount: boolean;
}

/** Our own params on the return address (Zernio keeps them; its own overwrite same names). */
const OUR_PARAMS = ["via", "back", "first"] as const;

/** Pure: the address Zernio sends the Facebook sign-in back to. */
export function facebookReturnHref(ctx: ReturnContext): string {
  return withParams(FACEBOOK_RETURN_PATH, {
    via: ctx.via,
    back: ctx.origin,
    first: ctx.firstAccount ? "1" : null,
  });
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** Pure: our params on the return, checked (an origin off the allowlist falls back). */
export function parseReturnContext(params: Params): ReturnContext {
  return {
    via: get(params, "via") === "tab" ? "tab" : "here",
    origin: safeReturnPath(get(params, "back")) ?? DEFAULT_RETURN,
    firstAccount: get(params, "first") === "1",
  };
}

/** Pure: the return address the connect would have had without the picker (today's). */
export function normalReturnHref(ctx: ReturnContext): string {
  if (ctx.via === "tab") {
    return withParams("/connect/done", {
      platform: "facebook",
      back: ctx.firstAccount ? firstConnectHref("facebook") : ctx.origin,
    });
  }
  return connectReturnHref({
    origin: ctx.origin,
    platform: "facebook",
    firstAccount: ctx.firstAccount,
  });
}

/**
 * Pure: a return with no Page to pick (a success Zernio finished itself, or an error): today's
 * return address with Zernio's params passed through unchanged (ours left out).
 */
export function passThroughHref(ctx: ReturnContext, params: URLSearchParams): string {
  const theirs: Record<string, string> = {};
  for (const [key, value] of params) {
    if (!(OUR_PARAMS as readonly string[]).includes(key)) theirs[key] = value;
  }
  return withParams(normalReturnHref(ctx), theirs);
}

/**
 * Zernio's correlation params from the sign-in's return (`request_id`, `stage`), carried on to the
 * picker's final redirect so the connect trace keeps them (8 Dec). Empty when Zernio sent none.
 */
export interface ZernioTrace {
  requestId: string | null;
  stage: string | null;
}

const traceValue = (v: string | null | undefined, max: number): string | null =>
  v && v.length <= max && /^[A-Za-z0-9_.:-]+$/.test(v) ? v : null;

/** Pure: `request_id` and `stage` from the return's params (ids and short codes only). */
export function traceOf(params: URLSearchParams): ZernioTrace {
  return {
    requestId: traceValue(params.get("request_id"), 100),
    stage: traceValue(params.get("stage"), 40),
  };
}

const traceParams = (t: Partial<ZernioTrace> | null | undefined) => ({
  request_id: t?.requestId ?? null,
  stage: t?.stage ?? null,
});

/** Pure: after the pick, today's return address with what Zernio sends on a success. */
export function pickedHref(
  ctx: ReturnContext,
  account: { accountId: string; username: string | null; profileId: string },
  trace?: Partial<ZernioTrace> | null,
): string {
  return withParams(normalReturnHref(ctx), {
    connected: "facebook",
    accountId: account.accountId,
    username: account.username,
    profileId: account.profileId,
    ...traceParams(trace),
  });
}

/** Pure: today's return address with a connect error, said in place there. */
export function pickErrorHref(
  ctx: ReturnContext,
  error: string,
  trace?: Partial<ZernioTrace> | null,
): string {
  return withParams(normalReturnHref(ctx), { error, platform: "facebook", ...traceParams(trace) });
}

const userProfileSchema = z.object({
  id: z.string().max(100).optional(),
  name: z.string().max(200).optional(),
  // A picture link can be long; it's only passed back to Zernio.
  profilePicture: z.string().max(2000).optional(),
});

/**
 * VERIFY (staging, a real Facebook connect): the names on Zernio's headless return. From
 * docs.zernio.com/connect/get-connect-url (8 Dec): `step=select_page`, `profileId`, `tempToken`,
 * `userProfile` (JSON percent-encoded once before being set, so twice on the wire) and
 * `connect_token`. This is the one place they are read.
 */
const selectPageSchema = z.object({
  step: z.literal("select_page"),
  profileId: z.string().min(1).max(100),
  tempToken: z.string().min(1).max(4000),
  connectToken: z.string().min(1).max(4000),
  userProfile: z
    .string()
    .max(4000)
    .transform((raw, ctx) => {
      try {
        // The framework decoded the query once; one more decode, then JSON.
        return JSON.parse(decodeURIComponent(raw)) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "userProfile is not JSON" });
        return z.NEVER;
      }
    })
    .pipe(userProfileSchema),
});

export interface SelectPageReturn {
  profileId: string;
  tempToken: string;
  connectToken: string;
  userProfile: FacebookUserProfile;
}

/** Pure: whether Zernio came back asking for a Page. */
export const asksForPage = (params: URLSearchParams): boolean =>
  params.get("step") === "select_page";

/** Pure: the sign-in data of a `step=select_page` return, or null when anything is off. */
export function parseSelectPageReturn(params: URLSearchParams): SelectPageReturn | null {
  const parsed = selectPageSchema.safeParse({
    step: params.get("step") ?? undefined,
    profileId: params.get("profileId") ?? undefined,
    tempToken: params.get("tempToken") ?? undefined,
    connectToken: params.get("connect_token") ?? undefined,
    userProfile: params.get("userProfile") ?? undefined,
  });
  if (!parsed.success) return null;
  const { profileId, tempToken, connectToken, userProfile } = parsed.data;
  return { profileId, tempToken, connectToken, userProfile };
}

/** What the picker keeps between the return and the pick (sealed in an http-only cookie). */
export const pickCookieSchema = z.object({
  v: z.literal(1),
  tenantId: z.string().min(1),
  profileId: z.string().min(1),
  tempToken: z.string().min(1),
  connectToken: z.string().min(1),
  userProfile: userProfileSchema,
  via: z.enum(["here", "tab"]),
  origin: z.string(),
  firstAccount: z.boolean(),
  createdAt: z.number().int(),
  // Zernio's correlation params (8 Dec); older cookies have none.
  requestId: z.string().max(100).nullish(),
  stage: z.string().max(40).nullish(),
});
export type PickCookie = z.infer<typeof pickCookieSchema>;

/**
 * Pure: the cookie's payload when it's well formed, within its 10 minutes, and for this brand;
 * otherwise null (the picker then offers to start the Facebook connect again).
 */
export function validPick(raw: unknown, tenantId: string, now: number): PickCookie | null {
  const parsed = pickCookieSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  if (p.tenantId !== tenantId) return null;
  if (now < p.createdAt || now - p.createdAt > PICK_WINDOW_MS) return null;
  // The origin is checked again: only our own pages.
  const origin = safeReturnPath(p.origin);
  return origin ? { ...p, origin } : null;
}

export const contextOf = (p: PickCookie): ReturnContext => ({
  via: p.via,
  origin: p.origin,
  firstAccount: p.firstAccount,
});

/** A Page on the picker: `takenBy` is the other business it's already on, if any. */
export interface PickerPage extends FacebookPage {
  takenBy: string | null;
}

/** Another business of the organization and the Facebook Pages connected there. */
export interface OtherBusiness {
  name: string;
  /** Page ids (Zernio's `platformUserId` of its active Facebook accounts). */
  pageIds: readonly string[];
  /** Names of its active Facebook accounts whose Page id Zernio didn't give. */
  pageNamesWithoutId: readonly string[];
}

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * Pure: each Page, greyed when it's already on another business (decision 3): matched on the
 * Page id; by name only for an account Zernio gave no Page id for.
 */
export function markTaken(
  pages: readonly FacebookPage[],
  others: readonly OtherBusiness[],
): PickerPage[] {
  return pages.map((page) => {
    const owner = others.find(
      (o) =>
        o.pageIds.includes(page.id) || o.pageNamesWithoutId.some((n) => sameName(n, page.name)),
    );
    return { ...page, takenBy: owner?.name ?? null };
  });
}

export type PickDecision =
  /** No Page: today's "Facebook didn't share a Page" path. */
  | { kind: "none" }
  /** Exactly one Page, not taken: connect it straight away, no screen (decision 1). */
  | { kind: "auto"; pageId: string }
  /** The picker; `preselected` only when one Page is pickable. */
  | { kind: "choose"; preselected: string | null };

/** Pure: what to do with the Pages Facebook allowed. */
export function pickDecision(pages: readonly PickerPage[]): PickDecision {
  if (pages.length === 0) return { kind: "none" };
  const pickable = pages.filter((p) => !p.takenBy);
  if (pages.length === 1 && pickable.length === 1) return { kind: "auto", pageId: pickable[0].id };
  return { kind: "choose", preselected: pickable.length === 1 ? pickable[0].id : null };
}

/** Pure: up to two letters for a Page's avatar ("Harbour Bean Café" → "HB"). */
export function pageInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.slice(0, 2).map((w) => w[0]!.toLocaleUpperCase());
  return letters.join("") || "?";
}

/** Pure: a Page row's second line, `@username · category` (either alone when one is missing). */
export function pageSubline(page: Pick<FacebookPage, "username" | "category">): string {
  return [page.username ? `@${page.username.replace(/^@/, "")}` : null, page.category]
    .filter(Boolean)
    .join(" · ");
}
