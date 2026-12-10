import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { markOnboardingDone, onboardingGate, reopensOnboarding } from "@/lib/setup/onboarding";
import { serviceClient } from "./helpers";

// Only 3 things end onboarding (owner, 10 Dec), against local Supabase: Finish later and Go to my
// home are stored with their own values and audited, once; until then the gate sends any app page
// back to setup; a pick on setup's choice after a way out reopens it.
const db = serviceClient();
const tenantIds: string[] = [];

async function newBusiness(): Promise<string> {
  const id = randomUUID();
  const { error } = await db.from("tenants").insert({ id, name: "Onboarding exits test" });
  if (error) throw new Error(error.message);
  tenantIds.push(id);
  return id;
}

async function doneOf(tenantId: string) {
  const { data } = await db
    .from("tenants")
    .select("onboarding_done_at, onboarding_done_how")
    .eq("id", tenantId)
    .single();
  return data;
}

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
});

describe("the ways out of onboarding", () => {
  it("Finish later marks the business done, audited, once", async () => {
    const tenantId = await newBusiness();
    const gateBefore = onboardingGate({ enabled: true, done: false, path: "/today" });
    expect(gateBefore).toEqual({ kind: "resume", to: "/setup" });

    expect(await markOnboardingDone(db, { tenantId, how: "finish_later", userId: null })).toBe(
      true,
    );
    // A second way out changes nothing (the first one is kept).
    expect(await markOnboardingDone(db, { tenantId, how: "go_home", userId: null })).toBe(false);
    const row = await doneOf(tenantId);
    expect(row?.onboarding_done_how).toBe("finish_later");
    expect(
      onboardingGate({ enabled: true, done: !!row?.onboarding_done_at, path: "/today" }),
    ).toEqual({ kind: "open" });
    const { data: audit } = await db
      .from("audit_log")
      .select("action, details")
      .eq("tenant_id", tenantId)
      .eq("action", "onboarding_done");
    expect(audit).toEqual([{ action: "onboarding_done", details: { how: "finish_later" } }]);
  });

  it("Go to my home is stored as its own value, and a pick afterwards reopens onboarding", async () => {
    const tenantId = await newBusiness();
    await markOnboardingDone(db, { tenantId, how: "go_home", userId: null });
    const row = await doneOf(tenantId);
    expect(row?.onboarding_done_how).toBe("go_home");
    expect(reopensOnboarding(row?.onboarding_done_how)).toBe(true);
  });

  it("the first win stays done", async () => {
    const tenantId = await newBusiness();
    await markOnboardingDone(db, { tenantId, how: "first_win", userId: null });
    expect(reopensOnboarding((await doneOf(tenantId))?.onboarding_done_how)).toBe(false);
  });

  it("finishing setup ends onboarding as setup_done, and a later pick keeps it done", async () => {
    const tenantId = await newBusiness();
    expect(await markOnboardingDone(db, { tenantId, how: "setup_done", userId: null })).toBe(true);
    const row = await doneOf(tenantId);
    expect(row?.onboarding_done_how).toBe("setup_done");
    expect(
      onboardingGate({ enabled: true, done: !!row?.onboarding_done_at, path: "/today" }),
    ).toEqual({ kind: "open" });
    expect(reopensOnboarding(row?.onboarding_done_how)).toBe(false);
  });

  it("the database refuses any other way of ending it", async () => {
    const tenantId = await newBusiness();
    const { error } = await db
      .from("tenants")
      .update({ onboarding_done_at: new Date().toISOString(), onboarding_done_how: "visited" })
      .eq("id", tenantId);
    expect(error?.code).toBe("23514");
  });
});
