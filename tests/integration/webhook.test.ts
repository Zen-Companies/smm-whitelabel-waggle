import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { signZernioBody } from "@/features/inbox/signature";
import { POST } from "@/app/api/webhooks/zernio/route";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// docs/tasks.md T5: verify, dedupe, map. Replaying a fixture twice creates one item; a bad
// signature returns 400. Runs the real route handler against local Supabase.
const SECRET = "whsec_integration_test";
const db = serviceClient();
const userIds: string[] = [];
const tenantIds: string[] = [];

interface Vars {
  tenantId: string;
  profileId: string;
  accountId: string;
  postId?: string;
}
let vars: Vars;

function fixture(name: string, overrides: Partial<Vars> = {}, eventId?: string) {
  const v = { ...vars, ...overrides };
  const text = readFileSync(`tests/fixtures/zernio/${name}.json`, "utf8")
    .replaceAll("__TENANT_ID__", v.tenantId)
    .replaceAll("__PROFILE_ID__", v.profileId)
    .replaceAll("__ACCOUNT_ID__", v.accountId)
    .replaceAll("__POST_ID__", v.postId ?? "post_none");
  const payload = JSON.parse(text);
  // Unique ids per test so runs don't collide on Zernio's global ids.
  payload.id = eventId ?? `${payload.id}_${randomUUID().slice(0, 8)}`;
  return payload;
}

function deliver(payload: unknown, opts: { signature?: string; raw?: string } = {}) {
  const raw = opts.raw ?? JSON.stringify(payload);
  return POST(
    new Request("http://localhost/api/webhooks/zernio", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Zernio-Signature": opts.signature ?? signZernioBody(raw, SECRET),
      },
      body: raw,
    }),
  );
}

async function newTenant(name: string) {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userIds.push(data.user!.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user!.id,
    p_name: name,
  });
  const tenantId = rows![0].tenant_id;
  tenantIds.push(tenantId);
  const profileId = `prof_${randomUUID().slice(0, 8)}`;
  await db.from("tenants").update({ zernio_profile_id: profileId }).eq("id", tenantId);
  return { tenantId, profileId };
}

const count = async (
  table: "inbound_items" | "webhook_events" | "social_accounts",
  col: string,
  val: string,
) => (await db.from(table).select("*", { count: "exact", head: true }).eq(col, val)).count;

beforeAll(async () => {
  process.env.ZERNIO_WEBHOOK_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = inject("supabaseUrl");
  process.env.SUPABASE_SERVICE_ROLE_KEY = inject("supabaseServiceKey");
});

beforeEach(async () => {
  const tenant = await newTenant("Webhook Cafe");
  vars = { ...tenant, accountId: `acc_${randomUUID().slice(0, 8)}` };
  await deliver(fixture("account-connected"));
});

afterAll(async () => {
  await db.from("tenants").delete().in("id", tenantIds);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

function withUniqueComment<T extends { comment: { id: string } }>(payload: T): T {
  payload.comment.id = `c_${randomUUID().slice(0, 12)}`;
  return payload;
}

describe("POST /api/webhooks/zernio", () => {
  it("account.connected fixture creates the account (T4)", async () => {
    const { data } = await db
      .from("social_accounts")
      .select("tenant_id, platform, username, status")
      .eq("zernio_account_id", vars.accountId);
    expect(data).toEqual([
      { tenant_id: vars.tenantId, platform: "instagram", username: "democafe", status: "active" },
    ]);
  });

  it("a comment delivered twice creates exactly one item", async () => {
    const payload = withUniqueComment(fixture("comment-received"));

    const first = await deliver(payload);
    const second = await deliver(payload);

    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ outcome: "processed", detail: "item_created" });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ outcome: "duplicate" });
    const { data: items } = await db
      .from("inbound_items")
      .select("tenant_id, kind, status, text, author_name, zernio_post_id, permalink, post_caption")
      .eq("zernio_comment_id", payload.comment.id);
    expect(items).toEqual([
      {
        tenant_id: vars.tenantId,
        kind: "comment",
        status: "new",
        text: "What time do you open on Sunday?",
        author_name: "hungry.harriet",
        zernio_post_id: "17890000000000001",
        permalink: "https://www.instagram.com/p/DEMO01/",
        post_caption: "Fresh croissants today!",
      },
    ]);
    expect(await count("webhook_events", "id", payload.id)).toBe(1);
    const { data: event } = await db
      .from("webhook_events")
      .select("processed_at, error")
      .eq("id", payload.id)
      .single();
    expect(event?.processed_at).not.toBeNull();
    expect(event?.error).toBeNull();
  });

  it("the same comment under a new event id (Zernio redelivery) still makes one item", async () => {
    const payload = withUniqueComment(fixture("comment-received"));
    await deliver(payload);
    const res = await deliver({ ...payload, id: `${payload.id}_redelivered` });
    expect(await res.json()).toEqual({ outcome: "processed", detail: "item_exists" });
    expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(1);
  });

  it("rejects a bad signature with 400 and stores nothing", async () => {
    const payload = withUniqueComment(fixture("comment-received"));
    const raw = JSON.stringify(payload);

    const wrongSecret = await deliver(payload, { raw, signature: signZernioBody(raw, "other") });
    const missing = await deliver(payload, { raw, signature: "" });
    const tampered = await deliver(payload, {
      raw: raw.replace("Sunday", "Monday"),
      signature: signZernioBody(raw, SECRET),
    });

    expect([wrongSecret.status, missing.status, tampered.status]).toEqual([400, 400, 400]);
    expect(await count("webhook_events", "id", payload.id)).toBe(0);
    expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
  });

  it("skips comments written by the connected account itself", async () => {
    const payload = withUniqueComment(fixture("comment-received-own-account"));
    const res = await deliver(payload);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: "skipped", reason: "own_account" });
    expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
    const { data: event } = await db
      .from("webhook_events")
      .select("processed_at")
      .eq("id", payload.id)
      .single();
    expect(event?.processed_at).not.toBeNull();
  });

  it("a DM creates the conversation and one item, with the 24-hour window start", async () => {
    const payload = fixture("message-received");
    payload.message.id = `m_${randomUUID().slice(0, 12)}`;
    payload.message.conversationId = `conv_${randomUUID().slice(0, 12)}`;

    await deliver(payload);
    await deliver(payload);

    const { data: conversation } = await db
      .from("conversations")
      .select("id, tenant_id, participant_name, last_customer_message_at")
      .eq("zernio_conversation_id", payload.message.conversationId)
      .single();
    expect(conversation).toMatchObject({
      tenant_id: vars.tenantId,
      participant_name: "Sam Rivera",
    });
    expect(new Date(conversation!.last_customer_message_at!).toISOString()).toBe(
      "2026-10-28T10:00:00.000Z",
    );
    const { data: items } = await db
      .from("inbound_items")
      .select("kind, conversation_id, status")
      .eq("zernio_message_id", payload.message.id);
    expect(items).toEqual([{ kind: "dm", conversation_id: conversation!.id, status: "new" }]);
  });

  it("ignores our own outgoing messages", async () => {
    const payload = fixture("message-received-outgoing");
    payload.message.id = `m_${randomUUID().slice(0, 12)}`;
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "skipped", reason: "outgoing_message" });
    expect(await count("inbound_items", "zernio_message_id", payload.message.id)).toBe(0);
  });

  describe("tenant guard", () => {
    it("unknown externalId: stored as unknown_tenant, nothing created", async () => {
      const payload = withUniqueComment(fixture("comment-received", { tenantId: randomUUID() }));
      const res = await deliver(payload);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ outcome: "rejected", reason: "unknown_tenant" });
      const { data: event } = await db
        .from("webhook_events")
        .select("error, processed_at")
        .eq("id", payload.id)
        .single();
      expect(event?.error).toBe("unknown_tenant");
      expect(event?.processed_at).not.toBeNull();
      expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
    });

    it("externalId of a real tenant but another profile id: unknown_tenant", async () => {
      const payload = withUniqueComment(fixture("comment-received", { profileId: "prof_spoofed" }));
      const res = await deliver(payload);
      expect(await res.json()).toEqual({ outcome: "rejected", reason: "unknown_tenant" });
      expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
    });

    it("verified tenant + unknown account: the account is upserted and the item stored", async () => {
      const unknownAccount = `acc_${randomUUID().slice(0, 8)}`;
      const payload = withUniqueComment(fixture("comment-received", { accountId: unknownAccount }));
      payload.account.username = `new_${randomUUID().slice(0, 6)}`;

      const res = await deliver(payload);

      expect(await res.json()).toEqual({ outcome: "processed", detail: "item_created" });
      const { data: account } = await db
        .from("social_accounts")
        .select("id, tenant_id, status")
        .eq("zernio_account_id", unknownAccount)
        .single();
      expect(account).toMatchObject({ tenant_id: vars.tenantId, status: "active" });
      const { data: item } = await db
        .from("inbound_items")
        .select("social_account_id")
        .eq("zernio_comment_id", payload.comment.id)
        .single();
      expect(item?.social_account_id).toBe(account!.id);
    });

    it("an account id belonging to another tenant is never attached", async () => {
      const other = await newTenant("Other Webhook Cafe");
      const payload = withUniqueComment(
        fixture("comment-received", { tenantId: other.tenantId, profileId: other.profileId }),
      );
      const res = await deliver(payload);
      expect(await res.json()).toEqual({ outcome: "rejected", reason: "foreign_account" });
      expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
    });
  });

  it("account.disconnected pauses the account's open items", async () => {
    const payload = withUniqueComment(fixture("comment-received"));
    await deliver(payload);

    const res = await deliver(fixture("account-disconnected"));

    expect(await res.json()).toEqual({ outcome: "processed", detail: "account_disconnected" });
    const { data: item } = await db
      .from("inbound_items")
      .select("status")
      .eq("zernio_comment_id", payload.comment.id)
      .single();
    expect(item?.status).toBe("paused");
  });

  it("a voicemail becomes a call item for the owner; a redelivery adds nothing; answered calls none (T82b)", async () => {
    const suffix = randomUUID().slice(0, 8);
    const payload = fixture("call-ended");
    payload.call.id = `call_${suffix}`;
    payload.call.accountId = payload.account.id = payload.account.accountId = `acc_phone_${suffix}`;
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "processed", detail: "call_item_created" });

    const { data: item } = await db
      .from("inbound_items")
      .select("kind, status, author_name, text, call_voicemail, call_duration_seconds")
      .eq("zernio_call_id", payload.call.id)
      .single();
    expect(item).toEqual({
      kind: "call",
      status: "escalated",
      author_name: "+14155550110",
      text: "Left a voicemail",
      call_voicemail: true,
      call_duration_seconds: 24,
    });

    const again = fixture("call-ended");
    again.call = { ...payload.call };
    again.account = { ...payload.account };
    expect(await (await deliver(again)).json()).toEqual({
      outcome: "processed",
      detail: "item_exists",
    });

    const answered = fixture("call-ended");
    answered.call = {
      ...payload.call,
      id: `call_answered_${suffix}`,
      isVoicemail: false,
      endReason: "hangup",
    };
    answered.account = { ...payload.account };
    expect(await (await deliver(answered)).json()).toEqual({
      outcome: "skipped",
      reason: "answered_call",
    });
  });

  it("an email lands as a chat item, its thread keeping the subject (T81b)", async () => {
    const payload = fixture("message-received-email");
    const suffix = randomUUID().slice(0, 8);
    payload.message.id = `msg_email_${suffix}`;
    payload.message.conversationId = `conv_email_${suffix}`;
    payload.account.id = payload.account.accountId = `acc_imap_${suffix}`;
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "processed", detail: "item_created" });

    const { data: conv } = await db
      .from("conversations")
      .select("platform, subject")
      .eq("zernio_conversation_id", payload.message.conversationId)
      .single();
    expect(conv).toEqual({ platform: "imap", subject: "Catering for 30 people?" });
    expect(await count("inbound_items", "zernio_message_id", payload.message.id)).toBe(1);
  });

  it("Inbox by sender (26 Nov): one sender's emails across threads share a row; a comment keeps its author id", async () => {
    const suffix = randomUUID().slice(0, 8);
    const accountId = `acc_imap_${suffix}`;
    const email = (n: number, subject: string) => {
      const p = fixture("message-received-email");
      p.message.id = `msg_email_${suffix}_${n}`;
      p.message.conversationId = `conv_email_${suffix}_${n}`;
      p.message.platformMessageId = `<email_${suffix}_${n}@mail.test>`;
      p.message.sender.id = "Maria@Example.com";
      p.account.id = p.account.accountId = accountId;
      p.metadata.email.subject = subject;
      return p;
    };
    await deliver(email(1, "Catering for 30 people?"));
    await deliver(email(2, "Re: pastries"));
    const { data: rows } = await db
      .from("inbound_items")
      .select("sender_key, group_key, conversation_id")
      .in("zernio_message_id", [`msg_email_${suffix}_1`, `msg_email_${suffix}_2`]);
    expect(rows).toHaveLength(2);
    expect(new Set(rows!.map((r) => r.sender_key))).toEqual(new Set(["maria@example.com"]));
    expect(new Set(rows!.map((r) => r.group_key)).size).toBe(1);
    expect(new Set(rows!.map((r) => r.conversation_id)).size).toBe(2);

    const comment = withUniqueComment(fixture("comment-received"));
    await deliver(comment);
    const { data: c } = await db
      .from("inbound_items")
      .select("sender_key")
      .eq("zernio_comment_id", comment.comment.id)
      .single();
    expect(c?.sender_key).toBe("17840000000000001");
  });

  it("a newsletter is kept but set aside (no draft); Move to For you brings the sender back", async () => {
    const suffix = randomUUID().slice(0, 8);
    const accountId = `acc_imap_${suffix}`;
    const newsletter = (n: number) => {
      const p = fixture("message-received-email");
      p.message.id = `msg_news_${suffix}_${n}`;
      p.message.conversationId = `conv_news_${suffix}_${n}`;
      p.message.platformMessageId = `<news_${suffix}_${n}@mail.test>`;
      p.message.sender = { id: "hello@producthunt.com", name: "Product Hunt Daily" };
      p.message.text =
        n === 1
          ? "Today's top launches https://producthunt.com/x\nUnsubscribe https://producthunt.com/u"
          : "A plain note from the same sender";
      p.account.id = p.account.accountId = accountId;
      return p;
    };
    const res = await deliver(newsletter(1));
    expect(await res.json()).toEqual({ outcome: "processed", detail: "automated_sender" });
    const { data: item } = await db
      .from("inbound_items")
      .select("status, social_account_id")
      .eq("zernio_message_id", `msg_news_${suffix}_1`)
      .single();
    expect(item?.status).toBe("ignored");
    const { data: sender } = await db
      .from("inbox_senders")
      .select("automated, automated_reason, moved_to_for_you_at")
      .eq("social_account_id", item!.social_account_id)
      .eq("sender_key", "hello@producthunt.com")
      .single();
    expect(sender).toEqual({
      automated: true,
      automated_reason: "unsubscribe_link",
      moved_to_for_you_at: null,
    });

    // Flagged once, later mail from them is set aside too, even without an unsubscribe line.
    expect(await (await deliver(newsletter(2))).json()).toEqual({
      outcome: "processed",
      detail: "automated_sender",
    });

    await db
      .from("inbox_senders")
      .update({ moved_to_for_you_at: new Date().toISOString() })
      .eq("social_account_id", item!.social_account_id)
      .eq("sender_key", "hello@producthunt.com");
    expect(await (await deliver(newsletter(3))).json()).toEqual({
      outcome: "processed",
      detail: "item_created",
    });
  });

  it("an iMessage lands as a chat item; STOP never does (T83d)", async () => {
    const suffix = randomUUID().slice(0, 8);
    const payload = fixture("message-received-imessage");
    payload.message.id = `msg_imsg_${suffix}`;
    payload.message.conversationId = `conv_imsg_${suffix}`;
    payload.account.id = payload.account.accountId = `acc_imsg_${suffix}`;
    expect(await (await deliver(payload)).json()).toEqual({
      outcome: "processed",
      detail: "item_created",
    });
    const { data: conv } = await db
      .from("conversations")
      .select("platform")
      .eq("zernio_conversation_id", payload.message.conversationId)
      .single();
    expect(conv).toEqual({ platform: "imessage" });

    const stop = fixture("message-received-imessage");
    stop.message.id = `msg_imsg_stop_${suffix}`;
    stop.message.conversationId = payload.message.conversationId;
    stop.account.id = stop.account.accountId = payload.account.id;
    stop.message.text = "STOP";
    expect(await (await deliver(stop)).json()).toMatchObject({ outcome: "skipped" });
    expect(await count("inbound_items", "zernio_message_id", stop.message.id)).toBe(0);
  });

  it("rcs.agent.status_updated alerts the owner only when it needs them (T83b)", async () => {
    const payload = fixture("rcs-agent-status-updated");
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "processed", detail: "rcs_status" });
    const { data: alerts } = await db
      .from("alerts")
      .select("kind, details")
      .eq("dedupe_key", `rcs_status:${payload.id}`);
    expect(alerts).toHaveLength(1);
    expect(alerts![0]).toMatchObject({
      kind: "rcs_status",
      details: { source: "rcs", status: "changes_requested", agentId: payload.agent.id },
    });

    const quiet = fixture("rcs-agent-status-updated");
    quiet.status = "agent_review";
    delete quiet.reason;
    expect(await (await deliver(quiet)).json()).toEqual({
      outcome: "processed",
      detail: "rcs_status_noted",
    });

    const other = fixture("rcs-agent-status-updated");
    other.agent.profileId = "someone_elses_profile";
    expect(await (await deliver(other)).json()).toMatchObject({ outcome: "rejected" });
  });

  it("lead.received queues one ad-lead alert per lead, holding ids only (T78d)", async () => {
    const leadgenId = `lg_${randomUUID().slice(0, 8)}`;
    const payload = fixture("lead-received");
    payload.lead.leadgenId = leadgenId;
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "processed", detail: "ad_lead" });

    // Same lead under a new event id (a redelivery): still one alert.
    const again = fixture("lead-received");
    again.lead.leadgenId = leadgenId;
    await deliver(again);

    const { data: alerts } = await db
      .from("alerts")
      .select("kind, details")
      .eq("dedupe_key", `ad_lead:${leadgenId}`);
    expect(alerts).toHaveLength(1);
    expect(alerts![0].details).toMatchObject({
      source: "ad_form",
      eventId: payload.id,
      formName: "Catering inquiry",
    });
    expect(JSON.stringify(alerts![0].details)).not.toContain("Maria");
  });

  it("post.* events update the post's status and error", async () => {
    const postId = `post_${randomUUID().slice(0, 8)}`;
    const { data: account } = await db
      .from("social_accounts")
      .select("id")
      .eq("zernio_account_id", vars.accountId)
      .single();
    await db.from("posts").insert({
      tenant_id: vars.tenantId,
      content: "Fresh croissants today!",
      target_account_ids: [account!.id],
      status: "scheduled",
      zernio_post_id: postId,
    });

    await deliver(fixture("post-failed", { postId }));
    const { data: failed } = await db
      .from("posts")
      .select("status, last_error")
      .eq("zernio_post_id", postId)
      .single();
    expect(failed).toEqual({
      status: "failed",
      last_error: "instagram: Media could not be processed",
    });

    await deliver(fixture("post-published", { postId }));
    const { data: published } = await db
      .from("posts")
      .select("status, last_error")
      .eq("zernio_post_id", postId)
      .single();
    expect(published).toEqual({ status: "published", last_error: null });
  });

  it("Zernio test events are stored but not mapped", async () => {
    const payload = fixture("webhook-test");
    const res = await deliver(payload);
    expect(await res.json()).toEqual({ outcome: "skipped", reason: "test_event" });
    expect(await count("inbound_items", "zernio_comment_id", payload.comment.id)).toBe(0);
  });

  it("rejects valid-signature bodies that aren't JSON or Zernio events with 400", async () => {
    const notJson = await deliver(null, { raw: "not json" });
    const noId = await deliver({ event: "comment.received" });
    expect([notJson.status, noId.status]).toEqual([400, 400]);
  });

  it("answers fast (well under Zernio's 5 s)", async () => {
    const payload = withUniqueComment(fixture("comment-received"));
    const started = performance.now();
    await deliver(payload);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
