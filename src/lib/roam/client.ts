// Roam (ro.am) client: posts team alerts as the app's bot. Only chat.post is used.
// Checked against developer.ro.am (quickstart-notification-bot, api/chat-post) on 3 Dec:
// POST https://api.ro.am/v1/chat.post, Bearer token, exactly one of chatId / groupId / userIds,
// `text` in markdown. `idempotencyKey` is not in the public docs; Roam may ignore it.

export const ROAM_CHAT_POST_URL = "https://api.ro.am/v1/chat.post";

/**
 * One chat.post never takes longer than this: alerts run inside the minute job, after the
 * owner-facing steps, and a slow or hung Roam must not push the run past its 60 s.
 */
export const ROAM_POST_TIMEOUT_MS = 8_000;

export interface RoamTarget {
  chatId?: string;
  userIds?: string[];
}

export interface RoamClient {
  post(target: RoamTarget, text: string, idempotencyKey: string): Promise<void>;
}

export function createRoamClient(opts: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): RoamClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? ROAM_POST_TIMEOUT_MS;
  return {
    async post(target, text, idempotencyKey) {
      const hasChat = Boolean(target.chatId);
      const hasUsers = Boolean(target.userIds && target.userIds.length > 0);
      if (hasChat === hasUsers) {
        throw new Error("Roam post needs exactly one of chatId or userIds");
      }
      const body = {
        ...(hasChat ? { chatId: target.chatId } : { userIds: target.userIds }),
        text,
        markdown: true,
        idempotencyKey,
      };
      const res = await fetchImpl(ROAM_CHAT_POST_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      // Never put the message text (or Roam's echo of it) in the error.
      if (!res.ok) throw new Error(`Roam chat.post failed: HTTP ${res.status}`);
    },
  };
}

/** A client only when the alerts flag is on and a key is set, else null. */
export function roamClientFromEnv(env: Record<string, string | undefined> = process.env): RoamClient | null {
  const apiKey = env.ROAM_API_KEY?.trim();
  if (env.FUNNEL_ALERTS !== "on" || !apiKey) return null;
  return createRoamClient({ apiKey, timeoutMs: ROAM_POST_TIMEOUT_MS });
}
