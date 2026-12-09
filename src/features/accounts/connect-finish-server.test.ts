import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";

vi.mock("server-only", () => ({}));
const { finishEmail, hashFinishToken, makeFinishLink, peekFinishLink, redeemFinishLink } =
  await import("./connect-finish-server");

// A small in-memory connect_finish_links: just the calls the server half makes.
type Row = Record<string, string | null>;
function fakeDb() {
  const rows: Row[] = [];
  const query = (filters: ((r: Row) => boolean)[], update: Row | null) => {
    const q = {
      eq: (c: string, v: string) => (filters.push((r) => r[c] === v), q),
      is: (c: string, v: null) => (filters.push((r) => r[c] === v), q),
      gt: (c: string, v: string) => (filters.push((r) => (r[c] ?? "") > v), q),
      gte: (c: string, v: string) => (filters.push((r) => (r[c] ?? "") >= v), q),
      select: () => q,
      matched: () => rows.filter((r) => filters.every((f) => f(r))),
      maybeSingle: async () => {
        const hit = q.matched()[0] ?? null;
        if (hit && update) Object.assign(hit, update);
        return { data: hit ? { ...hit } : null, error: null };
      },
      then: (resolve: (v: { count: number; error: null }) => void) =>
        resolve({ count: q.matched().length, error: null }),
    };
    return q;
  };
  const db = {
    from: () => ({
      select: () => query([], null),
      update: (u: Row) => query([], u),
      insert: (r: Row) => {
        const row = { id: `link-${rows.length + 1}`, used_at: null, attempt_id: null, ...r };
        rows.push(row);
        return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
      },
    }),
  };
  return { db: db as unknown as ServiceClient, rows };
}

const now = new Date("2026-12-09T10:00:00Z");
const base = { tenantId: "t1", userId: "u1", platform: "instagram" as const, attemptId: null };

describe("finish links on the server", () => {
  it("hashes with SHA-256 and stores only the hash", async () => {
    const { db, rows } = fakeDb();
    const made = await makeFinishLink(db, { ...base, now });
    if (!made.ok) throw new Error("expected a link");
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashFinishToken(made.token)).toBe(createHash("sha256").update(made.token).digest("hex"));
    expect(rows[0]!.token_hash).toBe(hashFinishToken(made.token));
    expect(JSON.stringify(rows)).not.toContain(made.token);
    expect(rows[0]!.expires_at).toBe("2026-12-09T10:30:00.000Z");
  });

  it("refuses a fourth link in the hour", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < 3; i++) expect((await makeFinishLink(db, { ...base, now })).ok).toBe(true);
    expect(await makeFinishLink(db, { ...base, now })).toEqual({ ok: false, reason: "limit" });
    // An hour later it works again.
    const later = new Date(now.getTime() + 61 * 60_000);
    expect((await makeFinishLink(db, { ...base, now: later })).ok).toBe(true);
  });

  it("works once: a second use finds nothing", async () => {
    const { db } = fakeDb();
    const made = await makeFinishLink(db, { ...base, now });
    if (!made.ok) throw new Error("expected a link");
    expect(await peekFinishLink(db, made.token, now)).toMatchObject({ platform: "instagram" });
    const used = await redeemFinishLink(db, made.token, now);
    expect(used).toMatchObject({ tenantId: "t1", userId: "u1", platform: "instagram" });
    expect(await redeemFinishLink(db, made.token, now)).toBeNull();
    expect(await peekFinishLink(db, made.token, now)).toBeNull();
  });

  it("stops working after 30 minutes", async () => {
    const { db } = fakeDb();
    const made = await makeFinishLink(db, { ...base, now });
    if (!made.ok) throw new Error("expected a link");
    const late = new Date(now.getTime() + 30 * 60_000);
    expect(await peekFinishLink(db, made.token, late)).toBeNull();
    expect(await redeemFinishLink(db, made.token, late)).toBeNull();
  });

  it("refuses a malformed token unread", async () => {
    const { db } = fakeDb();
    expect(await redeemFinishLink(db, "short", now)).toBeNull();
    expect(await peekFinishLink(db, 42, now)).toBeNull();
  });

  it("emails the owner's own address with the button and the small line", () => {
    const email = finishEmail({
      to: "sam@harbourbean.ph",
      firstName: "Sam",
      business: "Harbour Bean Café",
      label: "Instagram",
      url: "https://app.test/connect/finish?t=abc",
      linkId: "link-1",
    });
    expect(email.to).toEqual(["sam@harbourbean.ph"]);
    expect(email.subject).toBe("Finish connecting Instagram");
    expect(email.idempotencyKey).toBe("connect-finish-link-1");
    expect(email.html).toContain("Finish on this computer");
    expect(email.html).toContain("Harbour Bean Café&#39;s Instagram");
    expect(email.html).toContain("The button works once, for 30 minutes.");
    expect(email.text).toContain("Finish on this computer: https://app.test/connect/finish?t=abc");
    expect(email.text).toContain("Didn't ask for this? Ignore it.");
  });
});
