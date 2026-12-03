import { describe, expect, it } from "vitest";
import { detectDropOffs } from "./detect";
import { assembleOwnerFacts, FUNNEL_IGNORED_ORG_IDS, type OwnerFactRows } from "./facts-assemble";

// Funnel drop-off alerts (4 Dec): what the watcher knows about each recent sign-up, put together
// from rows already read (the reads themselves are covered in tests/integration).
const U = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const T = "33333333-3333-4333-8333-333333333333";

const empty = (): OwnerFactRows => ({
  signups: [],
  steps: [],
  orgOwners: [],
  tenantOwners: [],
  tenants: [],
  attempts: [],
  catchUps: [],
  missedCounts: [],
  bills: [],
  audits: [],
  signedUpEvents: [],
  staffUserIds: [],
  emails: new Map(),
});

const tenant = (over: Partial<OwnerFactRows["tenants"][number]> = {}) => ({
  id: T,
  name: "Harbour Bean",
  organization_id: ORG,
  setup_screen: "connect",
  setup_done_at: null,
  setup_passed_at: null,
  is_test: false,
  created_at: "2026-12-04T10:00:00Z",
  offboarded_at: null,
  ...over,
});

/** An owner with an organization and a business, signed up at 10:00. */
function owner(): OwnerFactRows {
  return {
    ...empty(),
    signups: [{ user_id: U, at: "2026-12-04T10:00:00Z" }],
    steps: [{ user_id: U, step: "signup_done", at: "2026-12-04T10:00:00Z" }],
    orgOwners: [{ organization_id: ORG, user_id: U, created_at: "2026-12-04T10:00:00Z" }],
    tenantOwners: [{ tenant_id: T, user_id: U, created_at: "2026-12-04T10:00:00Z" }],
    tenants: [tenant()],
    emails: new Map([[U, "owner@example.com"]]),
  };
}

describe("assembleOwnerFacts", () => {
  it("an owner who connected, finished a scan with 0 missed and opened checkout", () => {
    const rows = owner();
    rows.steps.push(
      { user_id: U, step: "checkout_opened", at: "2026-12-04T10:20:00Z" },
      { user_id: U, step: "checkout_opened", at: "2026-12-04T10:30:00Z" },
    );
    rows.attempts = [
      {
        tenant_id: T,
        outcome: "failed",
        started_at: "2026-12-04T10:02:00Z",
        outcome_at: "2026-12-04T10:03:00Z",
      },
      {
        tenant_id: T,
        outcome: "connected",
        started_at: "2026-12-04T10:05:00Z",
        outcome_at: "2026-12-04T10:06:00Z",
      },
    ];
    rows.catchUps = [{ tenant_id: T, finished_at: "2026-12-04T10:10:00Z" }];
    rows.missedCounts = [{ tenant_id: T, count: 0 }];
    rows.bills = [
      {
        organization_id: ORG,
        plan: "solo",
        status: "incomplete",
        pay_link_invoice: null,
        first_paid_at: null,
        updated_at: "2026-12-04T10:30:00Z",
      },
    ];
    rows.signedUpEvents = [
      {
        user_id: U,
        details: {
          utm: JSON.stringify({ utm_source: "meta", utm_campaign: "dec", utm_content: "reel-3" }),
        },
      },
    ];
    const [f] = assembleOwnerFacts(rows);
    expect(f).toEqual({
      userId: U,
      organizationId: ORG,
      tenantId: T,
      business: "Harbour Bean",
      plan: "solo",
      source: { utmSource: "meta", utmCampaign: "dec", utmContent: "reel-3" },
      signedUpAt: "2026-12-04T10:00:00Z",
      connectStartedAt: "2026-12-04T10:02:00Z",
      connectedAt: "2026-12-04T10:06:00Z",
      scanFinishedAt: "2026-12-04T10:10:00Z",
      missedCount: 0,
      setupPassed: false,
      setupDone: false,
      setupScreen: "connect",
      lastActivityAt: "2026-12-04T10:30:00Z",
      checkoutOpenedAt: "2026-12-04T10:30:00Z",
      checkoutExpiredAt: null,
      cardAddedAt: null,
      billingStatus: "incomplete",
      trialCanceledAt: null,
      firstChargeFailedAt: null,
      isInternal: false,
    });
  });

  it("a sign-up with no organization has no organization, business or tenant", () => {
    const rows = empty();
    rows.signups = [{ user_id: U, at: "2026-12-04T10:00:00Z" }];
    rows.steps = [{ user_id: U, step: "signup_done", at: "2026-12-04T10:00:00Z" }];
    const [f] = assembleOwnerFacts(rows);
    expect(f).toMatchObject({
      organizationId: null,
      tenantId: null,
      business: null,
      plan: null,
      billingStatus: null,
      source: null,
      connectStartedAt: null,
      scanFinishedAt: null,
      missedCount: null,
      setupDone: false,
      setupScreen: null,
      lastActivityAt: "2026-12-04T10:00:00Z",
      isInternal: false,
    });
  });

  it("counts missed messages only once the scan has finished", () => {
    const rows = owner();
    rows.missedCounts = [{ tenant_id: T, count: 2 }];
    expect(assembleOwnerFacts(rows)[0].missedCount).toBeNull();
    rows.catchUps = [
      { tenant_id: T, finished_at: null },
      { tenant_id: T, finished_at: "2026-12-04T10:40:00Z" },
      { tenant_id: T, finished_at: "2026-12-04T10:20:00Z" },
    ];
    const [f] = assembleOwnerFacts(rows);
    expect(f.missedCount).toBe(2);
    expect(f.scanFinishedAt).toBe("2026-12-04T10:20:00Z");
  });

  it("a finished scan that wasn't counted (outside the D3 window) has no missed count", () => {
    const rows = owner();
    rows.catchUps = [{ tenant_id: T, finished_at: "2026-12-04T10:20:00Z" }];
    expect(assembleOwnerFacts(rows)[0].missedCount).toBeNull();
  });

  it("marks internal owners: test business, staff, company email, ignored organization", () => {
    const isTest = owner();
    isTest.tenants = [tenant({ is_test: true })];
    expect(assembleOwnerFacts(isTest)[0].isInternal).toBe(true);

    const staff = owner();
    staff.staffUserIds = [U];
    expect(assembleOwnerFacts(staff)[0].isInternal).toBe(true);

    const company = owner();
    company.emails = new Map([[U, "Someone@ZenCompaniesInc.com"]]);
    expect(assembleOwnerFacts(company)[0].isInternal).toBe(true);

    for (const ignored of FUNNEL_IGNORED_ORG_IDS) {
      const rows = owner();
      rows.orgOwners = [
        { organization_id: ignored, user_id: U, created_at: "2026-12-04T10:00:00Z" },
      ];
      rows.tenants = [tenant({ organization_id: ignored })];
      expect(assembleOwnerFacts(rows)[0]).toMatchObject({
        organizationId: ignored,
        isInternal: true,
      });
    }

    const lookalike = owner();
    lookalike.emails = new Map([[U, "me@notzencompaniesinc.com"]]);
    expect(assembleOwnerFacts(lookalike)[0].isInternal).toBe(false);
  });

  it("the ignore list is the two organizations named in the plan", () => {
    expect([...FUNNEL_IGNORED_ORG_IDS].sort()).toEqual([
      "50a831c3-195f-4daf-80dd-c1fb4ff479f1",
      "e4d284e1-a45c-47d3-9526-0aa6d62f674f",
    ]);
  });

  it("an invalid UTM leaves the source null", () => {
    for (const utm of ["{not json", JSON.stringify({ utm_source: 7 }), 42, null]) {
      const rows = owner();
      rows.signedUpEvents = [{ user_id: U, details: { utm } }];
      expect(assembleOwnerFacts(rows)[0].source).toBeNull();
    }
    const missing = owner();
    missing.signedUpEvents = [{ user_id: U, details: {} }];
    expect(assembleOwnerFacts(missing)[0].source).toBeNull();
  });

  it("a UTM with only some fields fills the rest with null", () => {
    const rows = owner();
    rows.signedUpEvents = [{ user_id: U, details: { utm: JSON.stringify({ utm_source: "x" }) } }];
    expect(assembleOwnerFacts(rows)[0].source).toEqual({
      utmSource: "x",
      utmCampaign: null,
      utmContent: null,
    });
  });

  it("billing: card, trial canceled, checkout expired, first charge failed", () => {
    const rows = owner();
    rows.steps.push(
      { user_id: U, step: "card_added", at: "2026-12-04T11:00:00Z" },
      { user_id: U, step: "trial_canceled", at: "2026-12-04T12:00:00Z" },
    );
    rows.tenants.push(tenant({ id: "44444444-4444-4444-8444-444444444444", name: "Second" }));
    rows.audits = [
      {
        tenant_id: "44444444-4444-4444-8444-444444444444",
        actor: "system",
        action: "billing.checkout_expired",
        created_at: "2026-12-04T10:50:00Z",
      },
      {
        tenant_id: T,
        actor: "system",
        action: "billing.checkout_expired",
        created_at: "2026-12-04T10:45:00Z",
      },
    ];
    rows.bills = [
      {
        organization_id: ORG,
        plan: "team",
        status: "past_due",
        pay_link_invoice: "in_123",
        first_paid_at: null,
        updated_at: "2026-12-04T11:30:00Z",
      },
    ];
    const [f] = assembleOwnerFacts(rows);
    expect(f).toMatchObject({
      tenantId: T,
      cardAddedAt: "2026-12-04T11:00:00Z",
      trialCanceledAt: "2026-12-04T12:00:00Z",
      checkoutExpiredAt: "2026-12-04T10:50:00Z",
      billingStatus: "past_due",
      firstChargeFailedAt: "2026-12-04T11:30:00Z",
      // A system audit row isn't the owner's activity.
      lastActivityAt: "2026-12-04T12:00:00Z",
    });

    rows.bills[0].first_paid_at = "2026-12-04T11:10:00Z";
    expect(assembleOwnerFacts(rows)[0].firstChargeFailedAt).toBeNull();
  });

  it("last activity includes the owner's own audit rows", () => {
    const rows = owner();
    rows.audits = [
      { tenant_id: T, actor: U, action: "reply.approved", created_at: "2026-12-04T13:00:00Z" },
    ];
    expect(assembleOwnerFacts(rows)[0].lastActivityAt).toBe("2026-12-04T13:00:00Z");
  });

  it("setup is done only when finished (setup_done_at); passed is its own fact", () => {
    const done = owner();
    done.tenants = [
      tenant({ setup_passed_at: "2026-12-04T10:06:00Z", setup_done_at: "2026-12-04T10:15:00Z" }),
    ];
    expect(assembleOwnerFacts(done)[0]).toMatchObject({ setupPassed: true, setupDone: true });
    const passed = owner();
    passed.tenants = [tenant({ setup_passed_at: "2026-12-04T10:15:00Z" })];
    expect(assembleOwnerFacts(passed)[0]).toMatchObject({ setupPassed: true, setupDone: false });
  });

  it("D4 fires from rows: connected (setup passed), never finished setup, idle 60 min", () => {
    const rows = owner();
    rows.attempts = [
      {
        tenant_id: T,
        outcome: "connected",
        started_at: "2026-12-04T10:05:00Z",
        outcome_at: "2026-12-04T10:06:00Z",
      },
    ];
    // The first connect marks setup passed (accounts/events.ts); setup_finished never came.
    rows.tenants = [
      tenant({
        setup_screen: "voice",
        setup_passed_at: "2026-12-04T10:06:00Z",
        setup_done_at: null,
      }),
    ];
    rows.audits = [
      { tenant_id: T, actor: U, action: "setup_passed", created_at: "2026-12-04T10:06:00Z" },
    ];
    const facts = assembleOwnerFacts(rows);
    const started = new Date("2026-12-04T09:00:00Z");

    const at = (iso: string) =>
      detectDropOffs(facts, new Date(iso), started).map((d) => [d.kind, d.at]);
    expect(at("2026-12-04T11:05:00Z")).toEqual([]);
    expect(at("2026-12-04T11:06:00Z")).toEqual([["quit_setup", "2026-12-04T10:06:00Z"]]);

    // Finishing setup (setup_done_at) stops it.
    rows.tenants = [
      tenant({
        setup_screen: "voice",
        setup_passed_at: "2026-12-04T10:06:00Z",
        setup_done_at: "2026-12-04T10:20:00Z",
      }),
    ];
    expect(
      detectDropOffs(assembleOwnerFacts(rows), new Date("2026-12-04T12:00:00Z"), started),
    ).toEqual([]);
  });

  it("picks the organization's first live business, and the tenant's organization without a membership", () => {
    const rows = owner();
    rows.tenants = [
      tenant({
        id: "55555555-5555-4555-8555-555555555555",
        name: "Old",
        created_at: "2026-12-04T09:00:00Z",
        offboarded_at: "2026-12-04T09:30:00Z",
      }),
      tenant({
        id: "66666666-6666-4666-8666-666666666666",
        name: "Later",
        created_at: "2026-12-04T11:00:00Z",
      }),
      tenant(),
    ];
    expect(assembleOwnerFacts(rows)[0]).toMatchObject({ tenantId: T, business: "Harbour Bean" });

    const noOrgRow = owner();
    noOrgRow.orgOwners = [];
    expect(assembleOwnerFacts(noOrgRow)[0]).toMatchObject({ organizationId: ORG, tenantId: T });
  });

  it("an owner whose brands moved out of their older, now empty, personal organization", () => {
    // The tenant_members trigger makes a personal organization first; brands can then move to
    // another organization the owner owns, leaving the personal one empty.
    const PERSONAL = "77777777-7777-4777-8777-777777777777";
    const rows = owner();
    rows.orgOwners = [
      { organization_id: ORG, user_id: U, created_at: "2026-12-04T10:05:00Z" },
      { organization_id: PERSONAL, user_id: U, created_at: "2026-12-04T10:00:00Z" },
    ];
    rows.tenants = [tenant({ is_test: true })];
    expect(assembleOwnerFacts(rows)[0]).toMatchObject({
      organizationId: ORG,
      tenantId: T,
      business: "Harbour Bean",
      isInternal: true,
    });
  });

  it("one row per owner, newest sign-up first, using the earliest signup_done", () => {
    const V = "77777777-7777-4777-8777-777777777777";
    const rows = empty();
    rows.signups = [
      { user_id: U, at: "2026-12-04T10:05:00Z" },
      { user_id: V, at: "2026-12-04T11:00:00Z" },
      { user_id: U, at: "2026-12-04T10:00:00Z" },
    ];
    const out = assembleOwnerFacts(rows);
    expect(out.map((f) => [f.userId, f.signedUpAt])).toEqual([
      [V, "2026-12-04T11:00:00Z"],
      [U, "2026-12-04T10:00:00Z"],
    ]);
  });
});
