import { describe, expect, it } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";
import { hideClaimedIfIgnored, hideIfIgnoredPerson, isSenderIgnored } from "./ignored-store";

// A tiny stand-in for the service client: inbox_senders answers with `ignoredAt`, the
// transition RPC records its call, and drafts updates are recorded.
function fakeDb(opts: { ignoredAt: string | null; senderKey?: string | null; applied?: boolean }) {
  const calls: { table?: string; rpc?: string; args?: unknown; update?: unknown }[] = [];
  const chain = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      update: (v: unknown) => {
        calls.push({ table, update: v });
        return q;
      },
      maybeSingle: async () => {
        calls.push({ table });
        if (table === "inbox_senders")
          return { data: opts.ignoredAt ? { ignored_at: opts.ignoredAt } : null, error: null };
        if (table === "inbound_items")
          return { data: { sender_key: opts.senderKey ?? null }, error: null };
        return { data: null, error: null };
      },
      then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
    };
    return q;
  };
  const db = {
    from: (table: string) => chain(table),
    rpc: async (name: string, args: unknown) => {
      calls.push({ rpc: name, args });
      return { data: opts.applied ?? true, error: null };
    },
  } as unknown as ServiceClient;
  return { db, calls };
}

const base = { tenantId: "t", socialAccountId: "a", itemId: "i" };

describe("ignore a person at arrival (9 Dec)", () => {
  it("an ignored person's message goes straight to Hidden, through the status machine", async () => {
    const { db, calls } = fakeDb({ ignoredAt: "2026-12-09T10:00:00Z" });
    expect(await hideIfIgnoredPerson(db, { ...base, senderKey: "9876" })).toBe(true);
    const rpc = calls.find((c) => c.rpc);
    expect(rpc).toMatchObject({
      rpc: "transition_item",
      args: { p_item_id: "i", p_from: "new", p_to: "ignored", p_reason: "ignored_person" },
    });
    // Arriving as new, it has no draft to drop.
    expect(calls.some((c) => c.table === "drafts")).toBe(false);
  });

  it("anyone else's is left for Waggle to read", async () => {
    const { db, calls } = fakeDb({ ignoredAt: null });
    expect(await hideIfIgnoredPerson(db, { ...base, senderKey: "9876" })).toBe(false);
    expect(calls.some((c) => c.rpc)).toBe(false);
  });

  it("no key (a review, a call): nothing to look up", async () => {
    const { db, calls } = fakeDb({ ignoredAt: "2026-12-09T10:00:00Z" });
    expect(await isSenderIgnored(db, { ...base, senderKey: null })).toBe(false);
    expect(calls).toEqual([]);
  });

  it("the job runner's check drops a draft written before it", async () => {
    const { db, calls } = fakeDb({ ignoredAt: "2026-12-09T10:00:00Z", senderKey: "9876" });
    expect(
      await hideClaimedIfIgnored(db, {
        id: "i",
        tenantId: "t",
        socialAccountId: "a",
        kind: "dm",
        status: "drafted",
      }),
    ).toBe(true);
    expect(calls.find((c) => c.rpc)).toMatchObject({ args: { p_from: "drafted" } });
    expect(calls.find((c) => c.table === "drafts" && c.update)).toMatchObject({
      update: { status: "rejected" },
    });
  });

  it("the job runner never checks reviews or calls", async () => {
    const { db, calls } = fakeDb({ ignoredAt: "2026-12-09T10:00:00Z", senderKey: "x" });
    expect(
      await hideClaimedIfIgnored(db, {
        id: "i",
        tenantId: "t",
        socialAccountId: "a",
        kind: "review",
        status: "new",
      }),
    ).toBe(false);
    expect(calls).toEqual([]);
  });
});
