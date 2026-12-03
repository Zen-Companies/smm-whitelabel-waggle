import { describe, expect, it } from "vitest";
import { detectDropOffs, type DropOffKind } from "./detect";
import type { OwnerFacts } from "./facts-assemble";

const MIN = 60_000;
const NOW = new Date("2026-12-01T12:00:00.000Z");
const STARTED = new Date("2026-12-01T00:00:00.000Z");
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * MIN).toISOString();

function ownerFacts(overrides: Partial<OwnerFacts> = {}): OwnerFacts {
  return {
    userId: "user-1",
    organizationId: "org-1",
    tenantId: "tenant-1",
    business: "Acme",
    plan: null,
    source: null,
    signedUpAt: ago(5),
    connectStartedAt: ago(4),
    connectedAt: null,
    scanFinishedAt: null,
    missedCount: null,
    setupPassed: false,
    setupDone: false,
    setupScreen: null,
    lastActivityAt: ago(1),
    checkoutOpenedAt: null,
    checkoutExpiredAt: null,
    cardAddedAt: null,
    billingStatus: null,
    trialCanceledAt: null,
    firstChargeFailedAt: null,
    isInternal: false,
    ...overrides,
  };
}

const kinds = (f: OwnerFacts): DropOffKind[] =>
  detectDropOffs([f], NOW, STARTED).map((d) => d.kind);

describe("detectDropOffs", () => {
  it("never_connected fires at 60 min, not 1 min before", () => {
    const base = { connectStartedAt: null };
    expect(kinds(ownerFacts({ ...base, signedUpAt: ago(59) }))).toEqual([]);
    const out = detectDropOffs([ownerFacts({ ...base, signedUpAt: ago(60) })], NOW, STARTED);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      kind: "never_connected",
      subjectKey: "never_connected:org-1",
      at: ago(60),
    });
  });

  it("never_connected uses the user id when there is no organization", () => {
    const out = detectDropOffs(
      [ownerFacts({ connectStartedAt: null, organizationId: null, signedUpAt: ago(90) })],
      NOW,
      STARTED,
    );
    expect(out.map((d) => d.subjectKey)).toEqual(["never_connected:user-1"]);
  });

  it("never_connected does not fire once a connect was started", () => {
    expect(kinds(ownerFacts({ signedUpAt: ago(300) }))).toEqual([]);
  });

  it("empty_scan fires when a scan finished with zero missed messages", () => {
    expect(kinds(ownerFacts({ scanFinishedAt: ago(10), missedCount: 0 }))).toEqual(["empty_scan"]);
    expect(kinds(ownerFacts({ scanFinishedAt: ago(10), missedCount: 3 }))).toEqual([]);
    expect(kinds(ownerFacts({ scanFinishedAt: null, missedCount: 0 }))).toEqual([]);
    const [d] = detectDropOffs(
      [ownerFacts({ scanFinishedAt: ago(10), missedCount: 0 })],
      NOW,
      STARTED,
    );
    expect(d?.at).toBe(ago(10));
  });

  it("quit_setup fires at 60 min of inactivity, not 1 min before", () => {
    const base = { setupPassed: true, setupDone: false, setupScreen: "voice" };
    expect(kinds(ownerFacts({ ...base, lastActivityAt: ago(59) }))).toEqual([]);
    const out = detectDropOffs([ownerFacts({ ...base, lastActivityAt: ago(60) })], NOW, STARTED);
    expect(out.map((d) => d.kind)).toEqual(["quit_setup"]);
    expect(out[0]?.at).toBe(ago(60));
  });

  it("quit_setup needs setup passed, setup not finished and a setup screen", () => {
    const stale = { lastActivityAt: ago(120) };
    expect(kinds(ownerFacts({ ...stale, setupPassed: false, setupScreen: "voice" }))).toEqual([]);
    expect(
      kinds(ownerFacts({ ...stale, setupPassed: true, setupDone: true, setupScreen: "voice" })),
    ).toEqual([]);
    expect(kinds(ownerFacts({ ...stale, setupPassed: true, setupScreen: null }))).toEqual([]);
  });

  it("quit_setup fires for a connected owner (connecting passes setup) who never finished", () => {
    expect(
      kinds(
        ownerFacts({
          lastActivityAt: ago(60),
          connectedAt: ago(200),
          setupPassed: true,
          setupDone: false,
          setupScreen: "voice",
        }),
      ),
    ).toEqual(["quit_setup"]);
  });

  it("left_checkout fires at 30 min, not 1 min before", () => {
    expect(kinds(ownerFacts({ checkoutOpenedAt: ago(29) }))).toEqual([]);
    const out = detectDropOffs([ownerFacts({ checkoutOpenedAt: ago(30) })], NOW, STARTED);
    expect(out.map((d) => d.kind)).toEqual(["left_checkout"]);
    expect(out[0]?.at).toBe(ago(30));
  });

  it("left_checkout does not fire when a card was added after opening", () => {
    expect(kinds(ownerFacts({ checkoutOpenedAt: ago(40), cardAddedAt: ago(35) }))).toEqual([]);
  });

  it("left_checkout still fires when the card was added before this checkout", () => {
    expect(kinds(ownerFacts({ checkoutOpenedAt: ago(40), cardAddedAt: ago(90) }))).toEqual([
      "left_checkout",
    ]);
  });

  it("left_checkout does not fire for active, trialing or past_due billing", () => {
    for (const billingStatus of ["active", "trialing", "past_due"]) {
      expect(kinds(ownerFacts({ checkoutOpenedAt: ago(40), billingStatus }))).toEqual([]);
    }
  });

  it("left_checkout fires at 5 min when the checkout session expired after opening", () => {
    expect(kinds(ownerFacts({ checkoutOpenedAt: ago(5), checkoutExpiredAt: ago(2) }))).toEqual([
      "left_checkout",
    ]);
    expect(kinds(ownerFacts({ checkoutOpenedAt: ago(5), checkoutExpiredAt: ago(9) }))).toEqual([]);
  });

  it("trial_cancelled fires on a cancel time", () => {
    const out = detectDropOffs([ownerFacts({ trialCanceledAt: ago(1) })], NOW, STARTED);
    expect(out.map((d) => d.kind)).toEqual(["trial_cancelled"]);
    expect(out[0]?.at).toBe(ago(1));
  });

  it("first_charge_failed fires on a failure time", () => {
    const out = detectDropOffs([ownerFacts({ firstChargeFailedAt: ago(1) })], NOW, STARTED);
    expect(out.map((d) => d.kind)).toEqual(["first_charge_failed"]);
    expect(out[0]?.at).toBe(ago(1));
  });

  it("skips every kind whose moment is before the watcher started", () => {
    const longAgo = ago(600);
    const everything = ownerFacts({
      signedUpAt: longAgo,
      connectStartedAt: null,
      connectedAt: longAgo,
      setupPassed: true,
      scanFinishedAt: longAgo,
      missedCount: 0,
      setupScreen: "voice",
      lastActivityAt: longAgo,
      checkoutOpenedAt: longAgo,
      trialCanceledAt: longAgo,
      firstChargeFailedAt: longAgo,
    });
    expect(
      detectDropOffs([everything], NOW, STARTED)
        .map((d) => d.kind)
        .sort(),
    ).toEqual(
      [
        "empty_scan",
        "first_charge_failed",
        "left_checkout",
        "never_connected",
        "quit_setup",
        "trial_cancelled",
      ].sort(),
    );
    const startedLater = new Date(NOW.getTime() - 10 * MIN);
    expect(detectDropOffs([everything], NOW, startedLater)).toEqual([]);
  });

  it("skips internal owners for every kind", () => {
    const everything = ownerFacts({
      isInternal: true,
      signedUpAt: ago(500),
      connectStartedAt: null,
      connectedAt: ago(400),
      setupPassed: true,
      scanFinishedAt: ago(300),
      missedCount: 0,
      setupScreen: "voice",
      lastActivityAt: ago(200),
      checkoutOpenedAt: ago(100),
      trialCanceledAt: ago(50),
      firstChargeFailedAt: ago(40),
    });
    expect(detectDropOffs([everything], NOW, STARTED)).toEqual([]);
  });

  it("carries the facts through and handles many owners", () => {
    const a = ownerFacts({ userId: "a", organizationId: "org-a", trialCanceledAt: ago(1) });
    const b = ownerFacts({ userId: "b", organizationId: "org-b" });
    const out = detectDropOffs([a, b], NOW, STARTED);
    expect(out).toHaveLength(1);
    expect(out[0]?.facts).toBe(a);
    expect(out[0]?.subjectKey).toBe("trial_cancelled:org-a");
  });
});
