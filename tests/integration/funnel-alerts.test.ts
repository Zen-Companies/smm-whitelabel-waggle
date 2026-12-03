import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Funnel drop-off alerts (4 Dec): the outbox keeps one alert per subject, and nobody reads the
// outbox or the watcher's state through the Data API.
const db = serviceClient();
const email = uniqueEmail();
const subjectKey = `never_connected:${crypto.randomUUID()}`;
const stateKey = `it-${crypto.randomUUID()}`;
let userId: string;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({ email, password: "password123" });
  userId = data.user!.id;
});

afterAll(async () => {
  await db.from("funnel_alerts").delete().eq("subject_key", subjectKey);
  await db.from("funnel_watch_state").delete().eq("key", stateKey);
  await db.auth.admin.deleteUser(userId);
});

describe("funnel_alerts", () => {
  it("refuses a second alert with the same subject key", async () => {
    const first = await db
      .from("funnel_alerts")
      .insert({ kind: "never_connected", subject_key: subjectKey, user_id: userId });
    expect(first.error).toBeNull();
    const second = await db
      .from("funnel_alerts")
      .insert({ kind: "never_connected", subject_key: subjectKey, user_id: userId });
    expect(second.error).not.toBeNull();
    const { data } = await db.from("funnel_alerts").select("status").eq("subject_key", subjectKey);
    expect(data).toEqual([{ status: "queued" }]);
  });

  it("only knows queued, sent, rolled_up and failed as a status", async () => {
    const { error } = await db
      .from("funnel_alerts")
      .update({ status: "bogus" })
      .eq("subject_key", subjectKey);
    expect(error).not.toBeNull();
  });

  it("a signed-in person can't read either table", async () => {
    await db.from("funnel_watch_state").insert({ key: stateKey, value: { at: "now" } });
    const client = anonClient();
    await client.auth.signInWithPassword({ email, password: "password123" });
    const alerts = await client.from("funnel_alerts").select("id");
    expect(alerts.error !== null || (alerts.data ?? []).length === 0).toBe(true);
    const state = await client.from("funnel_watch_state").select("key");
    expect(state.error !== null || (state.data ?? []).length === 0).toBe(true);
  });
});
