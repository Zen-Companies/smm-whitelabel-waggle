import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { confirmEmailToken } = await import("@/features/tenants/email-confirm");
import { createConfirmOpenLink } from "@/lib/email/confirmations";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Onboarding fix 1 (4 Dec): a confirm-and-open link confirms the address it went to, until it
// expires; the sign-up link keeps working alongside it.
const db = serviceClient();
const email = uniqueEmail();
let userId: string;
const now = new Date();
const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({ email, password: "password123" });
  userId = data.user!.id;
});

afterAll(async () => {
  await db.auth.admin.deleteUser(userId);
});

async function pending() {
  await db.from("email_confirmations").upsert({
    user_id: userId,
    email,
    token_hash: `signup-${Math.random()}`,
    sent_at: now.toISOString(),
    confirmed_at: null,
  });
}
const link = (over: { email?: string; next?: string } = {}) =>
  createConfirmOpenLink(db, {
    userId,
    email: over.email ?? email,
    next: over.next ?? "/setup/first-post",
    appUrl: "https://app.test",
    now,
  });
const confirmedAt = async () =>
  (await db.from("email_confirmations").select("confirmed_at").eq("user_id", userId).single()).data!
    .confirmed_at;

describe("confirm-and-open links", () => {
  it("confirms, then says already; two links both work", async () => {
    await pending();
    const a = await link();
    const b = await link();
    expect(a).toContain("next=%2Fsetup%2Ffirst-post");
    expect(await confirmEmailToken(db, tokenOf(a), now)).toBe("confirmed");
    expect(await confirmedAt()).not.toBeNull();
    expect(await confirmEmailToken(db, tokenOf(b), now)).toBe("already");
  });
  it("expires", async () => {
    await pending();
    const a = await link();
    const later = new Date(now.getTime() + 15 * 24 * 60 * 60_000);
    expect(await confirmEmailToken(db, tokenOf(a), later)).toBe("invalid");
    expect(await confirmedAt()).toBeNull();
  });
  it("never confirms a changed address", async () => {
    await pending();
    const a = await link({ email: "old@test.local" });
    expect(await confirmEmailToken(db, tokenOf(a), now)).toBe("invalid");
    expect(await confirmedAt()).toBeNull();
  });
  it("an unknown token is invalid", async () => {
    expect(await confirmEmailToken(db, "nope", now)).toBe("invalid");
  });
});
