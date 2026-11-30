import { describe, expect, it } from "vitest";
import { answeredQuestions, liveView, setupStatus, type StatusFacts } from "./status";

const empty: StatusFacts = {
  fields: {},
  offers: 0,
  prices: 0,
  voice: false,
  questions: [],
  answeredTitles: [],
  read: "ready",
  toCheck: 0,
  reviewUrl: "https://app.test/setup?screen=ai-review",
};
const basics: StatusFacts = {
  ...empty,
  fields: { name: true, type: true, address: true, hours: true },
  offers: 8,
  prices: 5,
};

describe("setupStatus (get_setup_status)", () => {
  it("starts with business info, asking for prices only the owner gave", () => {
    const s = setupStatus(empty);
    expect(s.missing).toEqual([
      "Business name",
      "Type of business",
      "Address",
      "Hours",
      "What you offer",
      "Your voice",
    ]);
    expect(s.next_step).toMatch(/^Call save_business_info with business name, type of business/);
    expect(s.next_step).toMatch(/never guess a price/);
  });

  it("asks only for what's missing", () => {
    const s = setupStatus({ ...empty, fields: { name: true, type: true, address: true } });
    expect(s.next_step).toMatch(/save_business_info with hours, what they offer/);
  });

  it("then the voice", () => {
    const s = setupStatus(basics);
    expect(s.done).toContain("What you offer (8 items, 5 with prices)");
    expect(s.next_step).toMatch(/^Call save_voice/);
  });

  it("then the real questions, with which are answered", () => {
    const s = setupStatus({
      ...basics,
      voice: true,
      questions: [
        { question: "Do you have parking?", asked: 4 },
        { question: "Open Sunday?", asked: 2 },
      ],
      answeredTitles: ["do you have PARKING"],
    });
    expect(s.questions).toEqual([
      { question: "Do you have parking?", asked: 4, answered: true },
      { question: "Open Sunday?", asked: 2, answered: false },
    ]);
    expect(s.answered).toBe(1);
    expect(s.total).toBe(2);
    expect(s.missing).toContain("Answers to customers' real questions (1 of 2)");
    expect(s.next_step).toMatch(/add_answer, using the question exactly as listed/);
  });

  it("while the 30-day read runs, says to come back for the questions", () => {
    const s = setupStatus({ ...basics, voice: true, read: "reading" });
    expect(s.next_step).toMatch(/still reading[\s\S]*again in a few minutes/);
  });

  it("not connected: basics, then review, and the questions come later", () => {
    const s = setupStatus({ ...basics, voice: true, read: "not_connected" });
    expect(s.next_step).toMatch(/connects Instagram or Facebook/);
    expect(s.next_step).toContain(empty.reviewUrl);
  });

  it("when everything is in, sends the owner to review with the link", () => {
    const s = setupStatus({
      ...basics,
      voice: true,
      questions: [{ question: "Open Sunday?", asked: 2 }],
      answeredTitles: ["Open Sunday"],
    });
    expect(s.missing).toEqual([]);
    expect(s.next_step).toBe(
      `Done. Tell the owner to check everything in Waggle before it's used: ${empty.reviewUrl}`,
    );
  });
});

describe("liveView", () => {
  it("says what's in: fields, offers and prices, questions answered, voice", () => {
    const v = liveView({
      ...basics,
      questions: [
        { question: "A b?", asked: 1 },
        { question: "C d?", asked: 1 },
      ],
      answeredTitles: ["a b"],
      toCheck: 12,
    });
    expect(v.business.label).toBe("business name, type of business, address, hours");
    expect(v.offers).toEqual({ count: 8, prices: 5 });
    expect(v.questions).toEqual({ answered: 1, total: 2, read: "ready" });
    expect(v.voice).toBe(false);
    expect(v.toCheck).toBe(12);
  });
});

describe("answeredQuestions", () => {
  it("compares questions without case and punctuation", () => {
    expect(
      answeredQuestions([{ question: "Do you’re open late?", asked: 1 }], ["do youre open late"]),
    ).toEqual([{ question: "Do you’re open late?", asked: 1, answered: true }]);
  });
});
