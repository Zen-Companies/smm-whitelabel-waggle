import { describe, expect, it, vi } from "vitest";
import {
  createRoamClient,
  roamClientFromEnv,
  ROAM_CHAT_POST_URL,
  ROAM_POST_TIMEOUT_MS,
} from "./client";

describe("createRoamClient", () => {
  it("posts one JSON request with the bearer key and the brief's body", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const client = createRoamClient({ apiKey: "key1", fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.post({ userIds: ["a", "b"] }, "hi", "k1");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ROAM_CHAT_POST_URL);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer key1");
    expect(JSON.parse(init.body as string)).toEqual({
      userIds: ["a", "b"],
      text: "hi",
      markdown: true,
      idempotencyKey: "k1",
    });
  });

  it("sends chatId when that is the target", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createRoamClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.post({ chatId: "C-1" }, "hi", "k2");
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toMatchObject({ chatId: "C-1" });
  });

  it("rejects on a 500 with the status but never the text", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 500 }));
    const client = createRoamClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    const err = await client.post({ userIds: ["a"] }, "secret customer text", "k1").catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("500");
    expect((err as Error).message).not.toContain("secret customer text");
  });

  it("rejects a target with neither or both destinations", async () => {
    const fetchImpl = vi.fn();
    const client = createRoamClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(client.post({}, "x", "k")).rejects.toThrow();
    await expect(client.post({ chatId: "c", userIds: ["a"] }, "x", "k")).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("roamClientFromEnv", () => {
  it("is null without a key or with the flag off", () => {
    expect(roamClientFromEnv({ FUNNEL_ALERTS: "on" })).toBeNull();
    expect(roamClientFromEnv({ ROAM_API_KEY: "x" })).toBeNull();
  });
  it("each post times out after 8 s, inside the minute job", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchImpl);
    try {
      await roamClientFromEnv({ FUNNEL_ALERTS: "on", ROAM_API_KEY: "x" })!.post(
        { userIds: ["a"] },
        "hi",
        "k",
      );
      expect(ROAM_POST_TIMEOUT_MS).toBe(8_000);
      expect(timeout).toHaveBeenCalledWith(8_000);
    } finally {
      vi.unstubAllGlobals();
      timeout.mockRestore();
    }
  });
  it("returns a client with both", () => {
    expect(
      roamClientFromEnv({ FUNNEL_ALERTS: "on", ROAM_API_KEY: "x" }),
    ).not.toBeNull();
  });
});
