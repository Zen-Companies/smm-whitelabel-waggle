import { describe, expect, it } from "vitest";
import { BOTTOM_TABS, isActive, NAV_ITEMS, shellTabs, tabLabel } from "./nav-items";

const tab = (label: string) => NAV_ITEMS.find((i) => i.label === label)!;

describe("nav items", () => {
  it("the menu uses the redesign's names, Today first", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Today",
      "Inbox",
      "Contacts",
      "Posts",
      "Teach Waggle",
      "Insights",
    ]);
    expect(isActive(tab("Contacts"), "/contacts/leads")).toBe(true);
    expect(BOTTOM_TABS.map((i) => i.label)).toEqual([
      "Today",
      "Inbox",
      "Contacts",
      "Teach",
      "More",
    ]);
  });

  it("Teach Waggle is active on Business info and the Lab", () => {
    const teach = tab("Teach Waggle");
    expect(isActive(teach, "/teach")).toBe(true);
    expect(isActive(teach, "/teach/business-info")).toBe(true);
    expect(isActive(teach, "/teach/lab")).toBe(true);
    expect(isActive(teach, "/contacts/leads")).toBe(false);
    expect(isActive(tab("Insights"), "/insights/work")).toBe(true);
  });

  it("More covers Posts, Insights and Settings on the phone", () => {
    const more = BOTTOM_TABS.find((i) => i.label === "More")!;
    for (const p of ["/more", "/posts", "/insights/posts", "/settings/team"])
      expect(isActive(more, p)).toBe(true);
    expect(isActive(more, "/inbox")).toBe(false);
  });

  it("a longer path isn't mistaken for a tab", () => {
    expect(isActive(tab("Inbox"), "/inboxes")).toBe(false);
    expect(isActive(tab("Inbox"), "/inbox/123")).toBe(true);
    expect(isActive(tab("Today"), "/inbox")).toBe(false);
  });

  it("Walter's tabs: eight on a computer, five on a phone without Automations and Settings", () => {
    expect(shellTabs("desktop").map((i) => [i.label, i.href])).toEqual([
      ["Today", "/today"],
      ["Inbox", "/inbox"],
      ["Contacts", "/contacts"],
      ["Posts", "/posts"],
      ["Automations", "/automations"],
      ["Insights", "/insights"],
      ["Teach Waggle", "/teach"],
      ["Settings", "/settings"],
    ]);
    expect(shellTabs("phone").map((i) => i.label)).toEqual([
      "Today",
      "Inbox",
      "Posts",
      "Insights",
      "Teach Waggle",
    ]);
    expect(shellTabs("phone")).toHaveLength(5);
    const insights = shellTabs("phone")[3];
    expect(isActive(insights, "/insights/posts")).toBe(true);
    expect(isActive(shellTabs("desktop")[7], "/settings/account")).toBe(true);
  });

  it("Contacts is a tab again on a computer (11 Dec), under the avatar on a phone", () => {
    const contacts = shellTabs("desktop").find((i) => i.href === "/contacts")!;
    expect(isActive(contacts, "/contacts/leads")).toBe(true);
    expect(shellTabs("phone").some((i) => i.href === "/contacts")).toBe(false);
  });

  it("Automations is its own tab (11 Dec), not part of Teach Waggle", () => {
    const automations = shellTabs("desktop")[4];
    expect(isActive(automations, "/automations")).toBe(true);
    expect(isActive(automations, "/automations/new")).toBe(true);
    const teach = shellTabs("desktop").find((i) => i.href === "/teach")!;
    expect(isActive(teach, "/automations")).toBe(false);
  });

  it("HIG part 2 (8 Dec): the tab is Insights; the phone's bar says Teach, the sidebar Teach Waggle", () => {
    expect(shellTabs("desktop").map((i) => tabLabel(i, "desktop"))).toEqual([
      "Today",
      "Inbox",
      "Contacts",
      "Posts",
      "Automations",
      "Insights",
      "Teach Waggle",
      "Settings",
    ]);
    expect(shellTabs("phone").map((i) => tabLabel(i, "phone"))).toEqual([
      "Today",
      "Inbox",
      "Posts",
      "Insights",
      "Teach",
    ]);
    expect(shellTabs("desktop").some((i) => i.label === "Results")).toBe(false);
  });
});
