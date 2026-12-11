import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmItems, loadToCheck } from "@/features/ai-setup";
import { generateDraft } from "@/features/drafting";
import { callTool, toolByName, type McpPrincipal } from "@/features/mcp";
import type { LlmClient } from "@/lib/llm/client";
import { MockSocialProvider } from "@/lib/social/mock";
import { loadVoiceProfile } from "@/lib/voice";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Set up with your AI (approved 30 Nov) against the real schema: the owner's AI writes through
// the MCP tools; everything waits as "to check" (setup_items) under RLS, is invisible to drafting
// until the owner confirms it, and the customers' questions reach the AI anonymised. No real
// Zernio or AI calls (rule 14): the social provider is the mock, the LLM a stub.

const db = serviceClient();
const social = new MockSocialProvider();
const deps = { db, social: () => social };
const userIds: string[] = [];
const tenantIds: string[] = [];
const DIM = 1536;
const vector = Array.from({ length: DIM }, (_, i) => (i === 0 ? 1 : 0));

async function signUp() {
  const email = uniqueEmail();
  const { data, error } = await anonClient().auth.signUp({ email, password: "password123" });
  if (error) throw error;
  userIds.push(data.user!.id);
  return { id: data.user!.id, email };
}

async function brand(userId: string, name: string) {
  const { data } = await db.rpc("create_owner_tenant", { p_user_id: userId, p_name: name });
  const tenantId = data![0].tenant_id as string;
  tenantIds.push(tenantId);
  await db.from("feature_flags").insert({ key: "mcp", tenant_id: tenantId, enabled: true });
  const { data: account } = await db
    .from("social_accounts")
    .insert({
      tenant_id: tenantId,
      zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
      platform: "instagram",
      username: name.toLowerCase().replace(/\W/g, ""),
    })
    .select("id")
    .single();
  return { tenantId, accountId: account!.id };
}

const call = async (p: McpPrincipal, name: string, args: Record<string, unknown>) => {
  const r = await callTool(toolByName(name)!, deps, p, args);
  return r.isError
    ? { error: JSON.parse(r.content[0].text).error as string }
    : (r.structuredContent as Record<string, unknown>);
};

/** A stub LLM: every embedding is the same vector; the draft prompt is kept for the test. */
function stubLlm() {
  const prompts: { system: string; prompt: string }[] = [];
  const llm: LlmClient = {
    async embed() {
      return { embedding: vector, model: "stub-embed" };
    },
    async generateObject(input) {
      prompts.push({ system: input.system ?? "", prompt: String(input.prompt ?? "") });
      return {
        object: { reply: "Thanks!", needsHuman: false, reason: null, lead: null } as never,
        model: "stub",
      };
    },
    async runTools() {
      throw new Error("not used");
    },
  };
  return { llm, prompts };
}

let owner: { id: string; email: string };
let cafe: { tenantId: string; accountId: string };
let claude: McpPrincipal;

beforeAll(async () => {
  process.env.MCP_ENABLED = "true";
  process.env.APP_URL = "https://app.test";
  owner = await signUp();
  cafe = await brand(owner.id, "Harbour Bean Cafe");
  claude = {
    userId: owner.id,
    clientId: "client_claude",
    clientName: "Claude",
    brandIds: [cafe.tenantId],
  };

  // A found fact Waggle saved earlier (not checked yet).
  await db.from("kb_entries").insert({
    tenant_id: cafe.tenantId,
    title: "Opening hours",
    content: "Mon–Fri 8–5",
    needs_check: true,
    found_kind: "hours",
  });

  // The 30-day read: grouped top questions, and single messages with names and numbers in them.
  const { data: cu, error } = await db
    .from("catch_ups")
    .insert({
      tenant_id: cafe.tenantId,
      social_account_id: cafe.accountId,
      platform: "instagram",
      account_key: `instagram:@${randomUUID().slice(0, 8)}`,
      handle: "harbourbean",
      stage: "done",
      read_at: new Date().toISOString(),
      sorted_at: new Date().toISOString(),
      top_questions: [
        { question: "Do you have parking?", count: 6, items: [], unsure: 0 },
        { question: "Hi Maria, are you open on Sundays?", count: 3, items: [], unsure: 0 },
      ],
      top_questions_at: new Date().toISOString(),
      top_questions_final_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  const messages = [
    [
      "Jessica Nguyen",
      "Hi Jessica here! Can I book a table for 8 on Friday? My number is 0412 345 678",
    ],
    ["tom.baker", "@tom.baker do you do gluten free cakes? email me tom.baker@gmail.com"],
    ["Ana Reyes", "Can my daughter Sophie Reyes have her party at 12 Harbour Street?"],
  ];
  for (const [author, text] of messages) {
    const id = randomUUID();
    const { error: e } = await db.from("inbound_items").insert({
      id,
      tenant_id: cafe.tenantId,
      social_account_id: cafe.accountId,
      kind: "comment",
      zernio_comment_id: `c_${id}`,
      zernio_post_id: "post_1",
      author_name: author,
      text,
      received_at: new Date().toISOString(),
      status: "awaiting_draft",
      category: "faq",
      confidence: 0.9,
      catch_up_id: cu!.id,
    });
    if (e) throw e;
  }
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("get_setup_status: the customers' real questions, anonymised", () => {
  it("lists the questions without any name, handle, number, email or address", async () => {
    const s = (await call(claude, "get_setup_status", {})) as {
      questions: { customer_question: string; asked: number; answered: boolean }[];
      next_step: string;
      review_url: string;
    };
    expect(s.review_url).toBe("https://app.test/setup?screen=ai-review");
    expect(s.next_step).toMatch(/^Call save_business_info/);
    const qs = s.questions.map((q) => q.customer_question);
    expect(qs[0]).toBe("Do you have parking?");
    expect(qs).toContain("Are you open on Sundays?");
    expect(qs.length).toBeGreaterThanOrEqual(4);
    const all = JSON.stringify(qs);
    for (const bad of [
      "Maria",
      "Jessica",
      "Nguyen",
      "tom",
      "baker",
      "gmail",
      "0412",
      "345",
      "Sophie",
      "Reyes",
      "Harbour Street",
      "@",
    ]) {
      expect(all.toLowerCase(), bad).not.toContain(bad.toLowerCase());
    }
  });
});

describe("the AI writes: everything waits as to check", () => {
  it("save_business_info, save_voice and add_answer land in setup_items, not business info", async () => {
    const info = await call(claude, "save_business_info", {
      name: "Harbour Bean Café",
      type: "Café",
      hours: "Mon–Sun 7:00–18:00",
      address: "12 Harbour St",
      offers: [{ item: "Flat white", price: "$4.50" }, { item: "Sourdough loaf" }],
    });
    expect(info).toMatchObject({
      saved_fields: ["name", "type", "address", "hours"],
      offers: 2,
      prices: 1,
      status: "to_check",
    });
    expect(
      await call(claude, "save_voice", {
        tone: "Warm, short, one emoji at most",
        examples: [
          { question: "Do you have parking?", reply: "Yes! Free lot behind us 🚗" },
          { question: "Open Sunday?", reply: "We sure are, 8 to 2 ☕" },
          { question: "Cake orders?", reply: "Yes! $40 a cake, 2 days ahead 🎂" },
        ],
      }),
    ).toMatchObject({ status: "to_check" });
    expect(
      await call(claude, "add_answer", {
        question: "Do you have parking?",
        answer: "Yes, a free lot right behind us.",
      }),
    ).toEqual({ entry_id: null, title: "Do you have parking?", status: "to_check" });

    // The AI started it: the brand is on the AI way now.
    const { data: t } = await db
      .from("tenants")
      .select("teach_way, name")
      .eq("id", cafe.tenantId)
      .single();
    expect(t).toEqual({ teach_way: "ai", name: "Harbour Bean Cafe" });

    const items = await loadToCheck(db, cafe.tenantId);
    expect(items.map((i) => `${i.kind}:${i.field ?? i.title}`).sort()).toEqual(
      [
        "answer:Do you have parking?",
        "business:address",
        "business:hours",
        "business:name",
        "business:type",
        "offer:Flat white",
        "offer:Sourdough loaf",
        "voice:Your voice",
      ].sort(),
    );
    // Business info is untouched; no voice is live.
    const { data: kb } = await db
      .from("kb_entries")
      .select("title, content")
      .eq("tenant_id", cafe.tenantId);
    expect(kb).toEqual([{ title: "Opening hours", content: "Mon–Fri 8–5" }]);
    expect(await loadVoiceProfile(db, cafe.tenantId)).toBeNull();

    // The status counts the to-check answer.
    const s = (await call(claude, "get_setup_status", {})) as {
      questions: { customer_question: string; answered: boolean }[];
    };
    expect(s.questions.find((q) => q.customer_question === "Do you have parking?")?.answered).toBe(
      true,
    );

    // Audited by ids and counts (rule 11), never the text (rule 10).
    const { data: audit } = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", cafe.tenantId)
      .eq("action", "setup_items_saved");
    expect(audit!.length).toBe(3);
    expect(JSON.stringify(audit)).not.toMatch(/Flat white|parking|Warm/);
  });

  it("the owner reads their own items under RLS; another login reads none", async () => {
    const mine = anonClient();
    await mine.auth.signInWithPassword({ email: owner.email, password: "password123" });
    const { data: own } = await mine
      .from("setup_items")
      .select("id")
      .eq("tenant_id", cafe.tenantId);
    expect(own!.length).toBe(8);
    const { error: writeError } = await mine
      .from("setup_items")
      .update({ status: "confirmed" })
      .eq("tenant_id", cafe.tenantId)
      .select("id");
    expect(writeError?.code).toBe("42501");

    const stranger = await signUp();
    const theirs = anonClient();
    await theirs.auth.signInWithPassword({ email: stranger.email, password: "password123" });
    const { data: none } = await theirs.from("setup_items").select("id");
    expect(none).toEqual([]);
  });

  it("refuses brands not shared with the assistant, and roles that can't change settings", async () => {
    const other = await signUp();
    const elsewhere = await brand(other.id, "Someone Else");
    expect(
      await call(claude, "save_business_info", { brand_id: elsewhere.tenantId, name: "X" }),
    ).toEqual({ error: "brand_not_allowed" });
    // The café's owner made a viewer of another login, who connected Grok.
    const viewer = await signUp();
    await db
      .from("tenant_members")
      .insert({ tenant_id: cafe.tenantId, user_id: viewer.id, role: "viewer" });
    const grok = {
      userId: viewer.id,
      clientId: "client_grok",
      clientName: "Grok",
      brandIds: [cafe.tenantId],
    };
    expect(
      await call(grok, "save_voice", {
        tone: "Short",
        examples: [
          { question: "a?", reply: "b" },
          { question: "c?", reply: "d" },
          { question: "e?", reply: "f" },
        ],
      }),
    ).toEqual({ error: "role_not_allowed" });
    // Reading the status is fine.
    expect(await call(grok, "get_setup_status", {})).toHaveProperty("questions");
  });
});

describe("drafting ignores what isn't confirmed, then uses it", () => {
  it("before Looks right: no staged answer or voice in the draft prompt", async () => {
    const { llm, prompts } = stubLlm();
    await generateDraft(
      { db, llm },
      {
        tenantId: cafe.tenantId,
        businessName: "Harbour Bean Cafe",
        kind: "comment",
        category: "faq",
        text: "Do you have parking?",
        voice: await loadVoiceProfile(db, cafe.tenantId),
      },
    );
    expect(prompts).toHaveLength(1);
    expect(prompts[0].prompt).not.toMatch(/free lot|Flat white|YOUR VOICE/);
  });

  it("Looks right needs each price ticked, then moves everything into business info and voice", async () => {
    const items = await loadToCheck(db, cafe.tenantId);
    const ids = items.map((i) => i.id);
    const flat = items.find((i) => i.title === "Flat white")!;
    expect(
      await confirmItems(db, {
        tenantId: cafe.tenantId,
        actor: owner.id,
        itemIds: ids,
        pricesTicked: [],
      }),
    ).toEqual({ ok: false, error: "prices", unticked: [flat.id] });

    const r = await confirmItems(db, {
      tenantId: cafe.tenantId,
      actor: owner.id,
      itemIds: ids,
      pricesTicked: [flat.id],
    });
    expect(r).toMatchObject({ ok: true, confirmed: 8, type: "Café" });

    const { data: kb } = await db
      .from("kb_entries")
      .select("title, content, needs_check")
      .eq("tenant_id", cafe.tenantId)
      .order("title");
    expect(kb).toEqual([
      { title: "Address", content: "12 Harbour St", needs_check: false },
      {
        title: "Do you have parking?",
        content: "Yes, a free lot right behind us.",
        needs_check: false,
      },
      // The found fact was replaced by what the owner confirmed, and counts as checked.
      { title: "Opening hours", content: "Mon–Sun 7:00–18:00", needs_check: false },
      { title: "Prices", content: "Flat white: $4.50", needs_check: false },
      { title: "What we offer", content: "Sourdough loaf", needs_check: false },
    ]);
    const voice = await loadVoiceProfile(db, cafe.tenantId);
    expect(voice?.tone).toBe("Warm, short, one emoji at most");
    expect(voice?.examples).toHaveLength(3);
    const { data: t } = await db
      .from("tenants")
      .select("name, name_pending, ai_setup_reviewed_at")
      .eq("id", cafe.tenantId)
      .single();
    expect(t?.name).toBe("Harbour Bean Café");
    expect(t?.ai_setup_reviewed_at).not.toBeNull();
    expect(await loadToCheck(db, cafe.tenantId)).toEqual([]);
    const { data: audit } = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", cafe.tenantId)
      .eq("action", "ai_setup_confirmed")
      .single();
    expect(audit!.details).toMatchObject({ items: 8, prices: 1, answers: 1, voice: true });
  });

  it("after Looks right: the confirmed answer and the voice reach the draft prompt", async () => {
    // The jobs route embeds new answers; here the stub's vector stands in.
    await db
      .from("kb_entries")
      .update({ embedding: `[${vector.join(",")}]` })
      .eq("tenant_id", cafe.tenantId);
    const { llm, prompts } = stubLlm();
    await generateDraft(
      { db, llm },
      {
        tenantId: cafe.tenantId,
        businessName: "Harbour Bean Cafe",
        kind: "comment",
        category: "faq",
        text: "Do you have parking?",
        voice: await loadVoiceProfile(db, cafe.tenantId),
      },
    );
    expect(prompts[0].prompt).toMatch(/free lot right behind us/);
    expect(prompts[0].prompt).toMatch(/YOUR VOICE[\s\S]*Warm, short/);
    // The example's $40 is in the voice block, never in BUSINESS INFO.
    const info = prompts[0].prompt.slice(
      prompts[0].prompt.indexOf("BUSINESS INFO:"),
      prompts[0].prompt.indexOf("YOUR VOICE"),
    );
    expect(info).not.toContain("$40");
  });

  it("after the review, add_answer saves straight to business info again", async () => {
    expect(
      await call(claude, "add_answer", {
        question: "Do you have Wi-Fi?",
        answer: "Yes, ask at the counter.",
      }),
    ).toMatchObject({ status: "live", title: "Do you have Wi-Fi?" });
  });

  it("the AI staging again reopens the setup: add_answer and update_answer wait to be checked", async () => {
    expect(
      await call(claude, "save_business_info", { area: "Within 5 km of the harbour" }),
    ).toMatchObject({ status: "to_check" });
    expect(
      await call(claude, "add_answer", {
        question: "Do you sell gift cards?",
        answer: "Yes, any amount.",
      }),
    ).toEqual({ entry_id: null, title: "Do you sell gift cards?", status: "to_check" });
    const { data: wifi } = await db
      .from("kb_entries")
      .select("id, content")
      .eq("tenant_id", cafe.tenantId)
      .eq("title", "Do you have Wi-Fi?")
      .single();
    expect(
      await call(claude, "update_answer", {
        entry_id: wifi!.id,
        question: "Do you have Wi-Fi?",
        answer: "Yes, free, no password.",
      }),
    ).toEqual({ entry_id: wifi!.id, title: "Do you have Wi-Fi?", status: "to_check" });
    // The live answer stays as it was until the owner confirms.
    const { data: still } = await db
      .from("kb_entries")
      .select("content")
      .eq("id", wifi!.id)
      .single();
    expect(still!.content).toBe("Yes, ask at the counter.");
    const titles = (await loadToCheck(db, cafe.tenantId)).map((i) => i.title).sort();
    expect(titles).toEqual(
      ["Area you cover", "Do you have Wi-Fi?", "Do you sell gift cards?"].sort(),
    );
  });

  it("an item the AI writes again is a new one: Looks right on the screen shown before says it changed", async () => {
    const shown = await loadToCheck(db, cafe.tenantId);
    await call(claude, "save_business_info", { area: "Anywhere in the city" });
    const r = await confirmItems(db, {
      tenantId: cafe.tenantId,
      actor: owner.id,
      itemIds: shown.map((i) => i.id),
      pricesTicked: [],
    });
    expect(r).toEqual({ ok: false, error: "changed" });
    const now = await loadToCheck(db, cafe.tenantId);
    expect(now.find((i) => i.field === "area")?.content).toBe("Anywhere in the city");
    expect(now).toHaveLength(shown.length);
  });

  it("two Looks right at once save it once: the second says it changed", async () => {
    const items = await loadToCheck(db, cafe.tenantId);
    const args = {
      tenantId: cafe.tenantId,
      actor: owner.id,
      itemIds: items.map((i) => i.id),
      pricesTicked: items.filter((i) => i.price).map((i) => i.id),
    };
    const results = await Promise.all([confirmItems(db, args), confirmItems(db, args)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: "changed" }]);
    expect(await loadToCheck(db, cafe.tenantId)).toEqual([]);
    const { data: gift } = await db
      .from("kb_entries")
      .select("id")
      .eq("tenant_id", cafe.tenantId)
      .eq("title", "Do you sell gift cards?");
    expect(gift).toHaveLength(1);
  });

  it("at most 200 items wait: the AI is told to have the owner review first", async () => {
    const shop = await brand(owner.id, "Full Shop");
    const ai = { ...claude, brandIds: [shop.tenantId] };
    expect(await call(ai, "save_business_info", { name: "Full Shop" })).toMatchObject({
      status: "to_check",
    });
    const rows = Array.from({ length: 199 }, (_, n) => ({
      tenant_id: shop.tenantId,
      kind: "answer",
      title: `Question ${n}?`,
      content: "Yes.",
      source: "assistant",
      created_by: owner.id,
    }));
    const { error } = await db.from("setup_items").insert(rows);
    expect(error).toBeNull();
    expect(await call(ai, "add_answer", { question: "One more?", answer: "No room." })).toEqual({
      error: "invalid_input",
    });
    // Writing one that's already waiting again still works.
    expect(
      await call(ai, "add_answer", { question: "Question 3?", answer: "Changed." }),
    ).toMatchObject({ status: "to_check" });
  });
});
