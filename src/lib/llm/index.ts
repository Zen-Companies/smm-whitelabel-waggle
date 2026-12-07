import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { createLlmClient, type LlmClient } from "./client";
import { createMockLlmClient } from "./mock";
import { loadLlmConfig } from "./config";
import { resolveModels } from "./provider";
import { createDbUsageRecorder } from "./usage";

export { AGENT_MAX_STEPS, createLlmClient } from "./client";
export type { GenerateObjectInput, LlmCallContext, LlmClient, RunToolsInput } from "./client";
export { loadLlmConfig } from "./config";
export type { LlmConfig } from "./config";
export { resolveModels } from "./provider";
export { createDbUsageRecorder, openRouterCostUsd, withUsageSource } from "./usage";
export type { AiPurpose, AiUsageRecord, AiUsageSource, UsageRecorder } from "./usage";
export {
  AI_CAP_WARN_RATIO,
  aiSpendStatus,
  defaultAiCap,
  loadAiSpend,
  loadTenantAiSpend,
  monthStart,
} from "./spend";
export type { AiSpend, AiSpendLevel } from "./spend";

let client: LlmClient | undefined;

export function getLlmClient(): LlmClient {
  client ??= isMockLlm(process.env)
    ? createMockLlmClient({ usage: createDbUsageRecorder(getServiceClient()) })
    : createLlmClient({
        models: resolveModels(loadLlmConfig()),
        usage: createDbUsageRecorder(getServiceClient()),
      });
  return client;
}

/** LLM_MODE=mock: local testing without OpenRouter (never on a Vercel production deploy). */
export function isMockLlm(env: Record<string, string | undefined>): boolean {
  const on = env.LLM_MODE?.trim().toLowerCase() === "mock";
  if (on && env.VERCEL_ENV === "production") {
    throw new Error("LLM_MODE=mock is not allowed in production");
  }
  return on;
}

/** The LLM client, or null when it isn't configured yet (e.g. no OPENROUTER_API_KEY locally). */
export function getLlmClientOrNull(): LlmClient | null {
  try {
    return getLlmClient();
  } catch {
    return null;
  }
}
