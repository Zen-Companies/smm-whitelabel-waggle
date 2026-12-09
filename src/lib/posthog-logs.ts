// PostHog Logs (OpenTelemetry OTLP export) for a few purpose-written server log lines. Only lines
// emitted through `postHogLog` leave the app: this is a dedicated logger, not attached to console,
// Sentry or any existing logger. Missing PostHog config is a no-op (warned outside production),
// never a boot or request failure. Never put secrets, request bodies or user data in a line.
import { SeverityNumber } from "@opentelemetry/api-logs";
import { after } from "next/server";

type Level = "info" | "warn" | "error";
type Attributes = Record<string, string | number | boolean>;
type LogApi = {
  logger: { emit(record: Record<string, unknown>): void };
  forceFlush(): Promise<void>;
};

const SEVERITY: Record<Level, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

const SERVICE_NAME = "waggle";

// The provider is built lazily, once, and kept on globalThis because instrumentation.ts and the
// route bundles can load this module separately. null means "not configured".
const KEY = Symbol.for("waggle.posthogLogs");
const holder = globalThis as typeof globalThis & { [KEY]?: Promise<LogApi | null> };

async function build(): Promise<LogApi | null> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(/\/+$/, "");
  if (!token || !host) {
    if (process.env.NODE_ENV !== "production") {
      const missing = !token ? "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN" : "NEXT_PUBLIC_POSTHOG_HOST";
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`,
      );
    }
    return null;
  }
  const [
    { BatchLogRecordProcessor, LoggerProvider },
    { OTLPLogExporter },
    { resourceFromAttributes },
  ] = await Promise.all([
    import("@opentelemetry/sdk-logs"),
    import("@opentelemetry/exporter-logs-otlp-http"),
    import("@opentelemetry/resources"),
  ]);
  // The logger comes from this provider, not the global `logs` API, which can stay a no-op when
  // OpenTelemetry package versions differ.
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      "service.name": SERVICE_NAME,
      "deployment.environment": process.env.NODE_ENV ?? "development",
    }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        }),
      }),
    ],
  });
  return {
    logger: provider.getLogger(`${SERVICE_NAME}-posthog-logs`),
    forceFlush: () => provider.forceFlush(),
  };
}

function getApi(): Promise<LogApi | null> {
  return (holder[KEY] ??= build().catch(() => null));
}

/**
 * Emits one structured log line to PostHog Logs and moves on. Delivery is never awaited by the
 * caller: the queued lines are flushed after the response when inside a request (the serverless
 * function stays alive for `after`), otherwise by the batch timer.
 */
export function postHogLog(level: Level, body: string, attributes: Attributes = {}): void {
  const send = async () => {
    try {
      const api = await getApi();
      if (!api) return;
      api.logger.emit({
        body,
        severityNumber: SEVERITY[level],
        severityText: level.toUpperCase(),
        attributes,
      });
    } catch {
      // Logging must never fail the work that triggered it.
    }
  };
  const flush = async () => {
    try {
      await send();
      await (await getApi())?.forceFlush();
    } catch {
      // Ignore delivery failures.
    }
  };
  try {
    after(flush);
  } catch {
    // Outside a request (boot, scripts, tests): emit now; the batch processor sends it.
    void send();
  }
}

/** Sends any queued lines, for a graceful shutdown. */
export async function flushPostHogLogs(): Promise<void> {
  try {
    await (await holder[KEY])?.forceFlush();
  } catch {
    // Ignore.
  }
}
