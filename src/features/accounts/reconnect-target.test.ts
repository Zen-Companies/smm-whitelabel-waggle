import { describe, expect, it } from "vitest";
import { reconnectTarget } from "./reconnect-target";

describe("reconnectTarget", () => {
  it("uses Zernio's sign-in for OAuth platforms and X", () => {
    for (const p of ["instagram", "facebook", "tiktok", "whatsapp", "youtube", "twitter"]) {
      expect(reconnectTarget(p)).toEqual({ kind: "signin" });
    }
  });

  it("opens the setup card for Bluesky, Telegram and LINE", () => {
    for (const p of ["bluesky", "telegram", "line"]) {
      expect(reconnectTarget(p)).toEqual({ kind: "setup", href: `/settings/accounts?setup=${p}#setup` });
    }
  });

  it("has nothing for a platform without sign-in or a setup card (Discord) or an unknown id", () => {
    expect(reconnectTarget("discord")).toEqual({ kind: "none" });
    expect(reconnectTarget("nope")).toEqual({ kind: "none" });
  });
});
