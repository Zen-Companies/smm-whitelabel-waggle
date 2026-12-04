import { describe, expect, it } from "vitest";
import { safeConfirmNext } from "@/lib/email/confirm-next";
import { firstAlertPage, unconfirmedAlertAction } from "./unconfirmed";

describe("unconfirmedAlertAction (fix 1: the first alert reaches an unconfirmed Owner)", () => {
  it("the first message alert goes to an Owner who hasn't confirmed", () => {
    for (const kind of ["escalation", "lead", "draft_waiting", "ad_lead"]) {
      expect(unconfirmedAlertAction({ kind, role: "owner", hadFirstAlert: false })).toBe(
        "first_alert",
      );
    }
  });
  it("later alerts wait for the confirm (no second email)", () => {
    expect(unconfirmedAlertAction({ kind: "escalation", role: "owner", hadFirstAlert: true })).toBe(
      "wait",
    );
  });
  it("not for a lost connection or RCS news, and not for admins or members", () => {
    expect(
      unconfirmedAlertAction({ kind: "disconnect", role: "owner", hadFirstAlert: false }),
    ).toBe("wait");
    expect(
      unconfirmedAlertAction({ kind: "rcs_status", role: "owner", hadFirstAlert: false }),
    ).toBe("wait");
    expect(unconfirmedAlertAction({ kind: "lead", role: "admin", hadFirstAlert: false })).toBe(
      "wait",
    );
    expect(unconfirmedAlertAction({ kind: "lead", role: "member", hadFirstAlert: false })).toBe(
      "wait",
    );
  });
});

describe("firstAlertPage", () => {
  const id = "0d6f2c1a-3b4e-4f5a-9b8c-7d6e5f4a3b2c";
  it("opens the message, the leads or the inbox, always an allowed page", () => {
    const pages = [
      firstAlertPage({ kind: "escalation", itemId: id }),
      firstAlertPage({ kind: "lead", itemId: id }),
      firstAlertPage({ kind: "ad_lead", itemId: null }),
      firstAlertPage({ kind: "draft_waiting", itemId: null }),
    ];
    expect(pages).toEqual([
      `/inbox/items/${id}`,
      `/inbox/items/${id}`,
      "/contacts/ad-leads",
      "/inbox",
    ]);
    for (const p of pages) expect(safeConfirmNext(p)).toBe(p);
  });
});
