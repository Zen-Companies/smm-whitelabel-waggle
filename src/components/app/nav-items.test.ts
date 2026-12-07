import { describe, expect, it } from "vitest";
import { BOTTOM_TABS, isActive, NAV_ITEMS, shellTabs } from "./nav-items";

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
    expect(isActive(teach, "/teach/automations/comments")).toBe(true);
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

  it("Walter's tabs (combined part 4): six on a computer, five on a phone without Settings", () => {
    expect(shellTabs("desktop").map((i) => [i.label, i.href])).toEqual([
      ["Today", "/today"],
      ["Inbox", "/inbox"],
      ["Posts", "/posts"],
      ["Results", "/insights"],
      ["Teach Waggle", "/teach"],
      ["Settings", "/settings"],
    ]);
    expect(shellTabs("phone").map((i) => i.label)).toEqual([
      "Today",
      "Inbox",
      "Posts",
      "Results",
      "Teach Waggle",
    ]);
    const results = shellTabs("phone")[3];
    expect(isActive(results, "/insights/posts")).toBe(true);
    expect(isActive(shellTabs("desktop")[5], "/settings/account")).toBe(true);
  });
});
