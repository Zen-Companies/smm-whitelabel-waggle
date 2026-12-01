import { describe, expect, it } from "vitest";
import {
  approvalCardLine,
  approveTiming,
  canChangeHeld,
  isHeld,
  nameList,
  needsApproval,
  nextStatus,
  personName,
  postTitle,
  sentForApprovalLine,
} from "./approval";

describe("who needs an OK (Posts Round 5, part 2)", () => {
  it("is the Editor role only: Owners and Admins post directly", () => {
    expect(needsApproval("member")).toBe(true);
    expect(needsApproval("owner")).toBe(false);
    expect(needsApproval("admin")).toBe(false);
  });

  it("isn't a viewer (they can't post at all) or nobody", () => {
    expect(needsApproval("viewer")).toBe(false);
    expect(needsApproval(null)).toBe(false);
  });
});

describe("status steps", () => {
  it("saves a new post or a draft as a draft, nothing else", () => {
    expect(nextStatus(null, "save_draft")).toBe("draft");
    expect(nextStatus("draft", "save_draft")).toBe("draft");
    expect(nextStatus("waiting_approval", "save_draft")).toBeNull();
    expect(nextStatus("scheduled", "save_draft")).toBeNull();
  });

  it("sends a new post, a draft or a sent-back post for approval", () => {
    expect(nextStatus(null, "submit")).toBe("waiting_approval");
    expect(nextStatus("draft", "submit")).toBe("waiting_approval");
    expect(nextStatus("sent_back", "submit")).toBe("waiting_approval");
    expect(nextStatus("waiting_approval", "submit")).toBe("waiting_approval");
    expect(nextStatus("scheduled", "submit")).toBeNull();
  });

  it("approves or sends back only a waiting post; approving hands it to publishing", () => {
    expect(nextStatus("waiting_approval", "approve")).toBe("queued");
    expect(nextStatus("waiting_approval", "send_back")).toBe("sent_back");
    for (const s of ["draft", "sent_back", "scheduled", "published", null]) {
      expect(nextStatus(s, "approve")).toBeNull();
      expect(nextStatus(s, "send_back")).toBeNull();
    }
  });

  it("deletes only a post Waggle kept to itself", () => {
    for (const s of ["draft", "waiting_approval", "sent_back"]) {
      expect(nextStatus(s, "delete")).toBe("deleted");
    }
    for (const s of ["queued", "scheduled", "published", "failed", null]) {
      expect(nextStatus(s, "delete")).toBeNull();
    }
  });

  it("knows the held statuses", () => {
    expect(isHeld("draft")).toBe(true);
    expect(isHeld("waiting_approval")).toBe(true);
    expect(isHeld("sent_back")).toBe(true);
    expect(isHeld("queued")).toBe(false);
  });
});

describe("who can change a draft or a held post", () => {
  const post = { created_by: "jonah", submitted_by: "jonah" };
  it("is its author, and Owners and Admins", () => {
    expect(canChangeHeld({ role: "member", userId: "jonah" }, post)).toBe(true);
    expect(canChangeHeld({ role: "owner", userId: "maya" }, post)).toBe(true);
    expect(canChangeHeld({ role: "admin", userId: "sam" }, post)).toBe(true);
  });

  it("isn't another Editor or a viewer", () => {
    expect(canChangeHeld({ role: "member", userId: "lee" }, post)).toBe(false);
    expect(canChangeHeld({ role: "viewer", userId: "jonah" }, post)).toBe(false);
  });
});

describe("when an approved post goes out", () => {
  const now = new Date("2026-12-04T08:00:00Z");
  it("keeps a picked time that is still ahead", () => {
    expect(
      approveTiming({ scheduled_for: "2026-12-04T09:00:00Z", queued: false, repeats: false }, now),
    ).toEqual({ kind: "at", at: new Date("2026-12-04T09:00:00Z") });
  });

  it("asks Post now or pick a new time once the time has passed, never posts on its own", () => {
    expect(
      approveTiming({ scheduled_for: "2026-12-04T07:00:00Z", queued: false, repeats: false }, now),
    ).toEqual({ kind: "passed", canPostNow: true });
    // Under 5 minutes away counts as passed (a schedule needs 5 minutes).
    expect(
      approveTiming({ scheduled_for: "2026-12-04T08:03:00Z", queued: false, repeats: false }, now),
    ).toEqual({ kind: "passed", canPostNow: true });
  });

  it("offers only a new time to a repeating post whose time passed", () => {
    expect(
      approveTiming({ scheduled_for: "2026-12-04T07:00:00Z", queued: false, repeats: true }, now),
    ).toEqual({ kind: "passed", canPostNow: false });
  });

  it("posts now when the Editor asked for now, and queues a queued post", () => {
    expect(approveTiming({ scheduled_for: null, queued: false, repeats: false }, now)).toEqual({
      kind: "now",
    });
    expect(approveTiming({ scheduled_for: null, queued: true, repeats: false }, now)).toEqual({
      kind: "queue",
    });
  });
});

describe("words", () => {
  it("tells the Editor who gets it and when it goes out", () => {
    expect(sentForApprovalLine(["Maya"], "at")).toBe(
      "Sent for approval. Maya gets it on Today and by email. It goes out at the time you picked once approved.",
    );
    expect(sentForApprovalLine(["Maya", "Sam"], "now")).toBe(
      "Sent for approval. Maya and Sam get it on Today and by email. It goes out as soon as it's approved.",
    );
    expect(sentForApprovalLine([], "queue")).toMatch(
      /^Sent for approval\. An Owner or Admin gets it/,
    );
  });

  it("writes the Owner's card line", () => {
    expect(
      approvalCardLine({
        author: "Jonah",
        content: "New winter menu is here\nCome try it",
        when: "Fri 9:00 AM",
        platforms: ["Instagram", "Facebook", "Instagram"],
      }),
    ).toBe('Jonah wants to post "New winter menu is here" · Fri 9:00 AM · Instagram, Facebook');
  });

  it("names people and posts plainly", () => {
    expect(nameList(["Maya", "Sam", "Lee"])).toBe("Maya, Sam and Lee");
    expect(personName("Maya Cruz", "m@x.com")).toBe("Maya");
    expect(personName(null, "jonah@x.com")).toBe("jonah");
    expect(postTitle("")).toBe("a photo post");
    expect(postTitle("x".repeat(80), 20)).toHaveLength(20);
  });
});
