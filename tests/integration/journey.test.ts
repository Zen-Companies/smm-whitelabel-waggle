import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordJourney, recordScreen } from "@/lib/journey";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// P0 D2 (launch plan, 1 Dec): steps before a business exists are kept, once-steps once, and
// nobody reads them through the Data API.
const db = serviceClient();
let userId: string;
const email = uniqueEmail();

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({ email, password: "password123" });
  userId = data.user!.id;
});

afterAll(async () => {
  await db.auth.admin.deleteUser(userId);
});

describe("journey_steps", () => {
  it("records a step for someone with no business, and a screen's first view only once", async () => {
    await recordJourney(db, {
      userId,
      step: "checkout_opened",
      details: { plan: "solo" },
    });
    await recordScreen(db, { userId, screen: "plan_before_card" });
    await recordScreen(db, { userId, screen: "plan_before_card" });
    await recordScreen(db, { userId, screen: "setup", part: "connect" });

    const { data } = await db
      .from("journey_steps")
      .select("step, details, tenant_id")
      .eq("user_id", userId)
      .order("at");
    expect(data).toHaveLength(3);
    expect(data!.map((r) => r.step)).toEqual(["checkout_opened", "screen_viewed", "screen_viewed"]);
    expect(data![0]).toMatchObject({ details: { plan: "solo" }, tenant_id: null });
    expect(data![2].details).toEqual({ screen: "setup", part: "connect" });
  });

  it("a signed-in person can't read or write the table", async () => {
    const client = anonClient();
    await client.auth.signInWithPassword({ email, password: "password123" });
    const { data } = await client.from("journey_steps").select("id").eq("user_id", userId);
    expect(data ?? []).toHaveLength(0);
    const { error } = await client
      .from("journey_steps")
      .insert({ user_id: userId, step: "signup_done" });
    expect(error).not.toBeNull();
  });
});
