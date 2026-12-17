import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { openBrandIds } from "@/features/tenants";
import { BrandUnavailable, runAsMobile } from "@/lib/mobile/context";
import { getCurrentUser } from "@/lib/supabase/server";
import type { MobileAction } from "./action";
import { nextSignal } from "./next-signal";
import { registry } from "./registry";
import { isLoginPath, toMobileRoute, type MobileRoute } from "./routes";

export type MobileReply<T = unknown> =
  | { ok: true; data: T; next?: MobileRoute }
  | { ok: false; error: { code: string; message: string; field?: string } };

const ERRORS = {
  unknown_action: [404, "Waggle doesn't know this action. Update the app and try again."],
  unauthenticated: [401, "Sign in again."],
  client_not_allowed: [403, "AI assistants can't use this."],
  bad_input: [400, "Something in that isn't right. Check it and try again."],
  brand_unavailable: [403, "This business isn't open to you. Choose another one."],
  not_found: [404, "That's no longer here."],
  server_error: [500, "Something went wrong. Try again."],
} as const;

const reply = (status: number, body: MobileReply) => Response.json(body, { status });

function refuse(code: keyof typeof ERRORS): Response {
  const [status, message] = ERRORS[code];
  return reply(status, { ok: false, error: { code, message } });
}

/**
 * The phone app's endpoint: runs one registered action as the login in the request's token, with
 * the organization and brand the app has open. Only its Route Handler calls this (runAsMobile).
 */
export async function answerMobile(name: string, request: Request): Promise<Response> {
  // Own names only: "constructor" and "__proto__" are not actions.
  if (!Object.hasOwn(registry, name)) return refuse("unknown_action");
  const entry = registry[name];
  try {
    if (entry.auth === "public") return await runAsMobile({ token: "" }, () => run(entry, request));

    const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) return refuse("unauthenticated");
    const orgId = request.headers.get("x-waggle-org") || undefined;
    const brandId = request.headers.get("x-waggle-brand") || undefined;
    const timeZone = request.headers.get("x-waggle-time-zone") || undefined;
    return await runAsMobile(
      {
        token,
        ...(orgId && { orgId }),
        ...(brandId && { brandId }),
        ...(timeZone && { timeZone }),
      },
      async () => {
        const refused = await checkLogin(token);
        return refused ? refuse(refused) : run(entry, request, { orgId, brandId });
      },
    );
  } catch (error) {
    return answerThrown(name, error);
  }
}

async function run(
  entry: MobileAction,
  request: Request,
  asked: { orgId?: string; brandId?: string } = {},
): Promise<Response> {
  const input = entry.input.safeParse(await readJson(request));
  if (!input.success) return refuse("bad_input");
  if (entry.brand === "match" && !(await isOpen(asked))) return refuse("brand_unavailable");
  const result = await entry.run(input.data);
  const said = actionError(result);
  if (said) return reply(422, { ok: false, error: { code: "action_error", ...said } });
  return reply(200, { ok: true, data: result ?? null });
}

/** Why this token can't be used, or null when it can. Runs inside its own phone context. */
async function checkLogin(token: string): Promise<"unauthenticated" | "client_not_allowed" | null> {
  // Refused: a redirect to /login, so a 401 (answerThrown). Supabase busy or away: an error.
  await getCurrentUser();
  // Supabase has just checked the token's signature, so its claims can be read as they are.
  const claims = claimsOf(token);
  if (!claims) return "unauthenticated";
  // An AI assistant's token (docs/mcp/PLAN.md §4): it may only use /api/mcp, where the owner's
  // choices for that assistant apply. A phone's login never has this claim.
  return "client_id" in claims ? "client_not_allowed" : null;
}

const claimsSchema = z.record(z.string(), z.unknown());

function claimsOf(token: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(token.split(".")[1] ?? "", "base64url").toString();
    return claimsSchema.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return null;
  }
}

const BODY_MAX_BYTES = 1024 * 1024;

/** The request's body, or null when it is over the limit or the phone went away while sending. */
async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    // Counted as it arrives: Content-Length can be missing or wrong.
    for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
      bytes += piece.value.byteLength;
      if (bytes > BODY_MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(piece.value, { stream: true });
    }
  } catch {
    return null;
  }
  return text + decoder.decode();
}

/**
 * The request's JSON: {} when there is none, undefined (never a valid input) when it isn't JSON or
 * can't be read.
 */
async function readJson(request: Request): Promise<unknown> {
  const text = await readBody(request);
  if (text === null) return undefined;
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Whether the organization and brand the app named are the ones the website's code would open. */
async function isOpen(asked: { orgId?: string; brandId?: string }): Promise<boolean> {
  if (!asked.orgId && !asked.brandId) return true;
  try {
    const open = await openBrandIds();
    return (
      (!asked.orgId || asked.orgId === open.orgId) &&
      (!asked.brandId || asked.brandId === open.brandId)
    );
  } catch (error) {
    // Sent elsewhere (the beta page): nothing is open. Not a success, as the action never ran.
    const signal = nextSignal(error);
    if (signal && "redirect" in signal && !isLoginPath(signal.redirect)) return false;
    throw error;
  }
}

const actionErrorSchema = z.object({
  error: z.string().min(1),
  field: z.string().min(1).optional().catch(undefined),
});

/** The action's own words when it said no, and the form's field when it names one. */
function actionError(result: unknown): { message: string; field?: string } | null {
  const said = actionErrorSchema.safeParse(result).data;
  return said ? { message: said.error, ...(said.field && { field: said.field }) } : null;
}

function answerThrown(name: string, error: unknown): Response {
  const signal = nextSignal(error);
  if (signal && "redirect" in signal) {
    if (isLoginPath(signal.redirect)) return refuse("unauthenticated");
    return reply(200, { ok: true, data: null, next: toMobileRoute(signal.redirect) });
  }
  if (signal?.status === 404) return refuse("not_found");
  if (error instanceof BrandUnavailable) return refuse("brand_unavailable");
  // The action's name only: never the input, the token or the ids.
  Sentry.captureException(error, { extra: { action: name } });
  return refuse("server_error");
}
