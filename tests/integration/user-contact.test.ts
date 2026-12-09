import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { saveUserPhone, loadUserPhone } = await import("@/features/account/phone-store");
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Mobile number at sign-up (approved 2 Dec): saved, proof kept, HighLevel queued, own row only.
const db = serviceClient();
const email = uniqueEmail();
let userId: string;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({ email, password: "password123" });
  userId = data.user!.id;
});

afterAll(async () => {
  await db.from("crm_events").delete().eq("user_id", userId);
  await db.auth.admin.deleteUser(userId);
});

describe("user_contact", () => {
  it("saves the number and consent, keeps the proof, queues phone_saved; unchanged does nothing", async () => {
    const save = (smsConsent: boolean) =>
      saveUserPhone(db, {
        userId,
        orgId: null,
        phone: "+15552018890",
        country: "US",
        smsConsent,
        source: "signup",
      });
    expect(await save(false)).toEqual({ changed: true });
    expect(await save(false)).toEqual({ changed: false });
    expect(await save(true)).toEqual({ changed: true });

    const row = await loadUserPhone(db, userId);
    expect(row).toMatchObject({
      phone: "+15552018890",
      smsConsent: true,
      smsConsentSource: "signup",
    });
    expect(row?.smsConsentAt).not.toBeNull();

    const { data: proof } = await db
      .from("user_contact_changes")
      .select("sms_consent, consent_version, consent_text")
      .eq("user_id", userId)
      .order("at");
    expect(proof?.map((p) => p.sms_consent)).toEqual([false, true]);
    expect(proof?.[1]?.consent_text).toContain("Reply STOP to opt out");

    const { data: events } = await db
      .from("crm_events")
      .select("event, details")
      .eq("user_id", userId)
      .eq("event", "phone_saved")
      .order("created_at");
    expect(events).toHaveLength(2);
    expect(events?.[1]?.details).toMatchObject({ consent_changed: true });
  });

  it("a signed-in person reads only their own number and can't write it", async () => {
    const client = anonClient();
    await client.auth.signInWithPassword({ email, password: "password123" });
    const { data } = await client.from("user_contact").select("phone");
    expect(data).toEqual([{ phone: "+15552018890" }]);
    const { error } = await client
      .from("user_contact")
      .update({ sms_consent: false })
      .eq("user_id", userId)
      .select();
    const { data: still } = await db
      .from("user_contact")
      .select("sms_consent")
      .eq("user_id", userId)
      .single();
    expect(error !== null || still?.sms_consent === true).toBe(true);
    const { data: proof } = await client.from("user_contact_changes").select("id");
    expect(proof ?? []).toHaveLength(0);
  });
});
