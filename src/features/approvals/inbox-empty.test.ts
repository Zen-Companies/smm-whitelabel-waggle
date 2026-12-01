import { describe, expect, it } from "vitest";
import { connectTarget, inboxEmptyState, type InboxEmptyFacts } from "./inbox-empty";

const base: InboxEmptyFacts = {
  accounts: 1,
  tab: "answered",
  searching: false,
  filterCount: 0,
  updatesView: false,
  by: "all",
  rows: 0,
  open: false,
};

describe("inboxEmptyState", () => {
  it("offers Connect on every tab when nothing is connected", () => {
    for (const tab of ["for_you", "answered", "ignored"] as const) {
      expect(inboxEmptyState({ ...base, accounts: 0, tab })).toBe("connect");
    }
    expect(inboxEmptyState({ ...base, accounts: 0, rows: 3, searching: true })).toBe("connect");
  });

  it("gives each empty tab its own bee", () => {
    expect(inboxEmptyState({ ...base, tab: "for_you" })).toBe("caught-up");
    expect(inboxEmptyState({ ...base, tab: "answered" })).toBe("no-replies");
    expect(inboxEmptyState({ ...base, tab: "ignored" })).toBe("nothing-hidden");
  });

  it("shows nothing when the list has rows", () => {
    for (const tab of ["for_you", "answered", "ignored"] as const) {
      expect(inboxEmptyState({ ...base, tab, rows: 2 })).toBeNull();
    }
  });

  it("keeps the search and filter empty states", () => {
    expect(inboxEmptyState({ ...base, searching: true })).toBeNull();
    expect(inboxEmptyState({ ...base, filterCount: 1 })).toBeNull();
    expect(inboxEmptyState({ ...base, tab: "for_you", filterCount: 2 })).toBeNull();
    expect(inboxEmptyState({ ...base, tab: "for_you", updatesView: true })).toBeNull();
    expect(inboxEmptyState({ ...base, by: "auto" })).toBeNull();
  });

  it("leaves an opened conversation in place on Answered and Hidden", () => {
    expect(inboxEmptyState({ ...base, open: true })).toBeNull();
    expect(inboxEmptyState({ ...base, tab: "ignored", open: true })).toBeNull();
  });
});

describe("connectTarget", () => {
  it("goes to setup's Connect step until setup is finished, then Settings → Accounts", () => {
    expect(connectTarget(false)).toBe("/connect");
    expect(connectTarget(true)).toBe("/settings/accounts");
  });
});
