import { describe, expect, it } from "vitest";
import type { CommentAutomation } from "@/lib/social/types";
import { factChanges, inputOf, rewritten, usesFact, type FactSnapshot } from "./fact-sync";

const auto = (over: Partial<CommentAutomation> = {}): CommentAutomation => ({
  id: "a1",
  name: "Booking link on BOOK",
  platform: "instagram",
  trigger: "comment",
  platformPostId: null,
  accountId: "acc_ig",
  keywords: ["BOOK"],
  matchMode: "word",
  dmMessage: "Here's where to book, {{first_name}}: samsstudio.com/book",
  button: { title: "Book a visit", url: "https://samsstudio.com/book" },
  commentReply: "Sent you a DM!",
  dmMedia: null,
  once: true,
  postTitle: null,
  isActive: true,
  stats: { triggered: 0, dmsSent: 0, dmsFailed: 0, linkClicks: 0 },
  ...over,
});

const snap = (over: Partial<FactSnapshot> = {}): FactSnapshot => ({
  links: { booking: "samsstudio.com/book", website: "samsstudio.com" },
  menuPhoto: null,
  ...over,
});

describe("decision 13: which facts changed", () => {
  it("a changed link and a removed one; the same link written another way isn't a change", () => {
    const after = snap({ links: { booking: "https://www.samsstudio.com/book/" } });
    expect(factChanges(snap(), after)).toEqual([
      { fact: "website", from: "samsstudio.com", to: null },
    ]);
    expect(
      factChanges(snap(), snap({ links: { booking: "cal.com/sam", website: "samsstudio.com" } })),
    ).toEqual([{ fact: "booking", from: "samsstudio.com/book", to: "cal.com/sam" }]);
  });
  it("a new fact changes nothing; the menu photo is a fact too", () => {
    expect(factChanges(snap(), snap({ links: { ...snap().links, menu: "x.com/menu" } }))).toEqual(
      [],
    );
    expect(
      factChanges(snap({ menuPhoto: "https://s/a.jpg" }), snap({ menuPhoto: "https://s/b.jpg" })),
    ).toEqual([{ fact: "menu_photo", from: "https://s/a.jpg", to: "https://s/b.jpg" }]);
  });
});

describe("which automations use a fact", () => {
  it("the link in its message, public reply or button", () => {
    expect(usesFact(auto(), "booking", "https://samsstudio.com/book")).toBe(true);
    expect(
      usesFact(
        auto({ dmMessage: "Book here", button: null, commentReply: "samsstudio.com/book" }),
        "booking",
        "samsstudio.com/book",
      ),
    ).toBe(true);
    expect(
      usesFact(
        auto({
          dmMessage: "x",
          commentReply: null,
          button: { title: "Go", url: "https://samsstudio.com/book" },
        }),
        "booking",
        "samsstudio.com/book",
      ),
    ).toBe(true);
  });
  it("a message the owner wrote by hand without it is never touched", () => {
    const own = auto({ dmMessage: "Call us on 0400 000 000", button: null, commentReply: null });
    expect(usesFact(own, "booking", "samsstudio.com/book")).toBe(false);
    // The website isn't the booking link (a longer link on the same site).
    expect(usesFact(auto(), "website", "samsstudio.com")).toBe(false);
  });
  it("the menu photo by its URL", () => {
    const m = auto({ dmMedia: { type: "image", url: "https://s/a.jpg" } });
    expect(usesFact(m, "menu_photo", "https://s/a.jpg")).toBe(true);
    expect(usesFact(m, "menu_photo", "https://s/b.jpg")).toBe(false);
  });
});

describe("the update sent to Zernio", () => {
  it("swaps the old link everywhere, keeps the rest", () => {
    const r = rewritten(auto(), {
      fact: "booking",
      from: "samsstudio.com/book",
      to: "cal.com/sam",
    });
    expect(r.dmMessage).toBe("Here's where to book, {{first_name}}: cal.com/sam");
    expect(r.button).toEqual({ title: "Book a visit", url: "https://cal.com/sam" });
    expect(r.commentReply).toBe("Sent you a DM!");
    expect(r.keywords).toEqual(["BOOK"]);
    expect(r.dmMedia).toBeUndefined();
  });
  it("a new menu photo", () => {
    const r = rewritten(auto({ dmMedia: { type: "image", url: "https://s/a.jpg" } }), {
      fact: "menu_photo",
      from: "https://s/a.jpg",
      to: "https://s/b.jpg",
    });
    expect(r.dmMedia).toEqual({ type: "image", url: "https://s/b.jpg" });
  });
  it("inputOf leaves the photo out (an update keeps it)", () => {
    expect(inputOf(auto({ dmMedia: { type: "image", url: "u" } })).dmMedia).toBeUndefined();
  });
});
