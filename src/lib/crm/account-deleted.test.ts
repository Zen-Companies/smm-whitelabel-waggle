import { describe, expect, it } from "vitest";
import { accountDeletedKey, deletedOnDay } from "./account-deleted";

const now = new Date("2026-11-30T12:00:00Z");

describe("deletedOnDay", () => {
  it("the latest 3-month purge of the organization's businesses", () => {
    expect(deletedOnDay(["2027-02-28T09:00:00Z", "2027-01-15T09:00:00Z"], now)).toBe("2027-02-28");
  });

  it("today when nothing is kept", () => {
    expect(deletedOnDay([], now)).toBe("2026-11-30");
    expect(deletedOnDay([null, "not a date"], now)).toBe("2026-11-30");
  });
});

describe("accountDeletedKey", () => {
  it("once per login, once per organization per closing", () => {
    expect(accountDeletedKey("login_deleted", "o1", "2027-02-28")).toBe("account_deleted:login");
    expect(accountDeletedKey("organization_closed", "o1", "2027-02-28")).toBe(
      "account_deleted:org:o1:2027-02-28",
    );
    // The same closing seen from two places is one event; a later re-closing is new.
    expect(accountDeletedKey("business_offboarded", "o1", "2027-02-28")).toBe(
      accountDeletedKey("organization_closed", "o1", "2027-02-28"),
    );
    expect(accountDeletedKey("organization_closed", "o1", "2027-05-01")).not.toBe(
      accountDeletedKey("organization_closed", "o1", "2027-02-28"),
    );
  });
});
