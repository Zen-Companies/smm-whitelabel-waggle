import { describe, expect, it } from "vitest";
import { handOver } from "./generate";
import {
  CATEGORY_RULES,
  DRAFT_PROMPT_VERSION,
  DRAFT_PROMPTS,
  REPLY_LANGUAGE_RULE,
} from "./prompts";

describe("draft prompt 2026-12-02.1 (drafts for unclear messages and complaints)", () => {
  const p = DRAFT_PROMPTS["2026-12-02.1"];
  const base = {
    kind: "comment" as const,
    text: "???",
    facts: [],
    platform: "instagram",
  };

  it("is kept for the Lab, under the current version", () => {
    expect(DRAFT_PROMPT_VERSION).toBe("2026-12-09.2");
  });

  it("adds the category rules, keeping every earlier rule", () => {
    const system = p.system("Harbour Bakery");
    expect(system).toContain("Use ONLY the facts under BUSINESS INFO");
    expect(system).toContain(REPLY_LANGUAGE_RULE);
    expect(system).toMatch(/9\. CALENDAR/);
    expect(system).toMatch(/marked \(not answered yet\)/);
    expect(system).toMatch(/10\. Some categories have their own rule, which comes before rule 2/);
    expect(system).toContain(CATEGORY_RULES.unclear);
    expect(system).toContain(CATEGORY_RULES.complaint);
    expect(system).toMatch(/never invent facts or promises/);
  });

  it("unclear: answered from business info when it covers it, else one short question", () => {
    expect(CATEGORY_RULES.unclear).toMatch(/if BUSINESS INFO clearly answers what they asked/);
    expect(CATEGORY_RULES.unclear).toMatch(/ask ONE short, friendly question/);
    expect(CATEGORY_RULES.unclear).toMatch(/don't guess/);
    expect(CATEGORY_RULES.unclear).toMatch(/set needsHuman to false/);
    const user = p.user({ ...base, category: "unclear" });
    expect(user).toContain(`FOR THIS MESSAGE: ${CATEGORY_RULES.unclear}`);
    expect(user).toContain("Channel: public comment on Instagram");
  });

  it("complaint: a brief apology, a private message for public ones, never a refund or discount", () => {
    expect(CATEGORY_RULES.complaint).toMatch(/apologise briefly/);
    expect(CATEGORY_RULES.complaint).toMatch(
      /public comment or review, invite them to send a direct message/,
    );
    expect(CATEGORY_RULES.complaint).toMatch(
      /Never offer refunds, discounts, compensation, replacements or anything else BUSINESS INFO doesn't state/,
    );
    const user = p.user({ ...base, category: "complaint", text: "My latte was cold!" });
    expect(user).toContain(`FOR THIS MESSAGE: ${CATEGORY_RULES.complaint}`);
  });

  it("questions and leads get no category rule", () => {
    const faq = p.user({ ...base, category: "faq", text: "Open Sunday?" });
    expect(faq).not.toContain("FOR THIS MESSAGE");
    expect(faq).toBe(
      DRAFT_PROMPTS["2026-11-26.1"].user({ ...base, category: "faq", text: "Open Sunday?" }),
    );
  });
});

describe("handOver: when a draft goes to the owner as needs-you", () => {
  const reply = {
    reply: "Sorry to hear that! Could you send us a DM?",
    needsHuman: true,
    reason: "not covered",
  };
  const none = { garbled: false, issues: [], tooLong: null };

  it("questions and leads: the model's not covered hands it over, as before", () => {
    expect(handOver({ category: "faq", result: reply, ...none })).toEqual({
      needsHuman: true,
      needsHumanReason: "not covered",
    });
    expect(handOver({ category: "faq", result: { ...reply, needsHuman: false }, ...none })).toEqual(
      { needsHuman: false, needsHumanReason: null },
    );
  });

  it.each(["unclear", "complaint"])(
    "%s: no business info needed, so not covered doesn't",
    (category) => {
      expect(handOver({ category, result: reply, ...none })).toEqual({
        needsHuman: false,
        needsHumanReason: null,
      });
    },
  );

  it.each(["unclear", "complaint"])(
    "%s: invented amounts, a garbled reply or one too long still hand it over",
    (category) => {
      expect(handOver({ category, result: reply, ...none, issues: ["ungrounded_amount"] })).toEqual(
        { needsHuman: true, needsHumanReason: "ungrounded_amount" },
      );
      expect(handOver({ category, result: reply, ...none, garbled: true })).toEqual({
        needsHuman: true,
        needsHumanReason: "not covered",
      });
      expect(
        handOver({
          category,
          result: { ...reply, needsHuman: false },
          ...none,
          tooLong: "too long",
        }).needsHuman,
      ).toBe(true);
    },
  );
});
