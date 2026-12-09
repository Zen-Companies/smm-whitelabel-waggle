import { after } from "next/server";

// PostHog AI Observability for the Vercel AI SDK (v7): the SDK emits OpenTelemetry spans and
// PostHog's span processor turns them into $ai_generation / $ai_trace / $ai_span events.
// Started once from instrumentation.ts (Node runtime). Missing PostHog config is a no-op there.

type Flushable = { forceFlush(): Promise<void> };

// instrumentation.ts and the route bundles may load this module separately, so the processor
// lives on globalThis rather than in a module variable.
const PROCESSOR_KEY = Symbol.for("waggle.posthogSpanProcessor");
const holder = globalThis as typeof globalThis & { [PROCESSOR_KEY]?: Flushable };

// One session per process run when a call has no item to group by.
const PROCESS_SESSION_ID = `run-${crypto.randomUUID()}`;

export async function startLlmTelemetry(): Promise<void> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  if (!token || holder[PROCESSOR_KEY]) return;

  const [{ OpenTelemetry }, { NodeSDK }, { resourceFromAttributes }, { PostHogSpanProcessor }, ai] =
    await Promise.all([
      import("@ai-sdk/otel"),
      import("@opentelemetry/sdk-node"),
      import("@opentelemetry/resources"),
      import("@posthog/ai/otel"),
      import("ai"),
    ]);

  const processor = new PostHogSpanProcessor({
    projectToken: token,
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST || undefined,
  });
  holder[PROCESSOR_KEY] = processor;

  new NodeSDK({
    resource: resourceFromAttributes({ "service.name": "waggle" }),
    spanProcessors: [processor],
  }).start();

  ai.registerTelemetry(
    new OpenTelemetry({
      enrichSpan: ({ runtimeContext }) => {
        const properties =
          typeof runtimeContext?.properties === "object" && runtimeContext.properties !== null
            ? (runtimeContext.properties as Record<string, unknown>)
            : {};
        return {
          tenant_id: typeof properties.tenant_id === "string" ? properties.tenant_id : undefined,
          llm_purpose:
            typeof properties.llm_purpose === "string" ? properties.llm_purpose : undefined,
          "posthog.distinct_id":
            typeof runtimeContext?.distinctId === "string" ? runtimeContext.distinctId : undefined,
          $ai_session_id:
            typeof runtimeContext?.sessionId === "string" ? runtimeContext.sessionId : undefined,
        };
      },
    }),
  );
}

/** Per-call telemetry settings for generateText: groups the turns of one item into a session. */
export function llmTelemetry(call: { tenantId: string; itemId?: string | null; purpose: string }) {
  const item = call.itemId?.replace(/[^A-Za-z0-9_~.@()!':|-]/g, "_");
  return {
    runtimeContext: {
      sessionId: item || PROCESS_SESSION_ID,
      properties: { tenant_id: call.tenantId, llm_purpose: call.purpose },
    },
    telemetry: {
      functionId: `waggle-${call.purpose}`,
      includeRuntimeContext: { sessionId: true, properties: true },
    },
  } as const;
}

/**
 * Sends the queued spans after the response, never in the call's way. Outside a request
 * (scripts, tests) it just fires the flush and ignores any failure.
 */
export function flushLlmTelemetry(): void {
  const processor = holder[PROCESSOR_KEY];
  if (!processor) return;
  const flush = () => processor.forceFlush().catch(() => {});
  try {
    after(flush);
  } catch {
    void flush();
  }
}
