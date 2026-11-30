import { describe, expect, it } from "vitest";
import {
  anonymiseQuestion,
  nameParts,
  normalizeQuestion,
  QUESTION_MAX,
  REAL_QUESTIONS_MAX,
  realQuestions,
} from "./anonymise";

// Customer questions go to the owner's AI as short anonymised questions, never raw text.
describe("anonymiseQuestion", () => {
  it("keeps a plain question as it is", () => {
    expect(anonymiseQuestion("Do you have parking?")).toBe("Do you have parking?");
    expect(anonymiseQuestion("open sunday")).toBe("Open sunday?");
  });

  it("keeps only the sentence that asks, so the rest of the message never goes", () => {
    const text =
      "Hi! We came last week with my mum and loved it. Do you take cake orders for Saturday? Thanks heaps";
    expect(anonymiseQuestion(text)).toBe("Do you take cake orders for Saturday?");
  });

  it("removes the sender's name wherever it appears, in any case", () => {
    const q = anonymiseQuestion("Hi it's maria here, can Maria Lopez book a table for 6?", {
      names: ["Maria Lopez"],
    });
    expect(q).not.toMatch(/maria|lopez/i);
    expect(q).toMatch(/book a table for 6\?$/);
  });

  it("removes greetings with a name", () => {
    expect(anonymiseQuestion("Hello Ana, do you deliver to the north side?")).toBe(
      "Do you deliver to the north side?",
    );
    expect(anonymiseQuestion("Hey Sam! Are you open on Christmas?")).toBe(
      "Are you open on Christmas?",
    );
  });

  it("removes names people give for themselves or others", () => {
    expect(anonymiseQuestion("My name is Jessica, can I book for Friday?")).not.toMatch(/Jessica/);
    expect(anonymiseQuestion("I'm Tom Baker, do you do gift cards?")).not.toMatch(/Tom|Baker/);
    expect(anonymiseQuestion("Can my daughter Sophie Chen join the kids class?")).toBe(
      "Can my daughter join the kids class?",
    );
    expect(anonymiseQuestion("Is it ok if my friend Raj comes too?")).toBe(
      "Is it ok if my friend comes too?",
    );
  });

  it("removes @handles", () => {
    const q = anonymiseQuestion("@jess.k_92 @tomb is the brunch menu on all day?");
    expect(q).toBe("Is the brunch menu on all day?");
  });

  it("removes phone numbers in every format", () => {
    for (const phone of [
      "0917 123 4567",
      "+63 917-123-4567",
      "(02) 9876 5432",
      "0412345678",
      "+1 (415) 555-0134",
    ]) {
      const q = anonymiseQuestion(`Can you call me on ${phone} about catering?`);
      expect(q, phone).not.toMatch(/\d{3}/);
      expect(q, phone).toMatch(/catering\?$/);
    }
  });

  it("removes emails and links", () => {
    const q = anonymiseQuestion(
      "Can you send the menu to maria.lopez+cafe@gmail.com or check www.mysite.com/order?",
    );
    expect(q).not.toMatch(/@|gmail|mysite|www/);
  });

  it("removes street addresses, units and order numbers", () => {
    const a = anonymiseQuestion("Do you deliver to 12 Harbour Street, Unit 4?");
    expect(a).not.toMatch(/12|Harbour|Unit 4/);
    expect(a).toMatch(/^Do you deliver to/);
    expect(anonymiseQuestion("Where is my order #483920?")).toBe("Where is my order?");
    expect(anonymiseQuestion("Any update on booking ref AB-7781?")).not.toMatch(/7781/);
  });

  it("drops questions with health or other private details", () => {
    expect(anonymiseQuestion("I'm pregnant, is the massage safe?")).toBeNull();
    expect(anonymiseQuestion("Can I pay with my credit card number over DM?")).toBeNull();
    expect(anonymiseQuestion("I was diagnosed with celiac, gluten free?")).toBeNull();
  });

  it("drops what's left when it no longer reads as a question", () => {
    expect(anonymiseQuestion("@maria")).toBeNull();
    expect(anonymiseQuestion("Maria?", { names: ["Maria"] })).toBeNull();
    expect(anonymiseQuestion("")).toBeNull();
    // A long message with no question is never quoted.
    expect(anonymiseQuestion("lovely visit ".repeat(20))).toBeNull();
  });

  it("keeps days, months and the business's own words", () => {
    expect(anonymiseQuestion("Are you open on Sunday in December?")).toBe(
      "Are you open on Sunday in December?",
    );
    expect(anonymiseQuestion("How much is the Black Forest cake?")).toBe(
      "How much is the Black Forest cake?",
    );
  });

  it("keeps prices and small numbers that are part of the question", () => {
    expect(anonymiseQuestion("Is the $4.50 flat white still on?")).toBe(
      "Is the $4.50 flat white still on?",
    );
    expect(anonymiseQuestion("Can I book for 6 people at 7?")).toBe(
      "Can I book for 6 people at 7?",
    );
  });

  it("is short", () => {
    const q = anonymiseQuestion(`Do you have ${"really ".repeat(40)}big tables?`);
    expect(q!.length).toBeLessThanOrEqual(QUESTION_MAX);
    expect(q).toMatch(/\?$/);
  });
});

describe("nameParts", () => {
  it("splits display names and handles into parts, skipping days", () => {
    expect(nameParts(["Maria Lopez", "jess_k", null, "Sunday Brunch Club"])).toEqual([
      "Maria",
      "Lopez",
      "jess",
      "Brunch",
      "Club",
    ]);
  });
});

describe("realQuestions", () => {
  const grouped = [
    { question: "Do you have parking?", count: 4 },
    { question: "Are you open on Sundays?", count: 9 },
  ];
  const messages = [
    { text: "Hi Maria here, do you have parking??", authorName: "Maria Santos" },
    { text: "Can Sophie bring her dog? 0917 555 1234", authorName: "Sophie Tan" },
    { text: "lovely!!", authorName: "Kim" },
  ];

  it("lists grouped questions first (most asked), then single messages, without repeats", () => {
    expect(realQuestions(grouped, messages)).toEqual([
      { question: "Are you open on Sundays?", asked: 9 },
      { question: "Do you have parking?", asked: 4 },
      { question: "Can bring her dog?", asked: 1 },
    ]);
  });

  it("never contains a sender's name, handle or number", () => {
    const all = JSON.stringify(realQuestions(grouped, messages));
    for (const bad of ["Maria", "Santos", "Sophie", "Tan", "0917", "555"]) {
      expect(all).not.toContain(bad);
    }
  });

  it("is capped", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      text: `Do you sell item number ${i} in blue?`,
    }));
    expect(realQuestions([], many)).toHaveLength(REAL_QUESTIONS_MAX);
  });

  it("normalizes for comparing", () => {
    expect(normalizeQuestion("Do you have parking?")).toBe(
      normalizeQuestion("do you have PARKING"),
    );
  });
});
