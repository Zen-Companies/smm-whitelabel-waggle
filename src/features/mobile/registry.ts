import "server-only";
import type { MobileAction } from "./action";
import { appEntries } from "./entries/app";
import { authEntries } from "./entries/auth";
import { connectEntries } from "./entries/connect";
import { dayEntries } from "./entries/day";
import { inboxEntries } from "./entries/inbox";
import { setupEntries } from "./entries/setup";
import { setupScreenEntries } from "./entries/setup-screens";
import { sharedEntries } from "./entries/shared";
import { todayEntries } from "./entries/today";

/** Apart only so a test can say when two areas use the same name: the later one would win. */
export const areas = [
  appEntries,
  authEntries,
  connectEntries,
  dayEntries,
  inboxEntries,
  setupEntries,
  setupScreenEntries,
  sharedEntries,
  todayEntries,
];

/**
 * Every action the phone app can call, by name (`<feature>.<function>`). Nothing else can be
 * reached.
 *
 * Never add an action that makes a session (signIn, signUpAndJoin, openFinishLink and the like):
 * the new session would be lost here, so the app signs in with Supabase itself. Sign-up is the one
 * exception, for that reason.
 * Never signOut or signOutEverywhere as they are: they end at /login, which answers 401 here.
 * Never one that starts a checkout or a paid month, or takes a key or password of another service.
 * An action that reads cookies() or headers() itself must be checked first: they aren't the app's.
 */
export const registry = {
  ...appEntries,
  ...authEntries,
  ...connectEntries,
  ...dayEntries,
  ...inboxEntries,
  ...setupEntries,
  ...setupScreenEntries,
  ...sharedEntries,
  ...todayEntries,
} satisfies Record<string, MobileAction>;
