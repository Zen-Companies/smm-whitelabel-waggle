import { createHash } from "node:crypto";
import { z } from "zod";
import type { GenerateObjectInput, LlmClient } from "./client";
import { EMBEDDING_DIMENSIONS } from "./provider";
import type { UsageRecorder } from "./usage";

// Local only (LLM_MODE=mock): an LLM that answers at once without OpenRouter, so a flow can be
// tested when the free models' daily limit is used up. Refused on a Vercel production deploy.
// Every call still writes its ai_usage row (rule 2), as model "mock", cost 0. Replies never
// contain an amount or a contact (rule 8): a plain thank-you line.

export const MOCK_MODEL = "mock";

/** A friendly reply with no prices, times or contacts, so it passes the grounding check. */
const MOCK_REPLY = "Thanks so much for your message! We'd love to help.";

type Json = Record<string, unknown>;

/** A value that fits a JSON schema: the smallest valid one, with readable sample text. */
export function sampleFromJsonSchema(schema: Json, key = ""): unknown {
  if ("const" in schema) return schema.const;
  if (Array.isArray(schema.enum)) return schema.enum[0];
  const union = (schema.anyOf ?? schema.oneOf) as Json[] | undefined;
  if (union?.length) {
    const pick = union.find((s) => s.type !== "null") ?? union[0]!;
    return sampleFromJsonSchema(pick, key);
  }
  const type = Array.isArray(schema.type)
    ? ((schema.type as string[]).find((t) => t !== "null") ?? "null")
    : (schema.type as string | undefined);
  switch (type) {
    case "object": {
      const props = (schema.properties ?? {}) as Record<string, Json>;
      return Object.fromEntries(
        Object.entries(props).map(([k, s]) => [k, sampleFromJsonSchema(s, k)]),
      );
    }
    case "array": {
      const n = Math.max(1, Number(schema.minItems ?? 1));
      const item = (schema.items ?? {}) as Json;
      return Array.from({ length: n }, () => sampleFromJsonSchema(item, key));
    }
    case "string": {
      const min = Number(schema.minLength ?? 0);
      const max = Number(schema.maxLength ?? 200);
      let s = key === "reply" ? MOCK_REPLY : `Sample ${key || "text"}`;
      if (s.length < min) s = s.padEnd(min, ".");
      return s.slice(0, max);
    }
    case "integer":
    case "number":
      return Number(schema.minimum ?? schema.exclusiveMinimum ?? 1);
    case "boolean":
      return false;
    case "null":
      return null;
    default:
      return null;
  }
}

function sample<T>(schema: z.ZodType<T>): T {
  const json = z.toJSONSchema(schema, { unrepresentable: "any" }) as Json;
  return schema.parse(sampleFromJsonSchema(json));
}

/** A steady unit vector from the text (search order is meaningless, but every entry has one). */
export function mockEmbedding(value: string): number[] {
  const out: number[] = [];
  let seed = createHash("sha256").update(value).digest();
  while (out.length < EMBEDDING_DIMENSIONS) {
    for (const b of seed) out.push(b / 255 - 0.5);
    seed = createHash("sha256").update(seed).digest();
  }
  const v = out.slice(0, EMBEDDING_DIMENSIONS);
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

export function createMockLlmClient(deps: { usage: UsageRecorder }): LlmClient {
  const record = (input: { tenantId: string; itemId?: string | null }, purpose: string) =>
    deps.usage.record({
      tenantId: input.tenantId,
      itemId: input.itemId,
      purpose: purpose as Parameters<UsageRecorder["record"]>[0]["purpose"],
      provider: "mock",
      model: MOCK_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    });
  return {
    async generateObject<T>(input: GenerateObjectInput<T>) {
      // A feature's own deterministic answer when it gives one, else the smallest valid sample.
      const object = input.mock ? input.schema.parse(input.mock()) : sample(input.schema);
      await record(input, input.purpose);
      return { object, model: MOCK_MODEL };
    },
    async runTools(input) {
      const object = sample(input.schema);
      await record(input, input.purpose);
      return { object, model: MOCK_MODEL, steps: 1 };
    },
    async embed(input) {
      await record(input, "embed");
      return { embedding: mockEmbedding(input.value), model: MOCK_MODEL };
    },
  };
}
