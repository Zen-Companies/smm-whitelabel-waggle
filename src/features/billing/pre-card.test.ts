import { describe, expect, it } from "vitest";
import { OFFER_PATH, preCardRoute, seesPreCard } from "./pre-card";

describe("who is sent to /plan before the card (1 Dec)", () => {
  const start = { open: false as const, reason: "start" };
  it("the Owner of a card-first organization without a free month", () => {
    expect(seesPreCard({ access: start, isOwner: true })).toBe(true);
  });
  it("not invited teammates (they keep the owner-only card)", () => {
    expect(seesPreCard({ access: start, isOwner: false })).toBe(false);
  });
  it("not Free mode, a free month or a plan (access open)", () => {
    expect(seesPreCard({ access: { open: true }, isOwner: true })).toBe(false);
  });
  it("not after a free month or plan ended (they keep the restart screen)", () => {
    expect(seesPreCard({ access: { open: false, reason: "trial_ended" }, isOwner: true })).toBe(
      false,
    );
    expect(seesPreCard({ access: { open: false, reason: "plan_ended" }, isOwner: true })).toBe(
      false,
    );
  });
});

describe("where each page goes before the card: /plan only", () => {
  it("/plan is the offer", () => {
    expect(OFFER_PATH).toBe("/plan");
    expect(preCardRoute("/plan")).toEqual({ kind: "offer" });
    expect(preCardRoute("/plan?start=team")).toEqual({ kind: "offer" });
    expect(preCardRoute("/plan?checkout=cancelled")).toEqual({ kind: "offer" });
  });
  it("right after sign-up (/welcome) goes straight to /plan", () => {
    expect(preCardRoute("/connect")).toEqual({ kind: "redirect", to: "/plan" });
  });
  it("every dashboard and setup page goes to /plan (no tour, no example Inbox)", () => {
    for (const p of [
      "/",
      "/today",
      "/inbox",
      "/inbox?tour=1",
      "/inbox/answered",
      "/posts",
      "/teach",
      "/settings/accounts",
      "/setup?step=2",
      "/connect?later=1",
    ]) {
      expect(preCardRoute(p)).toEqual({ kind: "redirect", to: "/plan" });
    }
  });
  it("a Team pick at sign-up rides along", () => {
    expect(preCardRoute("/connect?start=team")).toEqual({
      kind: "redirect",
      to: "/plan?pick=team",
    });
    expect(preCardRoute("/today?pick=team")).toEqual({ kind: "redirect", to: "/plan?pick=team" });
    expect(preCardRoute("/connect?start=solo")).toEqual({ kind: "redirect", to: "/plan" });
  });
  it("an empty path is the home page", () => {
    expect(preCardRoute("")).toEqual({ kind: "redirect", to: "/plan" });
  });
});
