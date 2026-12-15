import { describe, expect, it, vi } from "vitest";
import { generateDraft } from "./generate";
import type { LlmClient } from "@/lib/llm/client";
import type { ServiceClient } from "@/lib/supabase/service";

// Try it first (15 Dec): the demo hands the reply engine its facts directly (the sample café,
// Google's held facts), so the business's own search is skipped.
describe("generateDraft with direct facts", () => {
  it("uses the given facts and never searches the business info", async () => {
    const prompts: string[] = [];
    const llm = {
      generateObject: vi.fn(async (input: { prompt: string }) => {
        prompts.push(input.prompt);
        return {
          object: {
            reply: "A latte is $4.50.",
            needsHuman: false,
            reason: null,
            lead: null,
          },
          model: "mock",
        };
      }),
      embed: vi.fn(),
      runTools: vi.fn(),
    } as unknown as LlmClient;
    const db = { from: vi.fn(), rpc: vi.fn() } as unknown as ServiceClient;

    const r = await generateDraft(
      { db, llm },
      {
        tenantId: "t1",
        businessName: "Harbour Bean Café",
        kind: "dm",
        category: "faq",
        text: "How much is a latte?",
        facts: [{ id: "s1", title: "Coffee prices", content: "Latte $4.50.", similarity: 1 }],
      },
    );
    expect(db.from).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
    expect(llm.embed).not.toHaveBeenCalled();
    expect(prompts[0]).toContain("Latte $4.50.");
    expect(r.facts).toHaveLength(1);
    expect(r.needsHuman).toBe(false);
  });
});
