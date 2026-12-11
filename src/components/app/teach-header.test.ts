import { describe, expect, it } from "vitest";
import { TEACH_TABS, teachTab } from "./teach-header";

describe("teachTab", () => {
  it("lights the part you're on, Overview only on /teach", () => {
    expect(teachTab("/teach")).toBe("/teach");
    expect(teachTab("/teach/business-info")).toBe("/teach/business-info");
    expect(teachTab("/teach/lab")).toBe("/teach/lab");
  });

  it("Automations has its own page (11 Dec): Teach keeps 3 tabs", () => {
    expect(TEACH_TABS.map((t) => t.label)).toEqual(["Overview", "Business info", "Testing"]);
    expect(TEACH_TABS.some((t) => t.href.includes("automations"))).toBe(false);
    expect(teachTab("/teach/lab")).toBe("/teach/lab");
  });
});
