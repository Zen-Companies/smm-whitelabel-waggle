import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { confirmEmail, confirmReminderEmail } = await import("./email-confirm");

describe("confirmEmail", () => {
  it("greets by first name and carries the link", () => {
    const e = confirmEmail({
      name: "Joy Villanueva",
      link: "https://x/auth/email-confirmed?token=t",
    });
    expect(e.subject).toBe("Confirm your email for Waggle");
    expect(e.text).toContain("Hi Joy,");
    expect(e.text).toContain("https://x/auth/email-confirmed?token=t");
    expect(e.html).toContain("Confirm my email");
  });
  it("works without a name", () => {
    expect(confirmEmail({ name: null, link: "l" }).text.startsWith("Hi,")).toBe(true);
  });
});

describe("confirmReminderEmail (held owner alerts, 1 Dec)", () => {
  it("says how many messages wait and carries the link, with no customer words", () => {
    const e = confirmReminderEmail({
      name: "Joy Villanueva",
      businessName: "Joy's Salon",
      waiting: 3,
      link: "https://x/auth/email-confirmed?token=t",
    });
    expect(e.subject).toBe("Confirm your email to see what needs you at Joy's Salon");
    expect(e.text).toContain("Hi Joy,");
    expect(e.text).toContain("3 messages for Joy's Salon need you.");
    expect(e.text).toContain("https://x/auth/email-confirmed?token=t");
    expect(e.html).toContain("Confirm my email");
  });
  it("one message reads as one", () => {
    const e = confirmReminderEmail({ name: null, businessName: "Cafe", waiting: 1, link: "l" });
    expect(e.text).toContain("A message for Cafe needs you.");
    expect(e.text.startsWith("Hi,")).toBe(true);
  });
});
