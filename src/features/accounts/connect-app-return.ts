// The way back to the phone app after a platform's sign-in (18 Dec). The app opens the sign-in in
// the phone's own sign-in window, where nobody is signed in to the website, so the return is one
// page that needs no login: /connect/done with app=1. It opens the app's own address, which the
// phone takes as the sign-in's end. Pure: no I/O.

import { z } from "zod";
import { isPlatformId } from "@/lib/social/platforms";
import { isIntegrationKind } from "@/lib/social/types";
import { withParams } from "./connect-return";

/** Where a connect started in the app comes back to. */
export const appReturnHref = (platform: string): string =>
  withParams("/connect/done", { app: "1", platform });

const APP_ADDRESS = "waggle://connect/done";
/** An error as the app hears of it, and says it back (accounts.traceConnectReturn). */
export const connectErrorSchema = z.string().regex(/^[a-z0-9_]{1,60}$/);
/** Not a failure: an earlier request already finished the connection. */
const ALREADY_DONE = "code_already_redeemed";

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The app's address for a return: the platform and the error's code, nothing else. Other apps can
 * see this address, so ids, tokens and the platform's own words stay out of it.
 */
export function appReturnLink(params: Params): string {
  const platform = first(params.platform) ?? "";
  const error = first(params.error);
  const query = new URLSearchParams();
  if (isPlatformId(platform) || isIntegrationKind(platform)) query.set("platform", platform);
  if (error && error !== ALREADY_DONE) {
    query.set("error", connectErrorSchema.safeParse(error).data ?? "unknown");
  }
  return query.size ? `${APP_ADDRESS}?${query}` : APP_ADDRESS;
}
