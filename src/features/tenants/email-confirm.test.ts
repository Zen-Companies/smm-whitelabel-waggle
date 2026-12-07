import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { confirmEmail, confirmReminderEmail, firstAlertEmail } = await import("./email-confirm");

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

describe("firstAlertEmail (fix 1: the first alert to someone who hasn't confirmed)", () => {
  it("names the business and a count, never a customer's words, and its button opens", () => {
    const e = firstAlertEmail({
      name: "Joy Villanueva",
      businessName: "Sunnyside Bakery",
      waiting: 1,
      link: "https://x/auth/email-confirmed/open?token=t&next=%2Finbox",
    });
    expect(e.subject).toBe("A message for Sunnyside Bakery needs you");
    expect(e.text).toContain("Hi Joy,");
    expect(e.text).toContain("That also confirms your email");
    expect(e.text).toContain("Open it: https://x/auth/email-confirmed/open?token=t&next=%2Finbox");
    expect(e.html).toContain("Open it");
    expect(firstAlertEmail({ name: null, businessName: "B", waiting: 3, link: "l" }).subject).toBe(
      "3 messages for B need you",
    );
  });
});
