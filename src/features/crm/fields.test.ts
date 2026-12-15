import { describe, expect, it } from "vitest";
import { CRM_ACCOUNT_FIELDS, CRM_CONNECT_FIELDS, CRM_FIELDS } from "@/lib/crm";
import { crmFields, crmPlan, type CrmSnapshot } from "./fields";

const base: CrmSnapshot = {
  event: "trial_started",
  eventAt: new Date("2026-11-18T10:00:00Z"),
  details: {},
  business: "Harbour Bean Café",
  planId: "business",
  status: "trialing",
  trialEndsAt: "2026-11-25T10:00:00Z",
  periodEnd: "2026-11-25T10:00:00Z",
  cancelAtPeriodEnd: false,
  accountsConnected: 2,
  repliesUsed: 12,
  replyLimit: 750,
  resetsOn: new Date("2026-12-01T00:00:00Z"),
  daysInactive: 0,
};

describe("crmPlan", () => {
  it("sends the plan's name, not Waggle's swapped id", () => {
    expect(crmPlan("solo")).toBe("solo");
    expect(crmPlan("business")).toBe("team"); // $99
    expect(crmPlan("team")).toBe("business"); // $199
    expect(crmPlan(null)).toBe("");
  });
});

describe("crmFields", () => {
  it("sends every field, every time, founding always false (retired 24 Nov)", () => {
    const f = crmFields(base);
    expect(Object.keys(f).sort()).toEqual([...CRM_FIELDS].sort());
    expect(f).toMatchObject({
      waggle_event: "trial_started",
      waggle_plan: "team",
      waggle_founding: "false",
      waggle_trial_ends: "November 25",
      waggle_trial_ends_at: "2026-11-25T10:00:00.000Z",
      waggle_ends_on: "",
      waggle_accounts_connected: "2",
      waggle_replies_used: "12",
      waggle_reply_limit: "750",
      waggle_resets_on: "2026-12-01",
      waggle_business: "Harbour Bean Café",
    });
  });

  it("event details: the plan before, the platform, days inactive", () => {
    const f = crmFields({
      ...base,
      event: "plan_changed",
      planId: "team",
      details: { from_plan: "solo", platform: "instagram", days_inactive: 3 },
    });
    expect(f).toMatchObject({
      waggle_plan: "business",
      waggle_from_plan: "solo",
      waggle_platform: "instagram",
      waggle_days_inactive: "3",
    });
  });

  it("referral_rewarded: role, the other business, a readable end and the plan", () => {
    const f = crmFields({
      ...base,
      event: "referral_rewarded",
      planId: "free",
      details: {
        referral_id: "r1",
        role: "referrer",
        with: "Harbour Bean Café",
        ends: "2026-12-30T15:00:00Z",
        plan: "solo",
      },
    });
    expect(f).toMatchObject({
      waggle_event: "referral_rewarded",
      waggle_plan: "solo",
      waggle_referral_role: "referrer",
      waggle_referral_with: "Harbour Bean Café",
      waggle_referral_ends: "December 30",
    });
    // Other events send the referral fields blank (HighLevel doesn't store blanks).
    expect(crmFields(base).waggle_referral_role).toBe("");
    expect(crmFields({ ...base, details: { plan: "team" } }).waggle_plan).toBe("team");
  });

  it("access ends at the trial's end when a trial is canceled", () => {
    expect(crmFields({ ...base, event: "canceled", cancelAtPeriodEnd: true }).waggle_ends_on).toBe(
      "2026-11-25",
    );
  });

  it("connect_failed adds the waggle_connect_* fields; other events don't", () => {
    const f = crmFields({
      ...base,
      event: "connect_failed",
      details: {
        platform: "facebook",
        connect_platform: "facebook",
        connect_error: "no_facebook_pages",
        connect_fixable: "yes",
        connect_in_app: "yes",
      },
    });
    expect(f).toMatchObject({
      waggle_event: "connect_failed",
      waggle_platform: "facebook",
      waggle_connect_platform: "facebook",
      waggle_connect_error: "no_facebook_pages",
      waggle_connect_fixable: "yes",
      waggle_connect_in_app: "yes",
    });
    for (const k of CRM_CONNECT_FIELDS) expect(crmFields(base)).not.toHaveProperty(k);
  });
});

describe('connect_nudge (board "Connect friction", approved 15 Dec)', () => {
  it("sends why they didn't connect and the platform; nothing else connect-related", () => {
    const f = crmFields({
      ...base,
      event: "connect_nudge",
      details: { nudge_reason: "abandoned", connect_platform: "instagram" },
    });
    expect(f).toMatchObject({
      waggle_event: "connect_nudge",
      waggle_connect_nudge: "abandoned",
      waggle_connect_platform: "instagram",
    });
    expect(f).not.toHaveProperty("waggle_connect_error");
  });

  it("never tried: the platform is blank", () => {
    const f = crmFields({
      ...base,
      event: "connect_nudge",
      details: { nudge_reason: "never_tried", connect_platform: "" },
    });
    expect(f).toMatchObject({ waggle_connect_nudge: "never_tried", waggle_connect_platform: "" });
  });
});

describe("trial end (Walter's own reminder, 25 Nov)", () => {
  it("a readable day in US Eastern and the exact ISO time", () => {
    const f = crmFields({ ...base, trialEndsAt: "2026-12-25T03:00:00Z" });
    expect(f.waggle_trial_ends).toBe("December 24");
    expect(f.waggle_trial_ends_at).toBe("2026-12-25T03:00:00.000Z");
  });

  it("blank without a trial", () => {
    const f = crmFields({ ...base, trialEndsAt: null, status: "active" });
    expect(f.waggle_trial_ends).toBe("");
    expect(f.waggle_trial_ends_at).toBe("");
  });
});

describe("trial end in the Owner's time zone (QA, 25 Nov)", () => {
  it("uses the zone stored at checkout, US Eastern when unknown", () => {
    const end = "2026-12-24T18:35:00Z";
    expect(
      crmFields({ ...base, trialEndsAt: end, timeZone: "Asia/Manila" }).waggle_trial_ends,
    ).toBe("December 25");
    expect(crmFields({ ...base, trialEndsAt: end, timeZone: null }).waggle_trial_ends).toBe(
      "December 24",
    );
  });
});

describe("email_changed, cancel_undone, account_deleted (Walter, 30 Nov)", () => {
  it("email_changed sends every field plus the old address", () => {
    const f = crmFields({ ...base, event: "email_changed", details: { old_email: "ana@old.com" } });
    expect(Object.keys(f).sort()).toEqual([...CRM_FIELDS, "waggle_old_email"].sort());
    expect(f).toMatchObject({ waggle_event: "email_changed", waggle_old_email: "ana@old.com" });
  });

  it("cancel_undone: nothing ends, even with a cancel still stored", () => {
    const f = crmFields({ ...base, event: "cancel_undone", cancelAtPeriodEnd: true });
    expect(f.waggle_event).toBe("cancel_undone");
    expect(f.waggle_ends_on).toBe("");
    expect(Object.keys(f).sort()).toEqual([...CRM_FIELDS].sort());
  });

  it("account_deleted sends every field plus the day the data is removed", () => {
    const f = crmFields({
      ...base,
      event: "account_deleted",
      details: { deleted_on: "2027-02-28T10:00:00Z", via: "organization_closed" },
    });
    expect(Object.keys(f).sort()).toEqual([...CRM_FIELDS, "waggle_deleted_on"].sort());
    expect(f.waggle_deleted_on).toBe("2027-02-28");
  });

  it("other events never send the new fields", () => {
    for (const k of CRM_ACCOUNT_FIELDS) {
      expect(crmFields(base)).not.toHaveProperty(k);
      expect(crmFields({ ...base, event: "canceled" })).not.toHaveProperty(k);
    }
  });
});

describe("waggle_pay_link (30 Nov)", () => {
  it("payment_failed sends the unpaid invoice's pay page; every other event sends it blank", () => {
    const link = "https://invoice.stripe.com/i/acct_1/test_abc";
    expect(crmFields({ ...base, event: "payment_failed", payLink: link }).waggle_pay_link).toBe(
      link,
    );
    expect(crmFields({ ...base, payLink: link }).waggle_pay_link).toBe("");
    expect(crmFields({ ...base, event: "canceled" }).waggle_pay_link).toBe("");
  });
});

describe("read_answers fields (quiet accounts, 4 Dec)", () => {
  it("sends each answer and the path under plain keys, blank when missing", () => {
    const f = crmFields({
      ...base,
      event: "read_answers",
      details: { want: "brand", want_state: "answered", often: "", reach: "nearby", path: "quiet" },
    });
    expect(f).toMatchObject({
      waggle_event: "read_answers",
      waggle_read_want: "brand",
      waggle_read_want_state: "answered",
      waggle_read_often: "",
      waggle_read_reach: "nearby",
      waggle_read_path: "quiet",
    });
  });
  it("other events carry none of them", () => {
    expect(Object.keys(crmFields(base)).some((k) => k.startsWith("waggle_read_"))).toBe(false);
  });
});

describe("read_answers is sent as fields only (4 Dec)", () => {
  it("reads the answers from the event's details", async () => {
    const { crmReadFields } = await import("./fields");
    expect(crmReadFields({ want: "brand", want_state: "guessed", path: "quiet" })).toEqual({
      waggle_read_want: "brand",
      waggle_read_want_state: "guessed",
      waggle_read_often: "",
      waggle_read_reach: "",
      waggle_read_path: "quiet",
    });
  });
});
