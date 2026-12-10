import { describe, expect, it } from "vitest";
import { parsePaste, pastePrompt } from "./paste";

// "Can't connect your AI?": the paste is read without any AI call, whatever the AI's formatting.
describe("pastePrompt", () => {
  it("asks for Waggle's format, never to guess, and lists the real questions", () => {
    const p = pastePrompt({
      businessName: "Harbour Bean Café",
      questions: ["Do you have parking?"],
    });
    expect(p).toContain("for Harbour Bean Café");
    expect(p).toMatch(/Never guess a price/);
    expect(p).toContain("- Do you have parking?");
    for (const h of ["BUSINESS", "WHAT WE OFFER", "VOICE", "ANSWERS"]) expect(p).toContain(h);
  });

  it("reads back its own empty template as nothing", () => {
    const p = pastePrompt({ businessName: null, questions: [] });
    const parsed = parsePaste(p.slice(p.indexOf("BUSINESS")));
    expect(parsed.business).toEqual({});
    expect(parsed.answers).toEqual([]);
  });
});

describe("parsePaste", () => {
  it("reads the exact format", () => {
    const r = parsePaste(`BUSINESS
Name: Harbour Bean Café
Type: Café
Address: 12 Harbour St, Seaview
Hours: Mon–Sun 7:00–18:00
Area:
Contact: 02 9876 5432

WHAT WE OFFER
- Flat white | $4.50
- Sourdough loaf |
- Oat milk | free

VOICE
Tone: Warm, short, one emoji at most
Example: Do you have parking? => Yes! Free lot right behind us 🚗 See you soon!
Example: Open Sunday? => We sure are, 8 to 2 ☕
Example: Do you do cakes? => We do! Order 2 days ahead 🎂

ANSWERS
Q: Do you have Wi-Fi?
A: Yes, ask at the counter.
Q: Can I book a table?
A: For 6 or more, message us a day ahead.`);
    expect(r.business).toEqual({
      name: "Harbour Bean Café",
      type: "Café",
      address: "12 Harbour St, Seaview",
      hours: "Mon–Sun 7:00–18:00",
      contact: "02 9876 5432",
    });
    expect(r.offers).toEqual([
      { item: "Flat white", price: "$4.50" },
      { item: "Sourdough loaf", price: null },
      { item: "Oat milk", price: "free" },
    ]);
    expect(r.voice?.tone).toBe("Warm, short, one emoji at most");
    expect(r.voice?.examples).toHaveLength(3);
    expect(r.voice?.examples[0]).toEqual({
      question: "Do you have parking?",
      reply: "Yes! Free lot right behind us 🚗 See you soon!",
    });
    expect(r.answers).toEqual([
      { question: "Do you have Wi-Fi?", answer: "Yes, ask at the counter." },
      { question: "Can I book a table?", answer: "For 6 or more, message us a day ahead." },
    ]);
    expect(r.empty).toBe(false);
  });

  it("reads a messy markdown answer (headings, bold, numbering, other separators)", () => {
    const r = parsePaste(`Sure! Here's everything for Waggle:

\`\`\`
## **Business info**
* **Name:** Luna Nails
* **Type of business:** Nail salon
* **Opening hours:** Tue-Sat 10am-7pm

### Products & Services
1. Gel manicure – $45
2. Pedicure: $50
3. Nail art (from $10)
4. Gift cards

### Your voice
**Tone:** Friendly and bubbly, lots of exclamation marks
- "Do you take walk-ins?" → "We sure do, if a chair's free! 💅"
- "How long is a gel mani?" -> "About 45 minutes!"
- Customer: Are you open Monday? = Owner: Sorry, Mondays we rest!

### FAQs
**Question 1:** Do you take walk-ins?
**Answer:** Yes when a chair is free.
Do you sell gift cards?
Yes, in store and over the phone.
\`\`\`
Let me know if you want changes!`);
    expect(r.business).toEqual({
      name: "Luna Nails",
      type: "Nail salon",
      hours: "Tue-Sat 10am-7pm",
    });
    expect(r.offers).toEqual([
      { item: "Gel manicure", price: "$45" },
      { item: "Pedicure", price: "$50" },
      { item: "Nail art", price: "from $10" },
      { item: "Gift cards", price: null },
    ]);
    expect(r.voice?.tone).toMatch(/^Friendly and bubbly/);
    expect(r.voice?.examples.map((e) => e.question)).toEqual([
      "Do you take walk-ins?",
      "How long is a gel mani?",
      "Are you open Monday?",
    ]);
    expect(r.voice?.examples[2].reply).toBe("Sorry, Mondays we rest!");
    expect(r.answers).toEqual([
      { question: "Do you take walk-ins?", answer: "Yes when a chair is free." },
      { question: "Do you sell gift cards?", answer: "Yes, in store and over the phone." },
    ]);
  });

  it("reads a JSON block", () => {
    const r = parsePaste(`\`\`\`json
{"business": {"name": "Tom's Plumbing", "type": "Plumber", "area": "North Shore"},
 "offers": [{"item": "Call-out", "price": "$90"}, {"name": "Hot water repair"}, "Drain clearing - from $120"],
 "voice": {"tone": "Straight to the point", "examples": [{"question": "Weekends?", "reply": "Yes, Saturdays."}]},
 "answers": [{"question": "Are you licensed?", "answer": "Yes, fully licensed and insured."}]}
\`\`\``);
    expect(r.business).toEqual({ name: "Tom's Plumbing", type: "Plumber", area: "North Shore" });
    expect(r.offers).toEqual([
      { item: "Call-out", price: "$90" },
      { item: "Hot water repair", price: null },
      { item: "Drain clearing", price: "from $120" },
    ]);
    // One example isn't a voice (3 to 5 are needed): left out.
    expect(r.voice).toBeNull();
    expect(r.answers).toHaveLength(1);
  });

  it("falls back to the text when the JSON is broken", () => {
    const r = parsePaste(`{"business": {"name": "Broken"
Name: Still Read Café`);
    expect(r.business.name).toBe("Still Read Café");
  });

  it("takes fields without a heading and leaves out blanks, n/a and unknown", () => {
    const r = parsePaste(`Name: Sunny Yoga
Hours: n/a
Address: unknown
Contact: hello@sunnyyoga.com`);
    expect(r.business).toEqual({ name: "Sunny Yoga", contact: "hello@sunnyyoga.com" });
  });

  it("never invents a price: a word after the separator that isn't a price stays in the item", () => {
    const r = parsePaste(`WHAT WE OFFER
- Birthday cakes - ask us
- Coffee beans |
- Muffins $3.50`);
    expect(r.offers).toEqual([
      { item: "Birthday cakes - ask us", price: null },
      { item: "Coffee beans", price: null },
      { item: "Muffins", price: "$3.50" },
    ]);
  });

  it("drops repeats and caps the lists", () => {
    const offers = Array.from({ length: 60 }, (_, i) => `- Item ${i} | $${i}`).join("\n");
    const r = parsePaste(`WHAT WE OFFER\n- Item 1 | $1\n${offers}`);
    expect(r.offers).toHaveLength(40);
    expect(r.offers.filter((o) => o.item === "Item 1")).toHaveLength(1);
  });

  it("caps long values", () => {
    const r = parsePaste(`Name: ${"x".repeat(500)}`);
    expect(r.business.name).toHaveLength(80);
  });

  it("finds nothing in chatter", () => {
    expect(parsePaste("Hello! I can help with that. What's your business called?").empty).toBe(
      true,
    );
    expect(parsePaste("").empty).toBe(true);
  });

  it("handles Windows line breaks and non-breaking spaces", () => {
    const r = parsePaste("BUSINESS\r\nName: Corner Deli\r\nHours: 8–4\r\n");
    expect(r.business).toEqual({ name: "Corner Deli", hours: "8–4" });
  });
});

describe("a very long pasted line (staging QA, 10 Dec)", () => {
  it("is read fast: a line is cut at PASTE_LINE_MAX before the patterns run", () => {
    const lines = [
      "Offers\n" + "a".repeat(5) + " ".repeat(29_000) + "x",
      "Offers\n" + "(".repeat(29_000),
      "Offers\n" + "Flat white " + "- ".repeat(14_000),
    ];
    for (const raw of lines) {
      const start = performance.now();
      parsePaste(raw);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });
});
