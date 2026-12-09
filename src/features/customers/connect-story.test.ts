import { describe, expect, it } from "vitest";
import type { ProviderLog } from "@/lib/social";
import {
  buildStory,
  cameBackLine,
  contextLine,
  ownerSaidLine,
  screenName,
  connectStatusLabel,
  deduce,
  findLinkRequest,
  findSignIn,
  fixHint,
  logWindow,
  type TraceAttempt,
  gapText,
  groupLabel,
  groupTries,
  tryInProgress,
  tryWording,
} from "./connect-story";

const T0 = "2026-11-26T16:57:24.000Z";
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000);
const iso = (min: number) => at(min).toISOString();

const attempt = (over: Partial<TraceAttempt> = {}): TraceAttempt => ({
  platform: "facebook",
  startedAt: T0,
  returnedAt: null,
  outcome: null,
  outcomeAt: null,
  userAgentClass: "desktop_browser",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131",
  zernioRequestId: null,
  ...over,
});

const log = (over: Partial<ProviderLog>): ProviderLog => ({
  type: "api_request",
  status: "success",
  statusCode: 200,
  action: null,
  eventType: null,
  errorMessage: null,
  errorCode: null,
  platform: null,
  accountId: null,
  successUsername: null,
  successAccountType: null,
  requestId: null,
  method: "GET",
  path: "/api/v1/connect/facebook",
  operationId: "getConnectUrl",
  createdAt: T0,
  ...over,
});

const linkOk = log({ requestId: "3018941fabcdef", createdAt: iso(0) });
const connected = log({
  type: "connections",
  platform: "facebook",
  action: "account.connected",
  eventType: "connect_success",
  successUsername: "harbourbean",
  successAccountType: "business",
  path: null,
  operationId: null,
  statusCode: null,
  createdAt: iso(3),
});
const noPages = log({
  type: "connections",
  platform: "facebook",
  status: "failed",
  action: "account.connect_failed",
  errorMessage: "No Facebook Pages found for this account",
  path: null,
  operationId: null,
  statusCode: null,
  createdAt: iso(2),
});

describe("logWindow", () => {
  it("reads from a minute before the tap to 3 hours after, never past now", () => {
    expect(logWindow(T0, at(600))).toEqual({ from: iso(-1), to: iso(180) });
    expect(logWindow(T0, at(11))).toEqual({ from: iso(-1), to: iso(11) });
  });
});

describe("findLinkRequest", () => {
  it("finds GET /v1/connect/<platform> near the tap", () => {
    expect(findLinkRequest(attempt(), [linkOk])).toBe(linkOk);
  });
  it("ignores other platforms, other calls and calls far from the tap", () => {
    expect(
      findLinkRequest(attempt(), [
        log({ path: "/api/v1/connect/instagram" }),
        log({ path: "/api/v1/posts", operationId: "createPost" }),
        log({ createdAt: iso(10) }),
      ]),
    ).toBeNull();
  });
  it("prefers the request id Waggle saved", () => {
    const other = log({ requestId: "b", createdAt: iso(0) });
    const mine = log({ requestId: "a", createdAt: iso(1) });
    expect(findLinkRequest(attempt({ zernioRequestId: "a" }), [other, mine])).toBe(mine);
  });
  it("accepts a path with a query", () => {
    const l = log({ path: "/api/v1/connect/facebook?profileId=p" });
    expect(findLinkRequest(attempt(), [l])).toBe(l);
  });
});

describe("findSignIn", () => {
  it("takes the first answer for the platform after the tap", () => {
    expect(findSignIn(attempt(), [connected, noPages], null)).toBe(noPages);
  });
  it("doesn't borrow the next try's answer", () => {
    expect(findSignIn(attempt(), [connected], iso(2))).toBeNull();
  });
  it("ignores other platforms and API request entries", () => {
    expect(
      findSignIn(attempt(), [{ ...connected, platform: "instagram" }, linkOk], null),
    ).toBeNull();
  });
});

describe("buildStory", () => {
  it("in progress with no answer: link made, waiting on Facebook, most likely box", () => {
    const s = buildStory({ attempt: attempt(), logs: [linkOk], nextStartedAt: null, now: at(11) });
    expect(s.steps.map((x) => [x.key, x.state])).toEqual([
      ["tapped", "done"],
      ["link", "done"],
      ["signin", "waiting"],
      ["back", "todo"],
      ["connected", "todo"],
    ]);
    expect(s.steps[1]).toMatchObject({ detail: "200 OK", requestId: "3018941fabcdef" });
    expect(s.steps[2]!.detail).toBe("no answer from Facebook yet (Zernio has no callback)");
    expect(s.likely?.headline).toBe(
      "In progress · 11 min, probably still on Facebook's screens. Nothing back yet, not an error on our side.",
    );
    expect(s.likely?.reason).toMatch(/no Facebook Page/);
    expect(s.likely?.basis).toMatch(/^Deduced by Waggle/);
  });

  it("connected: all done, no most likely", () => {
    const s = buildStory({
      attempt: attempt({ returnedAt: iso(4), outcome: "connected", outcomeAt: iso(4) }),
      logs: [linkOk, connected],
      nextStartedAt: null,
      now: at(30),
    });
    expect(s.steps.every((x) => x.state === "done")).toBe(true);
    expect(s.steps[2]!.detail).toBe("connected · @harbourbean · business account");
    expect(s.likely).toBeNull();
  });

  it("Zernio's error word for word, with the fix", () => {
    const s = buildStory({
      attempt: attempt({ returnedAt: iso(2), outcome: "failed" }),
      logs: [linkOk, noPages],
      nextStartedAt: null,
      now: at(30),
    });
    expect(s.steps[2]).toMatchObject({
      state: "failed",
      quote: "No Facebook Pages found for this account",
      hint: "Can they fix it? Yes: they need a Facebook Page.",
    });
    expect(s.steps[4]!.state).toBe("failed");
    expect(s.likely).toBeNull();
  });

  it("link never made: Zernio's status and message, request id to send", () => {
    const bad = log({
      status: "failed",
      statusCode: 500,
      errorMessage: "Internal error",
      requestId: "req_9",
    });
    const s = buildStory({ attempt: attempt(), logs: [bad], nextStartedAt: null, now: at(5) });
    expect(s.steps[1]).toMatchObject({
      state: "failed",
      detail: "failed · Zernio 500",
      quote: "Internal error",
      requestId: "req_9",
    });
  });

  it("Zernio unreachable: Waggle's side only, no deduction", () => {
    const s = buildStory({ attempt: attempt(), logs: null, nextStartedAt: null, now: at(5) });
    expect(s.steps.map((x) => x.key)).toEqual(["tapped", "back", "connected"]);
    expect(s.likely).toBeNull();
  });

  it("no link in the log reads as unknown, not failed", () => {
    const s = buildStory({ attempt: attempt(), logs: [], nextStartedAt: null, now: at(5) });
    expect(s.steps[1]).toMatchObject({ state: "unknown", detail: "not in Zernio's log" });
  });
});

describe("after the tap (8 Dec)", () => {
  it("a come-back without finishing is its own step and the most likely headline", () => {
    const s = buildStory({
      attempt: attempt({ cameBackAt: iso(0.15), awayMs: 8000 }),
      logs: [linkOk],
      nextStartedAt: null,
      now: at(1),
    });
    expect(s.steps.map((x) => x.key)).toEqual([
      "tapped",
      "link",
      "signin",
      "came_back",
      "back",
      "connected",
    ]);
    expect(s.steps[3]).toMatchObject({
      title: "Came back to Waggle without finishing",
      detail: "after 8 s",
      state: "failed",
    });
    expect(s.likely?.headline).toBe(
      "Came back to Waggle after 8 s without finishing Facebook's sign-in.",
    );
  });

  it("no come-back step once the sign-in's return arrived", () => {
    const s = buildStory({
      attempt: attempt({ cameBackAt: iso(0.1), awayMs: 6000, returnedAt: iso(1) }),
      logs: null,
      nextStartedAt: null,
      now: at(2),
    });
    expect(s.steps.map((x) => x.key)).toEqual(["tapped", "back", "connected"]);
  });

  it("staff lines: came back, what they said, where and which try", () => {
    expect(cameBackLine({ cameBackAt: T0, awayMs: 8000, returnedAt: null })).toBe(
      "Came back after 8 s without finishing",
    );
    expect(cameBackLine({ cameBackAt: T0, awayMs: null, returnedAt: null })).toBe(
      "Came back without finishing",
    );
    expect(cameBackLine({ cameBackAt: null, awayMs: null, returnedAt: null })).toBeNull();
    expect(ownerSaidLine("closed", null)).toBe('They said: "I closed it"');
    expect(ownerSaidLine("other", "It asked for a code")).toBe(
      'They said: "Something else" · "It asked for a code"',
    );
    expect(ownerSaidLine(null, null)).toBeNull();
    expect(screenName("setup_connect")).toBe("Setup › Connect");
    expect(screenName("catch_up_instagram")).toBe("Catch up instagram");
    expect(
      contextLine({
        originScreen: "settings_accounts",
        tryNumber: 2,
        firstAccount: true,
        msOnScreenBeforeTap: 12_000,
      }),
    ).toBe(
      "From Settings › Connected accounts · 3rd try · first account · 12 s on the screen before tapping",
    );
    expect(
      contextLine({
        originScreen: null,
        tryNumber: 10,
        firstAccount: null,
        msOnScreenBeforeTap: null,
      }),
    ).toBe("11th try");
  });
});

describe("deduce (the most likely table)", () => {
  it("in-app browser", () => {
    const d = deduce(attempt({ userAgentClass: "in_app_tiktok" }), null, at(10));
    expect(d.reason).toBe(
      "Opened inside TikTok's browser, which often breaks sign-in. Ask them to open Waggle in Safari or Chrome.",
    );
  });
  it("iPhone with Instagram", () => {
    const d = deduce(
      attempt({
        platform: "instagram",
        userAgentClass: "mobile_browser",
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      }),
      null,
      at(10),
    );
    expect(d.reason).toBe(
      "On iPhone, Instagram may open its own app and not return to the browser.",
    );
  });
  it("desktop with Facebook", () => {
    expect(deduce(attempt(), null, at(10)).reason).toMatch(/^On a computer the usual reasons/);
  });
  it("no reason for other cases", () => {
    expect(
      deduce(attempt({ platform: "tiktok", userAgentClass: "mobile_browser" }), null, at(10))
        .reason,
    ).toBeNull();
  });
  it("after 2 hours: nothing came back, not our error", () => {
    const d = deduce(attempt({ outcome: "abandoned" }), null, at(200));
    expect(d.headline).toBe(
      "Nothing came back from Facebook: they didn't finish its sign-in. Not an error on our side.",
    );
    expect(d.basis).not.toMatch(/Didn't finish/);
  });
  it("after 15 minutes with nothing back: didn't finish (outcome still null)", () => {
    const d = deduce(attempt(), null, at(16));
    expect(d.headline).toMatch(/^Nothing came back from Facebook/);
  });
  it("platform hints: Threads and LinkedIn, after the browser reason", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
    expect(
      deduce(
        attempt({ platform: "threads", userAgentClass: "mobile_browser", userAgent: iphone }),
        null,
        at(20),
      ).reason,
    ).toBe(
      "Threads needs a business or creator Instagram with Threads turned on, and signs in through Instagram (docs.zernio.com/platforms/threads).",
    );
    expect(
      deduce(attempt({ platform: "linkedin", userAgentClass: "mobile_browser" }), null, at(20))
        .reason,
    ).toBe(
      "LinkedIn: a personal profile or a company Page? They need to be an admin of the Page to connect it.",
    );
    expect(
      deduce(attempt({ platform: "threads", userAgentClass: "in_app_instagram" }), null, at(20))
        .reason,
    ).toMatch(/^Opened inside Instagram's browser.*Threads needs a business or creator/);
  });
  it("counts minutes from the link", () => {
    expect(deduce(attempt(), iso(1), at(11)).headline).toMatch(/· 10 min/);
  });
});

describe("fixHint", () => {
  it("knows a few of Zernio's messages", () => {
    expect(fixHint("No Facebook Pages found for this account", "facebook")).toMatch(
      /Facebook Page/,
    );
    expect(fixHint("Something else", "facebook")).toBeNull();
    expect(fixHint(null, "facebook")).toBeNull();
  });
});

describe("status label", () => {
  const now = at(11);
  it("in progress under 15 minutes", () => {
    expect(tryInProgress({ outcome: null, startedAt: T0 }, now)).toBe("In progress · 11 min");
    expect(
      connectStatusLabel({
        stage: "connect",
        stageLabel: "Connect",
        lastTry: { outcome: null, startedAt: T0 },
        now,
      }),
    ).toEqual({ label: "In progress · 11 min", inProgress: true });
  });
  it("stuck after 15 minutes, or once the try has an outcome", () => {
    expect(
      connectStatusLabel({
        stage: "connect",
        stageLabel: "Connect",
        lastTry: { outcome: null, startedAt: T0 },
        now: at(15),
      }).label,
    ).toBe("Stuck at Connect");
    expect(
      connectStatusLabel({
        stage: "connect",
        stageLabel: "Connect",
        lastTry: { outcome: null, startedAt: T0 },
        now: at(121),
      }).label,
    ).toBe("Stuck at Connect");
    expect(
      connectStatusLabel({
        stage: "connect",
        stageLabel: "Connect",
        lastTry: { outcome: "failed", startedAt: T0 },
        now,
      }).label,
    ).toBe("Stuck at Connect");
  });
  it("other stages and active are unchanged", () => {
    expect(
      connectStatusLabel({
        stage: "step2",
        stageLabel: "Step 2",
        lastTry: { outcome: null, startedAt: T0 },
        now,
      }).label,
    ).toBe("Stuck at Step 2");
    expect(
      connectStatusLabel({ stage: "active", stageLabel: "Active", lastTry: null, now }).label,
    ).toBe("Active");
  });
  it("a sign-up with no business never tapped Connect", () => {
    expect(
      connectStatusLabel({
        stage: "no_business",
        stageLabel: "No business yet",
        lastTry: null,
        now,
      }),
    ).toEqual({ label: "Signed up · never tapped Connect", inProgress: false });
  });
});

describe("fixHint from Zernio's real failure (23 Nov)", () => {
  it("matches the error code even when the message doesn't say 'no pages'", () => {
    expect(fixHint("Meta returned zero managed Pages", "facebook", "no_facebook_pages")).toMatch(
      /Facebook Page/,
    );
    expect(fixHint("Meta returned zero managed Pages", "facebook")).toMatch(/Facebook Page/);
  });
});

describe("tryWording (whose side, by time)", () => {
  const t = (over: Partial<Parameters<typeof tryWording>[0]> = {}) => ({
    platform: "threads",
    outcome: null,
    startedAt: T0,
    returnedAt: null,
    ...over,
  });
  it("nothing back: in progress for 15 minutes, then didn't finish", () => {
    expect(tryWording(t(), at(3))).toEqual({
      label: "In progress · 3 min",
      tone: "honey",
      inProgress: true,
      note: "Nothing back from Threads yet: they're probably still on its sign-in. Not an error on our side.",
    });
    expect(tryWording(t(), at(14.9)).inProgress).toBe(true);
    expect(tryWording(t(), at(15))).toEqual({
      label: "Didn't finish",
      tone: "grey",
      inProgress: false,
      note: "Nothing came back from Threads: they didn't finish its sign-in. Not an error on our side.",
    });
    expect(tryWording(t({ outcome: "abandoned" }), at(300)).label).toBe("Didn't finish");
  });
  it("an answer that came back keeps its outcome", () => {
    expect(tryWording(t({ outcome: "failed", returnedAt: iso(1) }), at(2))).toMatchObject({
      label: "Failed",
      tone: "red",
      note: null,
    });
    expect(
      tryWording(t({ outcome: "returned_without_account", returnedAt: iso(1) }), at(2)).label,
    ).toBe("Came back, no account");
    expect(tryWording(t({ outcome: "connected", returnedAt: iso(1) }), at(2)).label).toBe(
      "Connected",
    );
  });
});

describe("groupTries (retries close together)", () => {
  // The real case (6 Dec): LinkedIn, then Threads twice 11 s apart.
  const tries = [
    { id: "a", platform: "linkedin", startedAt: "2026-12-06T07:25:30.000Z" },
    { id: "b", platform: "threads", startedAt: "2026-12-06T07:26:41.000Z" },
    { id: "c", platform: "threads", startedAt: "2026-12-06T07:26:52.000Z" },
  ];
  it("groups back-to-back tries on one platform, newest first", () => {
    const g = groupTries(tries);
    expect(g.map((x) => x.map((a) => a.id))).toEqual([["c", "b"], ["a"]]);
    expect(groupLabel(g[0]!)).toBe("Threads ×2 (11 s apart)");
    expect(groupLabel(g[1]!)).toBe("LinkedIn");
  });
  it("keeps tries apart past the gap or with another platform between", () => {
    const far = [...tries, { id: "d", platform: "threads", startedAt: "2026-12-06T08:00:00.000Z" }];
    expect(groupTries(far).map((x) => x.length)).toEqual([1, 2, 1]);
    const between = [
      { id: "x", platform: "threads", startedAt: "2026-12-06T07:00:00.000Z" },
      { id: "y", platform: "linkedin", startedAt: "2026-12-06T07:00:10.000Z" },
      { id: "z", platform: "threads", startedAt: "2026-12-06T07:00:20.000Z" },
    ];
    expect(groupTries(between).map((x) => x.length)).toEqual([1, 1, 1]);
  });
  it("three or more read 'within'", () => {
    const three = [
      { platform: "threads", startedAt: "2026-12-06T07:00:00.000Z" },
      { platform: "threads", startedAt: "2026-12-06T07:02:00.000Z" },
      { platform: "threads", startedAt: "2026-12-06T07:04:00.000Z" },
    ];
    expect(groupLabel(groupTries(three)[0]!)).toBe("Threads ×3 (within 4 min)");
    expect(gapText(11_000)).toBe("11 s");
    expect(gapText(2 * 3600_000)).toBe("2 h");
  });
});
