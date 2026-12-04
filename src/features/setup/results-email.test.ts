import { describe, expect, it } from "vitest";
import {
  FIRST_POST_PATH,
  foundLine,
  hoursStep,
  newResultsEmail,
  quietResultsEmail,
  RESULTS_EMAIL_WINDOW_MS,
  resultsEmailDecision,
  resultsEmailFor,
  resultsEmailRecipients,
  type ResultsEmailInput,
  type TeamMember,
} from "./results-email";

const now = new Date("2026-12-04T10:14:00Z");

describe("resultsEmailDecision (once, right after the read)", () => {
  const base = {
    enabled: true,
    path: "quiet",
    pathAt: "2026-12-04T10:10:00Z",
    state: null,
    offboarded: false,
    now,
  };
  it("sends for a quiet or new path saved just now", () => {
    expect(resultsEmailDecision(base)).toBe("send");
    expect(resultsEmailDecision({ ...base, path: "new" })).toBe("send");
  });
  it("never for busy owners (quiet owners first, decided 4 Dec)", () => {
    expect(resultsEmailDecision({ ...base, path: "busy" })).toBe("not_now");
    expect(resultsEmailDecision({ ...base, path: null })).toBe("not_now");
  });
  it("sends nothing with the flag off", () => {
    expect(resultsEmailDecision({ ...base, enabled: false })).toBe("not_now");
  });
  it("once only: sent, skipped or being sent is never sent again", () => {
    for (const state of ["sent", "skipped", "sending"]) {
      expect(resultsEmailDecision({ ...base, state })).toBe("not_now");
    }
  });
  it("not for an old read or an offboarded business", () => {
    const old = new Date(now.getTime() - RESULTS_EMAIL_WINDOW_MS - 60_000).toISOString();
    expect(resultsEmailDecision({ ...base, pathAt: old })).toBe("not_now");
    expect(resultsEmailDecision({ ...base, pathAt: null })).toBe("not_now");
    expect(resultsEmailDecision({ ...base, offboarded: true })).toBe("not_now");
  });
});

describe("resultsEmailRecipients", () => {
  const tenantId = "t1";
  const member = (over: Partial<TeamMember>): TeamMember => ({
    userId: "u1",
    role: "owner",
    email: "sam@example.com",
    fullName: "Sam Rivera",
    allBrands: true,
    tenantIds: [],
    ...over,
  });
  const none = new Set<string>();

  it("Owners of the business only, with their first name", () => {
    const r = resultsEmailRecipients(
      [
        member({}),
        member({ userId: "u2", role: "admin", email: "a@example.com" }),
        member({ userId: "u3", role: "member", email: "m@example.com" }),
        member({ userId: "u4", allBrands: false, tenantIds: ["other"], email: "o@example.com" }),
        member({ userId: "u5", allBrands: false, tenantIds: [tenantId], email: "b@example.com" }),
        member({ userId: "u6", email: null }),
      ],
      { tenantId, unconfirmed: none, optedOut: none },
    );
    expect(r.to).toEqual([
      { userId: "u1", email: "sam@example.com", firstName: "Sam", confirmed: true },
      { userId: "u5", email: "b@example.com", firstName: "Sam", confirmed: true },
    ]);
    expect(r.reason).toBe("ok");
  });

  it("respects the check-in opt-out", () => {
    const r = resultsEmailRecipients([member({})], {
      tenantId,
      unconfirmed: none,
      optedOut: new Set(["u1"]),
    });
    expect(r).toEqual({ to: [], reason: "opted_out" });
  });

  it("goes to an Owner who hasn't confirmed too, flagged so the button confirms (fix 1)", () => {
    const r = resultsEmailRecipients([member({}), member({ userId: "u2", email: "b@x.com" })], {
      tenantId,
      unconfirmed: new Set(["u1"]),
      optedOut: none,
    });
    expect(r.reason).toBe("ok");
    expect(r.to.map((p) => [p.userId, p.confirmed])).toEqual([
      ["u1", false],
      ["u2", true],
    ]);
  });

  it("no Owner at all", () => {
    const r = resultsEmailRecipients([member({ role: "admin" })], {
      tenantId,
      unconfirmed: none,
      optedOut: none,
    });
    expect(r.reason).toBe("no_owner");
  });
});

const input = (over: Partial<ResultsEmailInput> = {}): ResultsEmailInput => ({
  firstName: "Sam",
  businessName: "Sunnyside Bakery",
  handle: "@sunnysidebakery",
  platform: "Facebook",
  postsFound: 2,
  messages: 3,
  waiting: 1,
  readOk: true,
  tag: "engagement",
  bestTimes: [
    { day: "2026-12-08", time: "07:00" },
    { day: "2026-12-11", time: "08:00" },
  ],
  appUrl: "https://app.gowaggle.ai/",
  ...over,
});

describe("the quiet email (board column 7)", () => {
  it("has the board's subject, numbers, why and 3 steps", () => {
    const e = quietResultsEmail(input());
    expect(e.subject).toBe("Your last 30 days on Facebook, and 3 things to do");
    expect(e.preheader).toBe("What we found: 2 posts · 3 comments and messages · 1 still waiting.");
    expect(e.text).toContain(
      "Hi Sam, Waggle read the last 30 days of Sunnyside Bakery (@sunnysidebakery) on Facebook.",
    );
    expect(e.text).toContain(
      "Why it's quiet: Facebook shows pages that post often to more people. 2 posts in 30 days isn't enough to stay in your followers' feeds.",
    );
    expect(e.text).toContain("1. Post a question this week.");
    expect(e.text).toContain("2. Post at your best hours: Tue and Fri, 7–9 AM.");
    expect(e.text).toContain(
      "3. Answer the 1 waiting message. Answer: https://app.gowaggle.ai/inbox",
    );
    expect(e.html).toContain("Write my first post");
  });

  it("the button signs in and lands on step 2 (/setup/first-post)", () => {
    const e = quietResultsEmail(input());
    const href = "https://app.gowaggle.ai/login?next=%2Fsetup%2Ffirst-post";
    expect(e.text).toContain(`Write my first post: ${href}`);
    expect(e.html).toContain(href);
    // The login flow follows exactly this path (sign-in-next.test.ts).
    expect(FIRST_POST_PATH).toBe("/setup/first-post");
  });

  it("an Owner who hasn't confirmed gets the confirm-and-open link on the button (fix 1)", () => {
    const link =
      "https://app.gowaggle.ai/auth/email-confirmed/open?token=t&next=%2Fsetup%2Ffirst-post";
    const e = quietResultsEmail(input({ buttonHref: link }));
    expect(e.text).toContain(`Write my first post: ${link}`);
    expect(e.html).toContain(link.replace(/&/g, "&amp;"));
    expect(e.html).not.toContain("/login?next=");
  });

  it("step 1 follows the owner's tag; the tag's line from quiet-path", () => {
    const brand = quietResultsEmail(input({ tag: "brand" }));
    expect(brand.text).toContain("1. Post this week so people see your name.");
    expect(brand.text).toContain(
      "Get Sunnyside Bakery known. Post every week so more people nearby see your name.",
    );
    const replies = quietResultsEmail(input({ tag: "replies" }));
    expect(replies.text).toContain("1. Post a question this week.");
    expect(replies.text).toContain(
      "Posts that ask something bring messages, and Waggle answers them.",
    );
    expect(quietResultsEmail(input()).text).toContain("Get people talking again.");
  });

  it("good hours when the best hours aren't known; no Answer when nothing waits", () => {
    const e = quietResultsEmail(input({ bestTimes: null, waiting: 0, postsFound: 0 }));
    expect(e.text).toContain("2. Post at good hours: weekday mornings, around 8 AM.");
    expect(e.text).not.toContain("your best hours");
    expect(e.text).toContain(
      "3. When people comment or message, Waggle drafts the answers for you.",
    );
    expect(e.text).not.toContain("/inbox");
    expect(e.text).toContain("No posts in 30 days means your followers' feeds don't show you.");
    expect(e.preheader).toBe("What we found: 0 posts · 3 comments and messages.");
  });

  it("escapes the business name in HTML", () => {
    const e = quietResultsEmail(input({ businessName: "Tom & Jo's <Café>" }));
    expect(e.html).toContain("Tom &amp; Jo&#39;s &lt;Café&gt;");
    expect(e.html).not.toContain("<Café>");
  });

  it("works without a name, handle or posts count", () => {
    const e = quietResultsEmail(
      input({ firstName: null, businessName: null, handle: null, postsFound: null }),
    );
    expect(e.text).toContain("Hi, Waggle read the last 30 days of your page on Facebook.");
    expect(e.text).toContain(
      "Why it's quiet: Facebook shows pages that post often to more people.\n",
    );
  });
});

describe("the new-page email", () => {
  it("says let's start, with the same 3 steps", () => {
    const e = newResultsEmail(input({ postsFound: 0, messages: 0, waiting: 0 }));
    expect(e.subject).toBe("Let's start your Facebook page: 3 things to do");
    expect(e.text).toContain("What we found: no posts, comments or messages yet.");
    expect(e.text).toContain("Get people talking. Posts that ask something");
    expect(e.text).toContain("1. Post a question this week.");
    expect(e.text).toContain("/login?next=%2Fsetup%2Ffirst-post");
  });
  it("a read that didn't work claims no numbers", () => {
    const e = newResultsEmail(input({ readOk: false, postsFound: null, messages: 0, waiting: 0 }));
    expect(e.text).toContain(
      "Waggle connected to Sunnyside Bakery (@sunnysidebakery) on Facebook.",
    );
    expect(e.text).not.toContain("What we found");
  });
});

describe("one composer per path", () => {
  it("busy gets none yet", () => {
    expect(resultsEmailFor("busy", input())).toBeNull();
    expect(resultsEmailFor("quiet", input())?.subject).toContain("Your last 30 days");
    expect(resultsEmailFor("new", input())?.subject).toContain("Let's start");
  });
});

describe("never the customer's words", () => {
  it("is built from numbers only: extra fields never reach the email", () => {
    const secret = "Do you have oat milk? My number is 555-0100";
    const withText = { ...input(), text: secret, lastMessage: secret } as ResultsEmailInput;
    for (const path of ["quiet", "new"] as const) {
      const e = resultsEmailFor(path, withText)!;
      for (const part of [e.subject, e.preheader, e.text, e.html]) {
        expect(part).not.toContain("oat milk");
        expect(part).not.toContain("555-0100");
      }
    }
  });
});

describe("helpers", () => {
  it("foundLine", () => {
    expect(foundLine({ postsFound: 1, messages: 1, waiting: 0 })).toBe(
      "1 post · 1 comment or message",
    );
  });
  it("hoursStep lists the days in week order", () => {
    expect(
      hoursStep([
        { day: "2026-12-11", time: "18:00" },
        { day: "2026-12-07", time: "17:00" },
        { day: "2026-12-09", time: "18:00" },
      ]),
    ).toBe("Post at your best hours: Mon, Wed and Fri, 5–7 PM.");
  });
});
