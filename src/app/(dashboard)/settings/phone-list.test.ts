import { describe, expect, it } from "vitest";
import { phoneShowsList } from "./phone-list";

describe("Settings on a phone (8 Dec)", () => {
  it("shows the grouped list on /settings", () => {
    expect(phoneShowsList(undefined, {})).toBe(true);
    expect(phoneShowsList(undefined, { q: undefined })).toBe(true);
  });

  it("opens the section on /settings/<section>", () => {
    expect(phoneShowsList("team", {})).toBe(false);
    expect(phoneShowsList("accounts", { connected: "instagram" })).toBe(false);
  });

  it("keeps a connect's return on Connected accounts", () => {
    expect(phoneShowsList(undefined, { connected: "instagram" })).toBe(false);
    expect(phoneShowsList(undefined, { connect_error: "denied" })).toBe(false);
  });
});
