import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleAccountConnected } from "@/features/accounts/events";
import { loadReadBeforeAccount, loadSetupConnected } from "@/features/setup/setup-data";
import { STARTING_READ_MS } from "@/features/setup/reading";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// 11 Dec (staging): an account read only by businesses that were deleted showed "Waggle already
// read this account's last 30 days" for the minute between connecting and its own read starting.
// A read that reads again on its own (its business is gone) doesn't count as read before: setup
// waits on the reading screen. A live business elsewhere still shows the read-before screen.

const db = serviceClient();
const handle = `gone${randomUUID().slice(0, 6)}`;
const zernioAccountId = `acc_${randomUUID().slice(0, 8)}`;
const users: string[] = [];
const tenants: string[] = [];
let oldTenant: string;
let newTenant: string;

async function owner(name: string): Promise<string> {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  users.push(data.user!.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user!.id,
    p_name: name,
  });
  const id = rows![0].tenant_id;
  tenants.push(id);
  return id;
}

beforeAll(async () => {
  oldTenant = await owner("Old Cafe");
  newTenant = await owner("New Cafe");
  // The old business read it (its catch-up started on connect).
  await handleAccountConnected(db, {
    tenantId: oldTenant,
    zernioAccountId,
    platform: "instagram",
    username: handle,
  });
  // The new business has it connected, its own read not started yet (the minute in between).
  const { error } = await db.from("social_accounts").insert({
    tenant_id: newTenant,
    platform: "instagram",
    username: handle,
    zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
  });
  if (error) throw new Error(error.message);
});

afterAll(async () => {
  for (const t of tenants) await db.from("tenants").delete().eq("id", t);
  for (const u of users) await db.auth.admin.deleteUser(u);
});

describe("setup's read before, when the earlier business is gone", () => {
  it("a live business elsewhere read it: read before", async () => {
    expect(await loadSetupConnected(db, newTenant)).toEqual({ connected: true, ready: true });
    expect(await loadReadBeforeAccount(db, newTenant)).not.toBeNull();
  });

  it("that business deleted: not read before, setup waits for its own read", async () => {
    const now = new Date().toISOString();
    const { error } = await db
      .from("tenants")
      .update({ offboarded_at: now, purge_after: now })
      .eq("id", oldTenant);
    expect(error).toBeNull();
    expect(await loadSetupConnected(db, newTenant)).toEqual({ connected: true, ready: false });
    expect(await loadReadBeforeAccount(db, newTenant)).toBeNull();
  });

  it("if its own read never starts, Read again is offered (it starts it now)", async () => {
    const later = new Date(Date.now() + STARTING_READ_MS + 60_000);
    expect(await loadReadBeforeAccount(db, newTenant, later)).not.toBeNull();
  });
});
