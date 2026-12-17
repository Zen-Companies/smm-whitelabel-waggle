import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { mobileContext } from "@/lib/mobile/context";
import type { Database } from "./database.types";

const MOBILE_SESSION = "mobile-session";

/**
 * The phone app's client: its token as a session held in memory for this client only, so queries,
 * getUser(), updateUser() and signOut() all send it and Supabase checks it each time. The expiry
 * here is never reached on purpose: Supabase refuses an expired token, and only the app can
 * refresh it.
 *
 * Two differences from the website, where the cookies carry a change on to the next client:
 * - A method that makes a session (signInWithPassword, signUp, verifyOtp, exchangeCodeForSession)
 *   keeps it in this one client. The next createServerSupabase() is the phone's token again and
 *   the app never gets the new session, so the app signs in with Supabase itself.
 * - After signOut() the next client still sends the old token. getUser() refuses it, but a query
 *   made without getUser() first is allowed until the token expires.
 */
function createMobileSupabase(url: string, anonKey: string, token: string) {
  const session = { access_token: token, refresh_token: "", expires_at: Number.MAX_SAFE_INTEGER };
  const store = new Map([[MOBILE_SESSION, JSON.stringify(session)]]);
  return createClient<Database>(url, anonKey, {
    auth: {
      storageKey: MOBILE_SESSION,
      storage: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => void store.set(key, value),
        removeItem: (key) => void store.delete(key),
      },
      autoRefreshToken: false,
      detectSessionInUrl: false,
      skipAutoInitialize: true,
    },
  });
}

/**
 * The signed-in user's client: RLS applies. Use in Server Components, Actions and Routes. The
 * login is the browser's cookie session, or the phone app's token inside runAsMobile.
 */
export async function createServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set");
  }
  const mobile = mobileContext();
  if (mobile) return createMobileSupabase(url, anonKey, mobile.token);
  // Request-time only: the client reads the clock (session expiry), which Cache Components
  // refuses during prerendering.
  await connection();
  const cookieStore = await cookies();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components can't set cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Supabase Auth said no to the token, rather than being busy or away. */
const isRefusal = (status = 0) => status >= 400 && status < 500 && status !== 429;

/**
 * The verified signed-in user (checked with Supabase Auth, not just the cookie), or /login. For
 * the phone app, asked once per request, and an Auth that can't answer is an error: "/login" would
 * sign the app out.
 */
export async function getCurrentUser(): Promise<User> {
  const mobile = mobileContext();
  if (mobile?.user) return mobile.user;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (mobile && error && !isRefusal(error.status)) throw error;
  if (!data.user) redirect("/login");
  if (mobile) mobile.user = data.user;
  return data.user;
}
