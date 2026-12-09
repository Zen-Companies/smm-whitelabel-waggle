import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { EMBEDDING_DIMENSIONS } from "./provider";
import { createMockLlmClient, mockEmbedding } from "./mock";

const draftLike = z.object({
  reply: z.string().min(1).max(1200),
  needsHuman: z.boolean(),
  reason: z.string().max(300).nullable(),
  lead: z.object({ name: z.string().nullable() }).nullable(),
  tags: z.array(z.enum(["a", "b"])).min(2),
  score: z.number().min(0).max(1),
});

describe("mock LLM (LLM_MODE=mock, local only)", () => {
  it("returns an object that fits the schema, with a number-free reply, and records usage", async () => {
    const record = vi.fn(async () => {});
    const llm = createMockLlmClient({ usage: { record } });
    const { object, model } = await llm.generateObject({
      purpose: "draft",
      tenantId: "t1",
      schema: draftLike,
      system: "",
      prompt: "",
    });
    expect(model).toBe("mock");
    expect(object.needsHuman).toBe(false);
    expect(object.reply).not.toMatch(/\d/);
    expect(object.tags).toHaveLength(2);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ purpose: "draft", costUsd: 0 }));
  });

  it("embeds to a steady unit vector of the right size", () => {
    const a = mockEmbedding("hours");
    expect(a).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(a).toEqual(mockEmbedding("hours"));
    expect(Math.hypot(...a)).toBeCloseTo(1, 5);
  });
});
