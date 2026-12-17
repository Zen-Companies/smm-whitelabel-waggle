import { describe, expect, it } from "vitest";
import {
  brandInitials,
  brandTint,
  pickBrand,
  pickNamedBrand,
  pickOpenBrand,
  sectionPath,
} from "./brand-pick";

describe("pickBrand", () => {
  const brands = [{ id: "a" }, { id: "b" }];
  it("opens the brand in the cookie", () => {
    expect(pickBrand(brands, "b")).toEqual({ id: "b" });
  });
  it("falls back to the first brand for a missing, stale or foreign cookie", () => {
    expect(pickBrand(brands, undefined)).toEqual({ id: "a" });
    expect(pickBrand(brands, "someone-elses-tenant")).toEqual({ id: "a" });
  });
  it("is null with no brands", () => {
    expect(pickBrand([], "a")).toBeNull();
  });
});

describe("pickOpenBrand", () => {
  const brands = [
    { id: "a", organization_id: "o1" },
    { id: "b", organization_id: "o1" },
    { id: "c", organization_id: "o2" },
  ];
  const orgs = ["o1", "o2", "o3"];
  it("keeps the brand cookie without an organization cookie", () => {
    expect(pickOpenBrand(brands, orgs, "c", undefined)).toEqual({ brand: brands[2] });
  });
  it("narrows to the open organization", () => {
    expect(pickOpenBrand(brands, orgs, "a", "o2")).toEqual({ brand: brands[2] });
    expect(pickOpenBrand(brands, orgs, "b", "o1")).toEqual({ brand: brands[1] });
  });
  it("opens an organization with no brands empty", () => {
    expect(pickOpenBrand(brands, orgs, "a", "o3")).toEqual({ brand: null, emptyOrgId: "o3" });
  });
  it("ignores an organization the user isn't in", () => {
    expect(pickOpenBrand(brands, orgs, "b", "someone-elses")).toEqual({ brand: brands[1] });
  });
  it("is empty with no brands at all", () => {
    expect(pickOpenBrand([], orgs, undefined, undefined)).toEqual({
      brand: null,
      emptyOrgId: null,
    });
  });
});

describe("pickNamedBrand", () => {
  const brands = [
    { id: "a", organization_id: "o1" },
    { id: "b", organization_id: "o1" },
    { id: "c", organization_id: "o2" },
  ];
  const orgs = ["o1", "o2", "o3"];
  it("opens the one named, or the first where none is named", () => {
    expect(pickNamedBrand(brands, orgs, "c", undefined)).toEqual({ brand: brands[2] });
    expect(pickNamedBrand(brands, orgs, "b", "o1")).toEqual({ brand: brands[1] });
    expect(pickNamedBrand(brands, orgs, undefined, "o2")).toEqual({ brand: brands[2] });
    expect(pickNamedBrand(brands, orgs, undefined, undefined)).toEqual({ brand: brands[0] });
  });
  it("opens an organization with no brands empty", () => {
    expect(pickNamedBrand(brands, orgs, undefined, "o3")).toEqual({
      brand: null,
      emptyOrgId: "o3",
    });
  });
  it.each([
    ["gone", undefined],
    ["gone", "o1"],
    ["a", "o2"],
    ["a", "o3"],
    ["a", "someone-elses"],
    [undefined, "someone-elses"],
  ])("never another one: brand %s, organization %s", (brand, org) => {
    expect(pickNamedBrand(brands, orgs, brand, org)).toBeNull();
  });
});

describe("sectionPath", () => {
  it.each([
    ["/inbox", "/inbox"],
    ["/posts/123?x=1", "/posts"],
    ["/inbox/items/abc", "/inbox"],
    ["/teach/business-info#faq", "/teach/business-info"],
    ["/settings", "/settings"],
    ["/settings/team?x=1", "/settings/team"],
    ["/posts/3f2a9c1e-0b7d-4e8a-9a1f-2c3d4e5f6a7b", "/posts"],
    ["/contacts/leads", "/contacts/leads"],
  ])("%s → %s", (from, to) => {
    expect(sectionPath(from)).toBe(to);
  });
  it.each([null, undefined, "", "https://evil.test", "//evil.test", "/\\evil", "/", "/brands/new"])(
    "%s → the inbox",
    (from) => {
      expect(sectionPath(from)).toBe("/inbox");
    },
  );
});

describe("brandInitials", () => {
  it.each([
    ["Bloom & Stem Florist", "BS"],
    ["Harbour Bean Café", "HB"],
    ["Kusina", "KU"],
    ["  ", "?"],
  ])("%s → %s", (name, initials) => {
    expect(brandInitials(name)).toBe(initials);
  });
});

it("brandTint is stable per id", () => {
  expect(brandTint("abc")).toBe(brandTint("abc"));
});
