import "server-only";
import { cookies } from "next/headers";
import { CONNECT_CLIENT_COOKIE, clientDetails, parseClientPayload } from "./connect-device";
import { originScreen } from "./connect-insight";
import type { StartDetails } from "./connect-trace-store";

/**
 * More detail at a connect's start (owner's request, 8 Dec): the device (user agent plus the
 * browser's payload, sent with the tap in a short-lived cookie, read once and cleared here), the
 * screen it started from, whether it's the business's first account, and whether Zernio's
 * welcome screen was asked for. Never stops a connect: anything off is left out.
 */
export async function connectStartDetails(input: {
  userAgent: string | null;
  origin: string | null;
  firstAccount: boolean | null;
  welcomeScreen: boolean | null;
}): Promise<StartDetails> {
  let payload = null;
  try {
    const jar = await cookies();
    payload = parseClientPayload(jar.get(CONNECT_CLIENT_COOKIE)?.value);
    if (jar.has(CONNECT_CLIENT_COOKIE)) jar.delete(CONNECT_CLIENT_COOKIE);
  } catch {
    // not in a Server Action (cookies read-only): the payload is just missing
  }
  return {
    client: clientDetails(input.userAgent, payload),
    originScreen: originScreen(input.origin),
    firstAccount: input.firstAccount,
    msOnScreen: payload?.ms ?? null,
    welcomeScreen: input.welcomeScreen,
  };
}
