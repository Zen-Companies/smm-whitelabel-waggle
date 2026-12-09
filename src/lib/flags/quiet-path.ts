import "server-only";

/**
 * Quiet accounts (board approved 4 Dec): "Your page is quiet" replaces "What you missed" for
 * quiet and new pages only when QUIET_PATH_ENABLED is "true" (or "1") on the server. Off by
 * default: the questions, the post count and the saved answers still run, the screens are today's.
 */
export function quietPathEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.QUIET_PATH_ENABLED?.trim().toLowerCase();
  return v === "true" || v === "1";
}
