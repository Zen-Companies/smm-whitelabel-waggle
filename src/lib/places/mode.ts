export type PlacesMode = "live" | "mock" | "off";

/**
 * PLACES_MODE: "mock" (no Google calls; default under Vitest; refused in production) or "live".
 * Unset: live when GOOGLE_PLACES_API_KEY is set, otherwise off (the Google part is skipped).
 * "live" without a key is off too.
 */
export function resolvePlacesMode(env: Record<string, string | undefined>): PlacesMode {
  const raw = env.PLACES_MODE?.trim().toLowerCase();
  if (raw && raw !== "mock" && raw !== "live") {
    throw new Error(`PLACES_MODE must be "mock" or "live", got "${raw}"`);
  }
  const mode = raw || (env.VITEST ? "mock" : "live");
  if (mode === "mock") {
    if (env.VERCEL_ENV === "production") {
      throw new Error("PLACES_MODE=mock is not allowed in production");
    }
    return "mock";
  }
  return env.GOOGLE_PLACES_API_KEY?.trim() ? "live" : "off";
}
