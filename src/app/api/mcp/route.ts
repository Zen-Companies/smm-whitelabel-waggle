import { instrument, withMcpSessionHeader } from "@posthog/mcp";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { after } from "next/server";
import { PostHog } from "posthog-node";
import {
  mcpEnabled,
  principalFrom,
  registerTools,
  SERVER_INSTRUCTIONS,
  verifyMcpToken,
} from "@/features/mcp";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";

// Waggle's remote MCP server (docs/mcp/PLAN.md): Streamable HTTP, stateless. Thin: the tools live
// in features/mcp. Off unless MCP_ENABLED=true; every call needs a verified token.

// PostHog MCP analytics: every tool call is captured as $mcp_tool_call. One client for the
// process. Missing PostHog config is a no-op (warned outside production), never a boot failure.
const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
if (!posthogToken && process.env.NODE_ENV !== "production") {
  console.warn(
    "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}
const posthog = posthogToken
  ? new PostHog(posthogToken, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || undefined,
      enableExceptionAutocapture: true,
      requestTimeout: 2000,
      fetchRetryCount: 0,
    })
  : null;

const handler = createMcpHandler(
  (server) => {
    registerTools(server, () => ({ db: getServiceClient(), social: getSocialProvider }));
    if (posthog) {
      instrument(server, posthog, {
        // withMcpAuth puts the verified token on extra.http.authInfo (mcp-handler 2.x) or
        // extra.authInfo. The distinct id is the Supabase user id, the same id the browser
        // identifies with; no email or name is sent.
        identify: async (_request, extra) => {
          type Auth = { authInfo?: Parameters<typeof principalFrom>[0] };
          const auth =
            (extra as Auth | undefined)?.authInfo ??
            ((extra as { http?: Auth } | undefined)?.http?.authInfo as Auth["authInfo"]);
          const principal = principalFrom(auth);
          return principal ? { distinctId: principal.userId } : null;
        },
      });
    }
  },
  { serverInfo: { name: "waggle", version: "1.0.0" }, instructions: SERVER_INSTRUCTIONS },
);
const authed = withMcpAuth(withMcpSessionHeader(handler), verifyMcpToken, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp",
});

async function route(req: Request): Promise<Response> {
  if (!mcpEnabled()) return new Response("Not found", { status: 404 });
  const response = await authed(req);
  // Serverless: the process can freeze after the response, so send queued events once it is out.
  if (posthog) {
    try {
      after(() => posthog.flush().catch(() => {}));
    } catch {
      // Analytics must never fail the request.
    }
  }
  return response;
}

export { route as GET, route as POST, route as DELETE };
