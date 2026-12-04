import { beforeEach, describe, expect, it, vi } from "vitest";
import { DM_ACCESS_MISSING, SocialProviderError, type SocialProvider } from "@/lib/social/types";

const audit = vi.hoisted(() => ({ writeAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => audit);

import { carryOnWithComments, checkMessagesAgain } from "./messages-access";

type Result = { data: unknown; error: null };
type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };

/** A chainable stand-in for the service client: per table, what a read and a write answer. */
function fakeDb(tables: Record<string, { read?: Result; write?: Result }>) {
  const calls: Call[] = [];
  const empty: Result = { data: null, error: null };
  const db = {
    from(table: string) {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const answer = () => (call.op === "select" ? tables[table]?.read : tables[table]?.write);
      const builder: unknown = new Proxy(
        {},
        {
          get(_, prop: string) {
            if (prop === "then") {
              return (ok: (r: Result) => unknown, bad: (e: unknown) => unknown) =>
                Promise.resolve(answer() ?? empty).then(ok, bad);
            }
            if (prop === "maybeSingle" || prop === "single") {
              return () => Promise.resolve(answer() ?? empty);
            }
            return (...args: unknown[]) => {
              if (prop === "update" || prop === "insert") {
                call.op = prop;
                call.payload = args[0];
              } else if (prop !== "select") call.filters.push([prop, ...args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
  return { db: db as never, calls };
}

const social = (list: () => Promise<unknown>) =>
  (() => ({ listConversations: vi.fn(list) })) as unknown as () => SocialProvider;

const now = new Date("2026-12-05T10:00:00Z");
const input = { tenantId: "t1", catchUpId: "cu1", actor: "u1", now };
const missing = {
  catch_ups: {
    read: { data: { id: "cu1", social_account_id: "sa1", dm_access_missing: true }, error: null },
    write: { data: [{ id: "cu1" }], error: null },
  },
  social_accounts: {
    read: { data: { id: "sa1", zernio_account_id: "z1", status: "active" }, error: null },
  },
} as const;

describe("Check again (onboarding fix 4)", () => {
  beforeEach(() => audit.writeAudit.mockClear());

  it("still off: says so, changes nothing", async () => {
    const { db, calls } = fakeDb(missing);
    const off = social(async () => {
      throw new SocialProviderError("off", { code: DM_ACCESS_MISSING, ambiguous: false });
    });
    await expect(checkMessagesAgain({ db, social: off }, input)).resolves.toBe("off");
    expect(calls.some((c) => c.op === "update")).toBe(false);
    expect(audit.writeAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        action: "catch_up_messages_checked",
        details: expect.objectContaining({ on: false }),
      }),
    );
  });

  it("on: the same read carries on with the last 30 days of messages", async () => {
    const { db, calls } = fakeDb(missing);
    const on = social(async () => []);
    await expect(checkMessagesAgain({ db, social: on }, input)).resolves.toBe("started");
    const update = calls.find((c) => c.table === "catch_ups" && c.op === "update");
    expect(update?.payload).toMatchObject({
      stage: "dms",
      dm_offset: 0,
      dm_access_missing: false,
      dms_reread_at: now.toISOString(),
      read_at: null,
      sorted_at: null,
    });
    // Only while it's still missing (two taps start one messages read), and never a new read.
    expect(update?.filters).toContainEqual(["eq", "dm_access_missing", true]);
    expect(calls.some((c) => c.op === "insert")).toBe(false);
    expect(audit.writeAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ action: "catch_up_messages_reread" }),
    );
  });

  it("another error is not taken for 'still off'", async () => {
    const { db } = fakeDb(missing);
    const down = social(async () => {
      throw new SocialProviderError("down", { status: 500, ambiguous: false });
    });
    await expect(checkMessagesAgain({ db, social: down }, input)).rejects.toThrow("down");
  });

  it("nothing to do when the read isn't missing its messages", async () => {
    const { db } = fakeDb({
      catch_ups: {
        read: {
          data: { id: "cu1", social_account_id: "sa1", dm_access_missing: false },
          error: null,
        },
      },
    });
    const list = vi.fn(async () => []);
    const sp = (() => ({ listConversations: list })) as unknown as () => SocialProvider;
    await expect(checkMessagesAgain({ db, social: sp }, input)).resolves.toBe("not_needed");
    expect(list).not.toHaveBeenCalled();
  });
});

describe("Carry on with comments only", () => {
  it("saves the choice once and audits it", async () => {
    const { db, calls } = fakeDb(missing);
    await expect(carryOnWithComments(db, input)).resolves.toBe(true);
    const update = calls.find((c) => c.op === "update");
    expect(update?.payload).toEqual({ comments_only_at: now.toISOString() });
    expect(update?.filters).toContainEqual(["is", "comments_only_at", null]);
    expect(audit.writeAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ action: "catch_up_comments_only" }),
    );
  });
});
