import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const captureMessage = vi.fn();
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage }));
vi.mock("@/features/knowledge-base", () => ({
  embedEntry: vi.fn(async () => "embedded"),
  pendingGoogleFacts: () => [],
}));
const { replaceDemoFacts, flagHeavyUse } = await import("./try-first-store");

function fakeDb(count = 0) {
  const ops: string[] = [];
  const db = {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const pass = () => chain;
      for (const m of ["select", "eq", "gte", "limit"]) chain[m] = pass;
      chain.delete = () => {
        ops.push(`delete ${table}`);
        return chain;
      };
      chain.insert = (rows: unknown[]) => {
        ops.push(`insert ${table} ${rows.length}`);
        return chain;
      };
      chain.then = (r: (v: unknown) => unknown) =>
        r({ data: [{ id: "k1", title: "Prices", content: "$45" }], count, error: null });
      return chain;
    },
  };
  return { db: db as never, ops };
}

describe("replaceDemoFacts", () => {
  it("a new sentence replaces the earlier demo facts: delete first, then insert", async () => {
    const { db, ops } = fakeDb();
    await replaceDemoFacts({ db, llm: {} as never }, "t1", [
      { title: "Prices", content: "$45", kind: "price" },
    ]);
    expect(ops).toEqual(["delete kb_entries", "insert kb_entries 1"]);
  });
});

describe("flagHeavyUse", () => {
  it("notes staff once, the first answer past 30 in a day", async () => {
    await flagHeavyUse(fakeDb(31).db, "u1");
    await flagHeavyUse(fakeDb(32).db, "u1");
    await flagHeavyUse(fakeDb(30).db, "u1");
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0]![1]).toMatchObject({
      extra: { userId: "u1", answersToday: 31 },
    });
  });
});
