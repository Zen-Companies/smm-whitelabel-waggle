import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ignorePerson, unignorePerson } from "@/features/inbox/ignore-person";
import { insertInboundItem } from "@/features/inbox/items";
import { processDueItems } from "@/features/inbox/processor";
import { createDeadline } from "@/lib/jobs";
import { anonClient, claimFor, serviceClient, uniqueEmail } from "./helpers";

// Ignore a person (approved 9 Dec): once ignored, a person's new messages go to Hidden at arrival
// with no classifier call; what was waiting moves to Hidden with its draft dropped; Undo puts it
// back. The classify step here counts its calls: an ignored person's message must never reach it.
const db = serviceClient();
const userIds: string[] = [];
let tenantId: string;
let userId: string;
let accountId: string;
let classified: string[] = [];

const MAYA = "ig_9876";
const CARLO = "ig_1234";

const run = () =>
  processDueItems({
    db,
    steps: {
      new: async (item) => {
        classified.push(item.id);
        return { event: "escalate" };
      },
    },
    deadline: createDeadline(),
    claim: claimFor(() => tenantId),
  });

async function conversation(participant: string) {
  const { data, error } = await db
    .from("conversations")
    .insert({
      tenant_id: tenantId,
      social_account_id: accountId,
      zernio_conversation_id: `conv_${randomUUID()}`,
      platform: "instagram",
      participant_external_id: participant,
      participant_name: participant === MAYA ? "Maya R." : "Carlo Mendoza",
      last_customer_message_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** A DM that arrives through the same path as a webhook or a pull. */
async function arrives(sender: string, conversationId: string) {
  return insertInboundItem(db, {
    kind: "dm",
    tenantId,
    socialAccountId: accountId,
    senderKey: sender,
    zernioMessageId: `m_${randomUUID()}`,
    conversationId,
    authorName: sender === MAYA ? "Maya R." : "Carlo Mendoza",
    text: "See you on Sunday?",
    receivedAt: new Date().toISOString(),
  });
}

/** A DM already waiting for the owner's OK, with its draft. */
async function waitingForOk(sender: string, conversationId: string) {
  const id = randomUUID();
  const { error } = await db.from("inbound_items").insert({
    id,
    tenant_id: tenantId,
    social_account_id: accountId,
    kind: "dm",
    sender_key: sender,
    zernio_message_id: `m_${id}`,
    conversation_id: conversationId,
    author_name: "Maya R.",
    text: "Bring the cake ok?",
    received_at: new Date().toISOString(),
    status: "awaiting_approval",
    category: "faq",
  });
  if (error) throw error;
  const { data: draft, error: draftError } = await db
    .from("drafts")
    .insert({ tenant_id: tenantId, item_id: id, body: "Thanks so much for your message!" })
    .select("id")
    .single();
  if (draftError) throw draftError;
  return { id, draftId: draft.id };
}

const itemOf = async (id: string) =>
  (await db.from("inbound_items").select("status, ignored_person").eq("id", id).single()).data!;
const draftOf = async (id: string) =>
  (await db.from("drafts").select("status").eq("id", id).single()).data!.status;
const senderRow = async (key: string) =>
  (
    await db
      .from("inbox_senders")
      .select("ignored_at, ignored_by")
      .eq("tenant_id", tenantId)
      .eq("social_account_id", accountId)
      .eq("sender_key", key)
      .maybeSingle()
  ).data;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userId = data.user!.id;
  userIds.push(userId);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Ignore Person Test",
  });
  tenantId = rows![0].tenant_id;
  const { data: account } = await db
    .from("social_accounts")
    .insert({
      tenant_id: tenantId,
      zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
      platform: "instagram",
    })
    .select("id")
    .single();
  accountId = account!.id;
});

beforeEach(() => {
  classified = [];
});

afterAll(async () => {
  await db.from("tenants").delete().eq("id", tenantId);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("ignore a person (9 Dec)", () => {
  it("ignoring hides what waits, drops its draft, and their next message skips the AI; Undo puts it back", async () => {
    const mayaConv = await conversation(MAYA);
    const waiting = await waitingForOk(MAYA, mayaConv);

    expect(await ignorePerson(db, { tenantId, actor: userId, itemId: waiting.id })).toEqual({
      ok: true,
      hidden: 1,
    });
    expect(await itemOf(waiting.id)).toEqual({ status: "ignored", ignored_person: true });
    expect(await draftOf(waiting.draftId)).toBe("rejected");
    expect(await senderRow(MAYA)).toMatchObject({ ignored_by: userId });
    const { data: audit } = await db
      .from("audit_log")
      .select("actor, details")
      .eq("tenant_id", tenantId)
      .eq("action", "person_ignored");
    expect(audit).toEqual([
      {
        actor: userId,
        details: {
          itemId: waiting.id,
          socialAccountId: accountId,
          hidden: [{ itemId: waiting.id, from: "awaiting_approval", draftIds: [waiting.draftId] }],
        },
      },
    ]);

    // Her next message: straight to Hidden, never classified.
    const next = await arrives(MAYA, mayaConv);
    expect(next).toMatchObject({ created: true, ignoredPerson: true });
    // Her comment on the same account (same platform id): hidden too.
    const comment = await insertInboundItem(db, {
      kind: "comment",
      tenantId,
      socialAccountId: accountId,
      senderKey: MAYA,
      zernioCommentId: `c_${randomUUID()}`,
      zernioPostId: `p_${randomUUID()}`,
      authorName: "maya.r",
      text: "Are you coming to Lola's?",
      receivedAt: new Date().toISOString(),
    });
    expect(comment.ignoredPerson).toBe(true);
    // Anyone else is read as before.
    const carlo = await arrives(CARLO, await conversation(CARLO));
    expect(carlo.ignoredPerson).toBeUndefined();

    await run();
    expect(await itemOf(next.itemId)).toEqual({ status: "ignored", ignored_person: true });
    expect(await itemOf(comment.itemId)).toEqual({ status: "ignored", ignored_person: true });
    expect(classified).toEqual([carlo.itemId]);

    // Undo: the waiting message and its draft come back; the new ones stay hidden.
    expect(
      await unignorePerson(db, { tenantId, actor: userId, itemId: waiting.id, from: "undo" }),
    ).toEqual({ ok: true, restored: 1 });
    expect(await itemOf(waiting.id)).toEqual({
      status: "awaiting_approval",
      ignored_person: false,
    });
    expect(await draftOf(waiting.draftId)).toBe("pending");
    expect(await itemOf(next.itemId)).toEqual({ status: "ignored", ignored_person: true });
    expect((await senderRow(MAYA))?.ignored_at).toBeNull();
    const { data: undone } = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", tenantId)
      .eq("action", "person_unignored");
    expect(undone).toEqual([
      { details: { itemId: waiting.id, socialAccountId: accountId, from: "undo", restored: 1 } },
    ]);

    // Not ignored any more: her next message is read normally.
    const after = await arrives(MAYA, mayaConv);
    expect(after.ignoredPerson).toBeUndefined();
    await run();
    expect(classified).toContain(after.itemId);
  });

  it("the job runner stops a message that got past arrival", async () => {
    const conv = await conversation(MAYA);
    const first = await arrives(MAYA, conv);
    await ignorePerson(db, { tenantId, actor: userId, itemId: first.itemId });
    // Stored without the arrival check (an older path): still `new`.
    const id = randomUUID();
    const { error } = await db.from("inbound_items").insert({
      id,
      tenant_id: tenantId,
      social_account_id: accountId,
      kind: "dm",
      sender_key: MAYA,
      zernio_message_id: `m_${id}`,
      conversation_id: conv,
      author_name: "Maya R.",
      text: "Hello?",
      received_at: new Date().toISOString(),
    });
    if (error) throw error;
    await run();
    expect(await itemOf(id)).toEqual({ status: "ignored", ignored_person: true });
    expect(classified).not.toContain(id);

    // Stop ignoring (not Undo): hidden ones stay hidden.
    await unignorePerson(db, { tenantId, actor: userId, itemId: id, from: "settings" });
    expect(await itemOf(id)).toEqual({ status: "ignored", ignored_person: true });
  });
});
