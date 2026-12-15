import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const captureMessage = vi.fn();
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage }));
const writeAudit = vi.fn();
vi.mock("@/lib/audit", () => ({ writeAudit }));
vi.mock("@/features/knowledge-base", () => ({
  embedEntry: vi.fn(async () => "embedded"),
  pendingGoogleFacts: () => [],
}));
const { replaceDemoFacts, flagHeavyUse } = await import("./try-first-store");

function fakeDb(count = 0, upserted: unknown[] = [{ id: "j1" }]) {
  const ops: string[] = [];
  const db = {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const pass = () => chain;
      for (const m of ["gte", "limit"]) chain[m] = pass;
      chain.select = () => {
        ops.push(`select ${table}`);
        return chain;
      };
      chain.eq = (k: string, v: unknown) => {
        ops.push(`eq ${k} ${String(v)}`);
        return chain;
      };
      chain.in = (k: string) => {
        ops.push(`in ${k}`);
        return chain;
      };
      chain.delete = () => {
        ops.push(`delete ${table}`);
        return chain;
      };
      chain.insert = (rows: unknown[]) => {
        ops.push(`insert ${table} ${rows.length}`);
        return chain;
      };
      chain.upsert = () => {
        ops.push(`upsert ${table}`);
        return chain;
      };
      chain.then = (r: (v: unknown) => unknown) =>
        r({
          data:
            table === "journey_steps" ? upserted : [{ id: "k1", title: "Prices", content: "$45" }],
          count,
          error: null,
        });
      return chain;
    },
  };
  return { db: db as never, ops };
}

describe("replaceDemoFacts", () => {
  it("inserts the new facts first, then deletes only the earlier ones still to check (review fixes 2, 3)", async () => {
    const { db, ops } = fakeDb();
    await replaceDemoFacts(
      { db, llm: {} as never },
      { tenantId: "t1", userId: "u1", via: "sentence" },
      [{ title: "Prices", content: "$45", kind: "price" }],
    );
    const at = (op: string) => ops.indexOf(op);
    // The earlier facts are picked only while still "to check": a confirmed one stays.
    expect(ops).toContain("eq needs_check true");
    expect(at("insert kb_entries 1")).toBeGreaterThan(-1);
    expect(at("delete kb_entries")).toBeGreaterThan(at("insert kb_entries 1"));
    expect(ops).toContain("in id");
    expect(writeAudit).toHaveBeenCalledWith(db, {
      tenantId: "t1",
      action: "try_first_facts_saved",
      actor: "u1",
      details: { count: 1, deleted: 1, via: "sentence" },
    });
  });
});

describe("flagHeavyUse (review fix 4)", () => {
  it("counts the business's Try it first AI calls (practice) in the last day", async () => {
    const { db, ops } = fakeDb(5);
    await flagHeavyUse(db, { tenantId: "t1", userId: "u1" });
    expect(ops).toContain("select ai_usage");
    expect(ops).toContain("eq source practice");
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it("past the threshold: one note a day, decided by the day's journey key, not an exact count", async () => {
    captureMessage.mockClear();
    await flagHeavyUse(fakeDb(30).db, { tenantId: "t1", userId: "u1" });
    expect(captureMessage).not.toHaveBeenCalled();
    // Two answers at once can both count 32: the first to write the day's key notes it.
    await flagHeavyUse(fakeDb(32).db, { tenantId: "t1", userId: "u1" });
    await flagHeavyUse(fakeDb(32, []).db, { tenantId: "t1", userId: "u1" });
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0]![1]).toMatchObject({
      extra: { userId: "u1", tenantId: "t1", demoCallsToday: 32 },
    });
  });
});
