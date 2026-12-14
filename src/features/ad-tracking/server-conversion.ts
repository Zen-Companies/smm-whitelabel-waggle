import "server-only";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { getSocialProvider, type ServerConversion } from "@/lib/social";
import { conversionEventId, cookieOptsOut, LIVE_HOSTS, type ConversionEvent } from "./tags";

// The server's copy of the ad conversions (Jason, 14 Dec: "are we feeding the signup info back
// into Meta?"). The browser tag (conversion-tag.tsx) misses a signup whenever the pixel is
// blocked or the page it sits on never loads; this sends the same event, with the same event id,
// from the server through Zernio, which forwards it to Meta's Conversions API and TikTok's Events
// API. Each keeps one copy of an event id, so a signup seen by both is counted once.
//
// Off unless ZERNIO_CONVERSIONS_PROFILE_ID is set (production only), and never for someone who
// opted out of ad tracking.

/** The events the server sends. The two custom browser events stay browser-only for now. */
export type ServerConversionEvent = Extract<
  ConversionEvent,
  "CompleteRegistration" | "StartTrial" | "Subscribe"
>;

/** What the request tells us about the visitor. */
export interface VisitorRequest {
  host: string | null;
  cookieHeader: string;
  /** The Sec-GPC header (Global Privacy Control). */
  gpc: string | null;
  forwardedFor: string | null;
  userAgent: string | null;
}

/** Pure: whether this visitor said no to ad tracking (the privacy choice cookie, or their browser). */
export function visitorOptsOut(req: Pick<VisitorRequest, "cookieHeader" | "gpc">): boolean {
  return req.gpc?.trim() === "1" || cookieOptsOut(req.cookieHeader);
}

/** Pure: one cookie's value, or undefined. */
export function cookieValue(cookieHeader: string, name: string): string | undefined {
  for (const part of cookieHeader.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) {
      const value = part.slice(at + 1).trim();
      return value || undefined;
    }
  }
  return undefined;
}

/** Pure: the visitor's own address, the first in X-Forwarded-For. */
export function clientIp(forwardedFor: string | null): string | undefined {
  const first = forwardedFor?.split(",")[0]?.trim();
  return first || undefined;
}

// Meta's and TikTok's own first-party cookies: set on .gowaggle.ai by the site's tags, so the app
// sees them. They tie the conversion to the ad click.
const CLICK_ID_SHAPE = /^[A-Za-z0-9._-]{1,500}$/;

export interface ServerConversionInput {
  event: ServerConversionEvent;
  /** The signup's user id, or the checkout session id: what conversionEventId takes. */
  key: string;
  userId: string;
  email: string | undefined;
  valueUsd?: number;
  now: Date;
}

/**
 * Pure: the conversion to send, or null when it must not be sent (no profile configured, not the
 * live app without a test code, or the visitor opted out).
 */
export function buildServerConversion(
  input: ServerConversionInput,
  req: VisitorRequest,
  env: { profileId: string | undefined; testCode?: string | undefined },
): ServerConversion | null {
  const profileId = env.profileId?.trim();
  if (!profileId) return null;
  const host = req.host?.split(":")[0]?.toLowerCase() ?? "";
  const testCode = env.testCode?.trim();
  // Off the live app (staging) only with a test code (15 Dec): the ad platform shows a test event
  // under Test events and never counts it, so staging can be checked without adding sign-ups.
  if (!host || (!LIVE_HOSTS.includes(host) && !testCode)) return null;
  if (visitorOptsOut(req)) return null;
  const clickIds = Object.fromEntries(
    (
      [
        ["fbc", "_fbc"],
        ["fbp", "_fbp"],
        ["ttclid", "ttclid"],
        ["ttp", "_ttp"],
      ] as const
    )
      .map(([key, cookie]) => [key, cookieValue(req.cookieHeader, cookie)] as const)
      .filter(([, value]) => value !== undefined && CLICK_ID_SHAPE.test(value)),
  );
  const ipAddress = clientIp(req.forwardedFor);
  const userAgent = req.userAgent?.trim().slice(0, 400);
  const email = input.email?.trim().toLowerCase();
  const paid = input.event === "StartTrial" || input.event === "Subscribe";
  return {
    profileId,
    eventName: input.event,
    eventId: conversionEventId(input.event, input.key),
    eventTime: Math.floor(input.now.getTime() / 1000),
    sourceUrl: `https://${host}/${input.event === "CompleteRegistration" ? "signup" : "plan"}`,
    ...(paid ? { value: input.valueUsd ?? 0, currency: "USD" } : {}),
    user: {
      ...(email ? { email } : {}),
      // Plain: Zernio hashes it, which gives the same hash the browser tag sends.
      externalId: input.userId,
      ...(ipAddress ? { ipAddress } : {}),
      ...(userAgent ? { userAgent } : {}),
      ...(Object.keys(clickIds).length ? { clickIds } : {}),
    },
    ...(testCode ? { testCode } : {}),
  };
}

/** The longest a conversion call may take (it runs after the response). */
const SEND_TIMEOUT_MS = 4_000;

/**
 * Sends one conversion from the server. The visitor's cookies and headers are read now, in their
 * own request; the call to Zernio runs after the response (`after`), so a slow or failing send
 * never holds a signup, a checkout or the page after Stripe up (review fix, 15 Dec). Never throws:
 * a failed send is reported and the signup or checkout carries on.
 */
export async function sendServerConversion(
  input: Omit<ServerConversionInput, "now">,
): Promise<void> {
  const report = (error: unknown) =>
    // Ids only, never the email (rule 10).
    Sentry.captureException(error, {
      tags: { area: "ad-tracking", event: input.event },
      extra: { key: input.key },
    });
  try {
    const [h, jar] = await Promise.all([headers(), cookies()]);
    const conversion = buildServerConversion(
      { ...input, now: new Date() },
      {
        host: h.get("x-forwarded-host") ?? h.get("host"),
        cookieHeader: jar
          .getAll()
          .map((c) => `${c.name}=${c.value}`)
          .join("; "),
        gpc: h.get("sec-gpc"),
        forwardedFor: h.get("x-forwarded-for"),
        userAgent: h.get("user-agent"),
      },
      {
        profileId: process.env.ZERNIO_CONVERSIONS_PROFILE_ID,
        testCode: process.env.ZERNIO_CONVERSIONS_TEST_CODE,
      },
    );
    if (!conversion) return;
    after(async () => {
      try {
        await getSocialProvider().trackConversion({
          ...conversion,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
      } catch (error) {
        report(error);
      }
    });
  } catch (error) {
    report(error);
  }
}
