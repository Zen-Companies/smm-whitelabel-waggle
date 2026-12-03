import { describe, expect, it } from "vitest";
import { DROP_OFF_KINDS, type DropOff, type DropOffKind } from "./detect";
import { formatAlert, formatRollup } from "./format";
import type { OwnerFacts } from "./facts-assemble";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const APP = "https://app.gowaggle.ai";
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function facts(overrides: Partial<OwnerFacts> = {}): OwnerFacts {
  return {
    userId: "user-1",
    organizationId: "org-1",
    tenantId: "tenant-1",
    business: "Cupcakes & Galore",
    plan: "solo",
    source: { utmSource: "meta", utmCampaign: "c1", utmContent: "hottake_nephew" },
    signedUpAt: ago(2),
    connectStartedAt: ago(2),
    connectedAt: ago(2),
    scanFinishedAt: ago(2),
    missedCount: 0,
    setupPassed: false,
    setupDone: false,
    setupScreen: null,
    lastActivityAt: ago(1),
    checkoutOpenedAt: ago(1),
    checkoutExpiredAt: ago(0),
    cardAddedAt: null,
    billingStatus: null,
    trialCanceledAt: null,
    firstChargeFailedAt: null,
    isInternal: false,
    ...overrides,
  };
}

const dropOff = (kind: DropOffKind, f: OwnerFacts = facts()): DropOff => ({
  kind,
  subjectKey: `${kind}:${f.organizationId ?? f.userId}`,
  at: NOW.toISOString(),
  facts: f,
});

describe("formatAlert", () => {
  it("writes the left_checkout example exactly", () => {
    expect(formatAlert(dropOff("left_checkout"), APP, NOW)).toBe(
      [
        "Left checkout · Cupcakes & Galore (Solo)",
        "Came from: meta ad hottake_nephew · signed up 2 min before",
        "Last step: Opened checkout",
        "Scan found: 0 missed messages",
        "Stripe: checkout expired",
        `Open: ${APP}/admin/customers/tenant-1`,
      ].join("\n"),
    );
  });

  it("links to the user page when there is no tenant (Review Focus 3)", () => {
    const f = facts({
      tenantId: null,
      business: null,
      plan: null,
      scanFinishedAt: null,
      missedCount: null,
    });
    const out = formatAlert(dropOff("never_connected", f), APP, NOW);
    expect(out.split("\n")[0]).toBe("Signed up, didn't connect · No business yet");
    expect(out).toContain(`Open: ${APP}/admin/customers/user/user-1`);
  });

  it("leaves out the Came from line when source is null", () => {
    expect(formatAlert(dropOff("left_checkout", facts({ source: null })), APP, NOW)).not.toContain(
      "Came from",
    );
  });

  it("leaves out Stripe when the checkout has not expired", () => {
    const out = formatAlert(dropOff("left_checkout", facts({ checkoutExpiredAt: null })), APP, NOW);
    expect(out).not.toContain("Stripe:");
  });

  it("formats the signup gap in min, h or d, measured to the drop-off moment", () => {
    const line = (m: number): string =>
      formatAlert(dropOff("left_checkout", facts({ signedUpAt: ago(m) })), APP, NOW).split("\n")[1];
    expect(line(59)).toContain("signed up 59 min before");
    expect(line(300)).toContain("signed up 5 h before");
    expect(line(47 * 60)).toContain("signed up 47 h before");
    expect(line(3 * 24 * 60)).toContain("signed up 3 d before");
  });

  it("ignores now when measuring the gap to the drop-off", () => {
    const later = new Date(NOW.getTime() + 10 * 60 * 60_000);
    const out = formatAlert(dropOff("left_checkout"), APP, later);
    expect(out.split("\n")[1]).toBe("Came from: meta ad hottake_nephew · signed up 2 min before");
  });

  it("says 'ago' from now for never_connected, where the gap would be 0", () => {
    const f = facts({
      signedUpAt: ago(75),
      connectStartedAt: null,
      scanFinishedAt: null,
      missedCount: null,
    });
    const d: DropOff = { ...dropOff("never_connected", f), at: f.signedUpAt };
    expect(formatAlert(d, APP, NOW).split("\n")[1]).toBe(
      "Came from: meta ad hottake_nephew · signed up 1 h ago",
    );
  });

  it("leaves out the signed-up clause when a time does not parse", () => {
    const out = formatAlert(dropOff("left_checkout", facts({ signedUpAt: "nonsense" })), APP, NOW);
    expect(out.split("\n")[1]).toBe("Came from: meta ad hottake_nephew");
    expect(out).not.toContain("NaN");
  });

  it("names the latest step reached", () => {
    const step = (o: Partial<OwnerFacts>): string =>
      formatAlert(dropOff("quit_setup", facts({ checkoutOpenedAt: null, ...o })), APP, NOW)
        .split("\n")
        .find((l) => l.startsWith("Last step: "))!;
    expect(step({ connectStartedAt: null, connectedAt: null, scanFinishedAt: null })).toBe(
      "Last step: Signed up",
    );
    expect(step({ connectedAt: null, scanFinishedAt: null })).toBe("Last step: Started connecting");
    expect(step({ scanFinishedAt: null })).toBe("Last step: Connected");
    expect(step({})).toBe("Last step: Scan finished");
    expect(step({ setupScreen: "voice" })).toBe("Last step: Setup: voice");
  });

  it("only ever emits a title or a fixed prefix, so no free text can appear", () => {
    const titles: Record<DropOffKind, string> = {
      never_connected: "Signed up, didn't connect",
      empty_scan: "Empty What you missed",
      quit_setup: "Quit setup",
      left_checkout: "Left checkout",
      trial_cancelled: "Cancelled the free month",
      first_charge_failed: "First charge failed",
    };
    const prefixes = ["Came from: ", "Last step: ", "Scan found: ", "Stripe: ", "Open: "];
    for (const kind of DROP_OFF_KINDS) {
      const lines = formatAlert(dropOff(kind), APP, NOW).split("\n");
      for (const line of lines) {
        expect(line.startsWith(titles[kind]) || prefixes.some((p) => line.startsWith(p))).toBe(
          true,
        );
      }
    }
  });
});

describe("formatRollup", () => {
  it("lists kinds with counts and leaves out zeros", () => {
    expect(formatRollup({ left_checkout: 6, never_connected: 4, quit_setup: 0 })).toBe(
      "10+ drop-offs in the last hour: 6 left checkout, 4 never connected",
    );
  });
});
