import { hasSetupCard, platformOf } from "@/lib/social/platforms";

/**
 * Where an account's Reconnect goes (help-center check, 11 Dec). Zernio's hosted sign-in
 * (`connectAccount`) only takes OAuth platforms and X, so Bluesky, Telegram and LINE reconnect
 * through their setup card in Settings → Accounts, as on their Connect tile. A platform with
 * neither (Discord today) has no reconnect in Waggle.
 */
export type ReconnectTarget = { kind: "signin" } | { kind: "setup"; href: string } | { kind: "none" };

export function reconnectTarget(platform: string): ReconnectTarget {
  const p = platformOf(platform);
  if (!p) return { kind: "none" };
  if (p.connect === "oauth" || p.id === "twitter") return { kind: "signin" };
  if (hasSetupCard(p.id)) return { kind: "setup", href: `/settings/accounts?setup=${p.id}#setup` };
  return { kind: "none" };
}
