import { describe, expect, it } from "vitest";
import { inboxHeadline } from "./inbox-data";
import { connectTarget, emptyListLine, inboxEmptyState, type InboxEmptyFacts } from "./inbox-empty";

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

describe("the words where rows would be", () => {
  it("an empty list's line, without its bee", () => {
    const line = (tab: "for_you" | "answered" | "ignored", by = "all", updatesView = false) =>
      emptyListLine({ tab, by, updatesView });
    expect(line("for_you", "all", true)).toBe("No automated senders yet.");
    expect(line("ignored")).toBe(
      "Spam Waggle hid and messages that needed no reply show up here. Anything here can go back to For you.",
    );
    expect(line("answered", "auto")).toBe("Nothing has gone out on its own yet.");
    expect(line("answered", "wrote")).toBe("Nothing here yet.");
    expect(line("answered")).toBe("Replies that went out show up here.");
  });

  it("the headline", () => {
    expect([0, 1, 4].map(inboxHeadline)).toEqual([
      "Nothing needs you",
      "1 thing needs you",
      "4 things need you",
    ]);
  });
});
