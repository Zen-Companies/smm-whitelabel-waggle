import { describe, expect, it } from "vitest";
import { appSwitchTip, CONNECT_HINTS, connectHint, isIosAgent } from "./connect-hints";
import { CONNECTABLE, hasSetupCard, PLATFORM_IDS, PLATFORMS } from "./platforms";

const hints = Object.entries(CONNECT_HINTS).flatMap(([id, h]) => (h ? [[id, h] as const] : []));

describe("connect hints", () => {
  it("has an entry, a hint or an explicit null, for every platform", () => {
    for (const id of PLATFORM_IDS) expect(CONNECT_HINTS).toHaveProperty(id);
  });

  it("has a hint for every platform connected by sign-in or a setup card", () => {
    const open = PLATFORM_IDS.filter(
      (id) => CONNECTABLE.includes(id) || hasSetupCard(id) || PLATFORMS[id].connect === "setup",
    );
    for (const id of open) expect(CONNECT_HINTS[id], id).not.toBeNull();
  });

  it.each(hints)("%s: short, plain, never says Zernio", (_, h) => {
    expect(h.needs.length).toBeLessThanOrEqual(50);
    expect(h.needs).not.toMatch(/\.$/);
    const sentences = h.detail.split(/(?<=[.?!])\s+/).filter(Boolean);
    expect(sentences.length).toBeGreaterThanOrEqual(1);
    expect(sentences.length).toBeLessThanOrEqual(3);
    expect(h.detail.length).toBeLessThanOrEqual(200);
    for (const text of [h.needs, h.detail]) {
      expect(text).not.toMatch(/zernio|oauth|token|scope|waba|webhook/i);
    }
    expect(h.needs).not.toMatch(/\bAPI\b/);
    expect(h.docs).toMatch(/^https:\/\/docs\.zernio\.com\/platforms\//);
  });

  it("says Threads signs in through a business or creator Instagram", () => {
    expect(connectHint("threads")?.needs).toMatch(/business or creator Instagram/);
  });

  it("is null for unknown ids", () => {
    expect(connectHint("myspace")).toBeNull();
  });
});

describe("appSwitchTip", () => {
  it("tips iPhone owners on Instagram and Threads only", () => {
    expect(appSwitchTip("threads", true)).toMatch(/come back to this tab/);
    expect(appSwitchTip("instagram", true)).not.toBeNull();
    expect(appSwitchTip("facebook", true)).toBeNull();
    expect(appSwitchTip("instagram", false)).toBeNull();
  });

  it("knows an iPhone", () => {
    expect(
      isIosAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Safari"),
    ).toBe(true);
    expect(isIosAgent("Mozilla/5.0 (Linux; Android 14)")).toBe(false);
    expect(isIosAgent(null)).toBe(false);
  });
});
