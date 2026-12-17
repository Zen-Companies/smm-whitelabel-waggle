// Where the website would send the browser, as the phone app's screen. Pure.

export interface MobileRoute {
  route: string;
  params: Record<string, string>;
}

const ROUTES = new Map([
  ["/setup", "onboarding/setup"],
  ["/connect", "connect"],
  ["/connect/try", "onboarding/day"],
  ["/phone", "phone"],
  ["/today", "tabs/today"],
  ["/inbox", "tabs/inbox"],
  ["/contacts", "tabs/contacts"],
  ["/teach", "tabs/teach"],
  ["/teach/business-info", "tabs/teach"],
  ["/more", "tabs/more"],
  ["/plan", "plan-needed"],
  ["/checkout", "plan-needed"],
  ["/brands/closed", "brand-closed"],
]);

/** Stands in for the app's own address, so a path and another site's address read differently. */
const SELF = "http://waggle.invalid";

/** The address, and whether it is the app's own. Null when it can't be read. */
function read(path: string): { url: URL; own: boolean } | null {
  const url = URL.parse(path, SELF);
  if (!url) return null;
  const app = URL.parse(process.env.APP_URL ?? "");
  return { url, own: url.origin === SELF || (app !== null && url.origin === app.origin) };
}

const placeOf = (url: URL) => url.pathname.replace(/(?<=.)\/$/, "");

/**
 * The app's screen for a path or address the website redirects to. Anything without a screen, or
 * on another site, is "unknown" with the path only: another site's query can hold secrets.
 */
export function toMobileRoute(path: string): MobileRoute {
  const address = read(path);
  if (!address) return { route: "unknown", params: { path: path.split(/[?#]/)[0] } };
  const place = placeOf(address.url);
  const step = /^\/setup\/([a-z0-9-]+)$/.exec(place)?.[1];
  const route = step ? `onboarding/${step}` : ROUTES.get(place);
  if (!address.own || !route) return { route: "unknown", params: { path: place } };
  return { route, params: Object.fromEntries(address.url.searchParams) };
}

/** The website's sign-in page: for the app, "this login no longer works". */
export function isLoginPath(path: string): boolean {
  const address = read(path);
  return !!address?.own && placeOf(address.url) === "/login";
}
