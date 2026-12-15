import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
const later: Array<() => Promise<void>> = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => later.push(fn) }));
const trackConversion = vi.fn(async () => {});
vi.mock("@/lib/social", () => ({ getSocialProvider: () => ({ trackConversion }) }));

import { cookies, headers } from "next/headers";

import {
  buildServerConversion,
  sendServerConversion,
  clientIp,
  cookieValue,
  visitorOptsOut,
  type VisitorRequest,
} from "./server-conversion";

const now = new Date("2026-12-14T18:00:00Z");
const live: VisitorRequest = {
  host: "app.gowaggle.ai",
  cookieHeader: "_fbp=fb.1.1765.111; _fbc=fb.1.1765.AbC-d_e; other=1",
  gpc: null,
  forwardedFor: "203.0.113.7, 10.0.0.1",
  userAgent: "Mozilla/5.0 (iPhone)",
};
const env = { profileId: "prof_1" };
const signup = {
  event: "CompleteRegistration" as const,
  key: "user-1",
  userId: "user-1",
  email: " Owner@Example.com ",
  now,
};

describe("buildServerConversion", () => {
  it("builds a signup with the browser tag's event id and the visitor's match keys", () => {
    expect(buildServerConversion(signup, live, env)).toEqual({
      profileId: "prof_1",
      eventName: "CompleteRegistration",
      eventId: "reg-user-1",
      eventTime: 1797271200,
      sourceUrl: "https://app.gowaggle.ai/signup",
      user: {
        email: "owner@example.com",
        externalId: "user-1",
        ipAddress: "203.0.113.7",
        userAgent: "Mozilla/5.0 (iPhone)",
        clickIds: { fbc: "fb.1.1765.AbC-d_e", fbp: "fb.1.1765.111" },
      },
    });
  });

  it("carries the plan's value on a trial or a paid start", () => {
    const c = buildServerConversion(
      { ...signup, event: "StartTrial", key: "cs_1", valueUsd: 49 },
      live,
      env,
    );
    expect(c).toMatchObject({
      eventName: "StartTrial",
      eventId: "trial-cs_1",
      value: 49,
      currency: "USD",
      sourceUrl: "https://app.gowaggle.ai/plan",
    });
  });

  it("sends nothing without a profile", () => {
    expect(buildServerConversion(signup, live, { profileId: undefined })).toBeNull();
    expect(buildServerConversion(signup, live, { profileId: "  " })).toBeNull();
  });

  it("sends nothing off the live app", () => {
    for (const host of ["hive-723mp4.gowaggle.ai", "localhost:3000", null]) {
      expect(buildServerConversion(signup, { ...live, host }, env)).toBeNull();
    }
  });

  it("off the live app (staging), sends only with a test code, so nothing is counted", () => {
    const staging = { ...live, host: "hive-723mp4.gowaggle.ai" };
    expect(
      buildServerConversion(signup, staging, { profileId: "prof_1", testCode: "TEST123" }),
    ).toMatchObject({ testCode: "TEST123", sourceUrl: "https://hive-723mp4.gowaggle.ai/signup" });
    expect(
      buildServerConversion(signup, { ...staging, host: null }, { ...env, testCode: "TEST123" }),
    ).toBeNull();
  });

  it("sends nothing for a visitor who opted out", () => {
    expect(buildServerConversion(signup, { ...live, gpc: "1" }, env)).toBeNull();
    expect(
      buildServerConversion(signup, { ...live, cookieHeader: "a=1; waggle_no_ads=1" }, env),
    ).toBeNull();
  });

  it("leaves out what the request doesn't have, and click ids that don't look like one", () => {
    const c = buildServerConversion(
      { ...signup, email: undefined },
      { ...live, cookieHeader: "_fbc=<script>", forwardedFor: null, userAgent: null },
      env,
    );
    expect(c?.user).toEqual({ externalId: "user-1" });
  });

  it("adds the test code when one is set", () => {
    expect(
      buildServerConversion(signup, live, { profileId: "prof_1", testCode: " TEST123 " }),
    ).toMatchObject({ testCode: "TEST123" });
  });
});

describe("helpers", () => {
  it("reads a cookie by exact name", () => {
    expect(cookieValue("x_fbp=1; _fbp=2", "_fbp")).toBe("2");
    expect(cookieValue("_fbp=", "_fbp")).toBeUndefined();
    expect(cookieValue("", "_fbp")).toBeUndefined();
  });
  it("takes the first forwarded address", () => {
    expect(clientIp("203.0.113.7, 10.0.0.1")).toBe("203.0.113.7");
    expect(clientIp(null)).toBeUndefined();
  });
  it("treats Global Privacy Control as an opt-out", () => {
    expect(visitorOptsOut({ cookieHeader: "", gpc: "1" })).toBe(true);
    expect(visitorOptsOut({ cookieHeader: "", gpc: null })).toBe(false);
  });
});

describe("sendServerConversion (review fix, 15 Dec)", () => {
  it("reads the visitor now and sends after the response, never holding it up", async () => {
    vi.mocked(headers).mockResolvedValue(
      new Headers({ host: "app.gowaggle.ai", "user-agent": "UA" }) as never,
    );
    vi.mocked(cookies).mockResolvedValue({ getAll: () => [] } as never);
    vi.stubEnv("ZERNIO_CONVERSIONS_PROFILE_ID", "prof_1");
    await sendServerConversion({
      event: "CompleteRegistration",
      key: "user-1",
      userId: "user-1",
      email: "a@b.co",
    });
    expect(trackConversion).not.toHaveBeenCalled();
    expect(later).toHaveLength(1);
    await later[0]!();
    expect(trackConversion).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
});
