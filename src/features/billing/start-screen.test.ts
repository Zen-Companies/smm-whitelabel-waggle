import { describe, expect, it } from "vitest";
import { PLANS } from "./plans";
import { demoSeen, firstWordOf, startScreenCopy, withDemoSeen } from "./start-screen";
import { DEMO_EXAMPLE, demoAt, typedText } from "./waggle-demo-script";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("Waggle in 10 seconds is shown once per login (card-first, 30 Nov)", () => {
  it("not seen yet: shows", () => {
    expect(demoSeen(undefined, A)).toBe(false);
    expect(demoSeen("", A)).toBe(false);
  });

  it("once seen, the start screen shows directly for that login", () => {
    const c = withDemoSeen(undefined, A);
    expect(demoSeen(c, A)).toBe(true);
    expect(demoSeen(c, B)).toBe(false);
  });

  it("another login on the same browser still sees it once", () => {
    const c = withDemoSeen(withDemoSeen(undefined, A), B);
    expect(demoSeen(c, A)).toBe(true);
    expect(demoSeen(c, B)).toBe(true);
  });

  it("keeps the newest five and ignores junk", () => {
    const ids = Array.from(
      { length: 7 },
      (_, i) => `${String(i).repeat(8)}-1111-4111-8111-111111111111`,
    );
    const c = ids.reduce<string>((acc, id) => withDemoSeen(acc, id), "nonsense.<script>");
    expect(c.split(".")).toHaveLength(5);
    expect(demoSeen(c, ids[0])).toBe(false);
    expect(demoSeen(c, ids[6])).toBe(true);
    expect(c).not.toContain("script");
  });

  it("seeing it twice doesn't add it twice", () => {
    expect(withDemoSeen(withDemoSeen(undefined, A), A)).toBe(A);
  });
});

describe("Start your free month (card-first, approved 30 Nov)", () => {
  const chargeOn = "December 25";

  it("Solo: the full plan, its numbers, $0 today and the first charge date", () => {
    const c = startScreenCopy(PLANS, { pick: "solo", firstName: "Maya", chargeOn });
    expect(c.hello).toBe("Hi Maya, your account is ready");
    expect(c.title).toBe("Start your free month");
    expect(c.planLine).toBe("Solo · full plan, 30 days");
    expect(c.limits).toBe("3 accounts · ~300 replies");
    expect(c.price).toBe("$0 today · $49 on December 25");
    expect(c.ticks).toEqual([
      "We email you before the first charge",
      "Cancel anytime, one tap",
      "$1 card check, released",
    ]);
    expect(c.why).toBe("So your accounts stay connected without a break when the month ends.");
    expect(c.primary).toBe("Start my free month");
    expect(c.other).toEqual({ label: "Choose Team instead", plan: "business" });
  });

  it("Team shows Team's numbers, and Choose Solo instead", () => {
    const c = startScreenCopy(PLANS, { pick: "business", firstName: "Maya", chargeOn });
    expect(c.planLine).toBe("Team · full plan, 30 days");
    expect(c.limits).toBe("6 accounts · ~750 replies");
    expect(c.price).toBe("$0 today · $99 on December 25");
    expect(c.other).toEqual({ label: "Choose Solo instead", plan: "solo" });
  });

  it("a longer free time (a promotion) says its days and moves the date", () => {
    const c = startScreenCopy(PLANS, {
      pick: "solo",
      firstName: "Maya",
      chargeOn: "January 24",
      trialDays: 60,
    });
    expect(c.planLine).toBe("Solo · full plan, 60 days");
    expect(c.primary).toBe("Start my 60 free days");
    expect(c.price).toBe("$0 today · $49 on January 24");
  });

  it("no date known: then $49/month", () => {
    const c = startScreenCopy(PLANS, { pick: "solo", firstName: "Maya", chargeOn: null });
    expect(c.price).toBe("$0 today · then $49/month");
  });

  it("no switch when the other plan is off sale", () => {
    const off = { ...PLANS, business: { ...PLANS.business, forSale: false } };
    expect(startScreenCopy(off, { pick: "solo", firstName: "Maya", chargeOn }).other).toBeNull();
  });

  it("the first name: the sign-up name's first word, else the email", () => {
    expect(firstWordOf("Maya Cruz", "m@x.com")).toBe("Maya");
    expect(firstWordOf("", "maya@x.com")).toBe("maya");
    expect(firstWordOf(undefined, undefined)).toBe("there");
  });
});

describe("the demo's script (an example, no AI)", () => {
  it("frame 1 (0–3 s): the DMs arrive one after the other", () => {
    expect(demoAt(0)).toMatchObject({ frame: 0, incoming: 1 });
    expect(demoAt(2000)).toMatchObject({ frame: 0, incoming: 2 });
  });

  it("frame 2 (3–6 s): the reply types itself, then stays whole", () => {
    expect(demoAt(3000)).toMatchObject({ frame: 1, typed: 0 });
    expect(demoAt(4200).typed).toBeGreaterThan(0);
    expect(demoAt(4200).typed).toBeLessThan(1);
    expect(demoAt(5900)).toMatchObject({ frame: 1, typed: 1 });
  });

  it("frame 3 (6–8 s): Send, Sent, then the customer writes back", () => {
    expect(demoAt(6100).send).toBe("send");
    expect(demoAt(7000).send).toBe("sent");
    expect(demoAt(7800)).toMatchObject({ frame: 2, send: "answered" });
  });

  it("frame 4 (8–10 s) and its rest, then it plays again", () => {
    expect(demoAt(9000)).toMatchObject({ frame: 3, week: true });
    expect(demoAt(14_000).frame).toBe(3);
    expect(demoAt(15_000)).toMatchObject({ frame: 0, incoming: 1 });
  });

  it("typing keeps emoji whole", () => {
    expect(typedText(DEMO_EXAMPLE.reply, 1)).toBe(DEMO_EXAMPLE.reply);
    expect(typedText(DEMO_EXAMPLE.reply, 0)).toBe("");
    expect(typedText("ab💇", 0.67)).toBe("ab");
    expect(typedText("ab💇", 1)).toBe("ab💇");
  });
});
