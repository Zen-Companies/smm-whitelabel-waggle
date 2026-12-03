import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendDailySummary } from "@/features/funnel-watch/summary";
import type { FunnelSweepDeps } from "@/features/funnel-watch";
import type { Json } from "@/lib/supabase/database.types";
import type { RoamClient } from "@/lib/roam";
import { serviceClient } from "./helpers";

// Funnel drop-off alerts (4 Dec): Jason's daily summary against the real tables, with a fake Roam.
const db = serviceClient();
const JASON = "U-jason";
let saved: { key: string; value: Json }[] = [];

function fakeRoam() {
  const calls: { userIds: string[] | undefined; text: string; key: string }[] = [];
  const client: RoamClient = {
    async post(target, text, key) {
      calls.push({ userIds: target.userIds, text, key });
    },
  };
  return { client, calls };
}

const deps = (roam: RoamClient | null, now: Date): FunnelSweepDeps & { jasonUserId: string } => ({
  db,
  roam,
  target: { userIds: ["U-team"] },
  appUrl: "https://app.test",
  now,
  shouldContinue: () => true,
  jasonUserId: JASON,
});

beforeAll(async () => {
  const { data } = await db.from("funnel_watch_state").select("key, value").eq("key", "summary_day");
  saved = data ?? [];
  await db.from("funnel_watch_state").delete().eq("key", "summary_day");
});

afterAll(async () => {
  await db.from("funnel_watch_state").delete().eq("key", "summary_day");
  if (saved.length) await db.from("funnel_watch_state").insert(saved);
});

describe("sendDailySummary", () => {
  it("posts once to Jason per New York day", async () => {
    const { client, calls } = fakeRoam();
    const nine = new Date("2026-12-03T14:00:00Z");

    expect(await sendDailySummary(deps(client, new Date("2026-12-03T13:59:00Z")))).toBe("not_due");
    expect(await sendDailySummary(deps(client, nine))).toBe("sent");
    expect(await sendDailySummary(deps(client, new Date(nine.getTime() + 60_000)))).toBe("not_due");

    expect(calls).toHaveLength(1);
    expect(calls[0].userIds).toEqual([JASON]);
    expect(calls[0].key).toBe("summary:2026-12-03");
    expect(calls[0].text).toMatch(/^Waggle yesterday \(2 Dec\)\nSign-ups \d+ · connected/);

    const { data } = await db.from("funnel_watch_state").select("value").eq("key", "summary_day").single();
    expect(data?.value).toEqual({ day: "2026-12-03" });
  });

  it("does nothing when alerts are off", async () => {
    expect(await sendDailySummary(deps(null, new Date("2026-12-04T14:00:00Z")))).toBe("off");
  });
});
