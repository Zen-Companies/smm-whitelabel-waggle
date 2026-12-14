import { z } from "zod";
import {
  applyListingChange,
  bookLinkOf,
  describeChange,
  googleAccounts,
  listingChangeSchema,
  listingCurrency,
  loadListingNow,
  problemsWith,
  type GoogleAccount,
} from "@/features/google-listing";
import { writeAudit } from "@/lib/audit";
import { SocialProviderError } from "@/lib/social/types";
import { PHOTO_CATEGORIES, WEEKDAYS } from "@/lib/social/google-listing";
import { resolveBrand, ToolError, viaOf, type ToolContext } from "../context";
import { brandId, defineTool, PUBLIC_ACTION, READ } from "./define";
import { PREVIEW_ACTION } from "./post-draft";

// Google listing edits by AI assistants (T88, 12 Dec), the create_post pattern: get_google_listing
// reads; preview_listing_change checks one change, stores exactly it and returns the plain-words
// summary with a one-time confirmation; apply_listing_change sends that stored change once,
// after the owner said yes, within 30 minutes, for the same login and assistant.

const PREVIEW_TTL_MS = 30 * 60_000;

const accountInput = z
  .uuid()
  .optional()
  .describe(
    "account_id of the brand's Google Business Profile account from list_brands. May be left out when the brand has one.",
  );

async function pickGoogle(ctx: ToolContext, tenantId: string, accountId?: string) {
  const accounts = await googleAccounts(ctx.db, tenantId);
  const account: GoogleAccount | undefined = accountId
    ? accounts.find((a) => a.id === accountId)
    : accounts.length === 1
      ? accounts[0]
      : undefined;
  if (!account) {
    throw new ToolError(
      accounts.length ? "invalid_input" : "not_found",
      accounts.length
        ? "This brand has several Google listings: pass account_id from list_brands."
        : "This brand has no Google Business Profile connected. The owner connects it in Waggle Settings → Connected accounts.",
    );
  }
  return account;
}

const providerFailed = (error: unknown): never => {
  if (error instanceof ToolError) throw error;
  throw new ToolError(
    "provider_failed",
    error instanceof SocialProviderError && error.details.status === 403
      ? "Google didn't allow this change for this listing."
      : "Couldn't reach Google right now. Try again in a moment.",
  );
};

export const getGoogleListing = defineTool({
  name: "get_google_listing",
  title: "Read the Google listing",
  description:
    "The brand's Google Business Profile listing as it is now: weekly hours, holiday hours, services with prices, photos, yes/no attributes (like 'Online appointments') and the Book button's link. Read it before preview_listing_change. Times are 24-hour HH:MM; a close at or before the open runs past midnight.",
  access: "read",
  annotations: READ,
  wraps: "google-listing.loadListingNow",
  input: z.object({ brand_id: brandId, account_id: accountInput }),
  output: z.object({
    name: z.string().nullable(),
    verified: z.boolean(),
    maps_url: z.string().nullable(),
    review_url: z.string().nullable(),
    category: z.string().nullable(),
    hours: z.array(z.object({ day: z.string(), open: z.string(), close: z.string() })).nullable(),
    special_hours: z.array(
      z.object({
        date: z.string(),
        closed: z.boolean(),
        open: z.string().nullable(),
        close: z.string().nullable(),
      }),
    ),
    services: z.array(
      z.object({
        kind: z.enum(["free", "structured"]),
        name: z.string(),
        service_type_id: z.string().nullable(),
        description: z.string().nullable(),
        price: z.object({ currency: z.string(), amount: z.number() }).nullable(),
      }),
    ),
    photos: z.array(
      z.object({
        photo_id: z.string(),
        url: z.string().nullable(),
        category: z.string().nullable(),
      }),
    ),
    attributes: z.array(
      z.object({ id: z.string(), label: z.string(), value: z.boolean().nullable() }),
    ),
    book_url: z.string().nullable(),
  }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    const account = await pickGoogle(ctx, tenantId, input.account_id);
    const now = await loadListingNow(ctx.social(), account.zernioAccountId).catch(providerFailed);
    const { listing } = now;
    return {
      name: listing.name,
      verified: listing.verified,
      maps_url: listing.mapsUrl,
      review_url: listing.reviewUrl,
      category: listing.category?.label ?? null,
      hours: listing.hours,
      special_hours: listing.specialHours,
      services: listing.services.map((s) => ({
        kind: s.kind,
        name: s.kind === "free" ? s.name : s.serviceTypeId,
        service_type_id: s.kind === "structured" ? s.serviceTypeId : null,
        description: s.description,
        price: s.price,
      })),
      photos: now.photos.map((p) => ({ photo_id: p.id, url: p.url, category: p.category })),
      attributes: now.attributes.map((a) => ({ id: a.id, label: a.label, value: a.value })),
      book_url: bookLinkOf(now.links)?.url ?? null,
    };
  },
});

// What an assistant sends: one object with a kind and the fields that kind needs (flat, so every
// host and the staff docs can show it); services by name (the listing's category is filled in).
const changeInput = z
  .object({
    kind: z
      .enum([
        "hours",
        "special_hours",
        "services",
        "photo_add",
        "photo_remove",
        "attributes",
        "book_link",
      ])
      .describe("Which part of the listing to change; send only the fields that part uses."),
    hours: z
      .array(z.object({ day: z.enum(WEEKDAYS), open: z.string(), close: z.string() }))
      .optional()
      .describe(
        "hours: every opening for the whole week, HH:MM 24-hour; a day left out is closed.",
      ),
    special_hours: z
      .array(
        z.object({
          date: z.string().describe("YYYY-MM-DD"),
          closed: z.boolean(),
          open: z.string().nullable().default(null),
          close: z.string().nullable().default(null),
        }),
      )
      .optional()
      .describe(
        "special_hours: every holiday or one-off day to keep, the full list; one left out is removed.",
      ),
    services: z
      .array(
        z.object({
          name: z
            .string()
            .describe("A service name, or a structured service's service_type_id to keep it."),
          description: z.string().nullable().default(null),
          price: z
            .object({
              currency: z
                .string()
                .optional()
                .describe("ISO code like USD; left out, the listing's own currency."),
              amount: z.number(),
            })
            .nullable()
            .default(null),
        }),
      )
      .optional()
      .describe("services: the full list (Google replaces it whole); one left out is removed."),
    url: z
      .string()
      .nullable()
      .optional()
      .describe(
        "photo_add: a public https link to the photo. book_link: the booking page (https), or null to take the Book button off.",
      ),
    category: z.enum(PHOTO_CATEGORIES).optional().describe("photo_add: where the photo shows."),
    description: z.string().nullable().optional().describe("photo_add: an optional description."),
    photo_id: z.string().optional().describe("photo_remove: photo_id from get_google_listing."),
    values: z
      .array(z.object({ id: z.string(), value: z.boolean() }))
      .optional()
      .describe("attributes: attribute ids from get_google_listing and yes (true) or no (false)."),
  })
  .describe("One change to the listing.");

export const previewListingChange = defineTool({
  name: "preview_listing_change",
  title: "Preview a Google listing change",
  description:
    "Step 1 of changing the Google listing (call get_google_listing first). Checks one change (weekly hours, holiday hours, services, add or remove a photo, yes/no attributes, or the Book button) and returns what would change, in plain words, with a one-time confirmation. Nothing is sent to Google. Show the owner the summary exactly as returned and ask them to approve it; only then call apply_listing_change. Use only facts the owner gave you or that are in the business info (search_knowledge): never invent hours, prices or services.",
  access: "act",
  ability: "brand.settings",
  annotations: PREVIEW_ACTION,
  wraps: "listing_change_previews (then google-listing.applyListingChange)",
  input: z.object({ brand_id: brandId, account_id: accountInput, change: changeInput }),
  output: z.object({
    confirmation: z.uuid(),
    expires_at: z.string(),
    summary: z.array(z.string()),
    next_step: z.string(),
  }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    const account = await pickGoogle(ctx, tenantId, input.account_id);
    // Strict: a preview is never built on a list that only failed to load (review fix, 14 Dec).
    const current = await loadListingNow(ctx.social(), account.zernioAccountId, undefined, {
      strict: true,
    }).catch(providerFailed);

    const c = input.change;
    const bookType =
      bookLinkOf(current.links)?.type === "ONLINE_APPOINTMENT"
        ? "ONLINE_APPOINTMENT"
        : "APPOINTMENT";
    const raw = {
      hours: { kind: c.kind, hours: c.hours },
      special_hours: { kind: c.kind, specialHours: c.special_hours },
      services: {
        kind: c.kind,
        services: c.services?.map((s) => {
          const kept = current.listing.services.find(
            (x) => x.kind === "structured" && x.serviceTypeId === s.name,
          );
          const own =
            kept ??
            current.listing.services.find((x) => x.kind === "free" && x.name === s.name) ??
            null;
          // A price without a currency is in the service's or the listing's (review fix, 14 Dec).
          const price = s.price
            ? {
                currency: s.price.currency ?? listingCurrency(current.listing.services, own),
                amount: s.price.amount,
              }
            : null;
          return kept
            ? { ...kept, price: price ?? kept.price }
            : {
                kind: "free" as const,
                category: current.listing.category?.id ?? "",
                name: s.name,
                description: s.description,
                price,
              };
        }),
      },
      photo_add: {
        kind: c.kind,
        url: c.url,
        category: c.category,
        description: c.description ?? null,
      },
      photo_remove: { kind: c.kind, photoId: c.photo_id },
      attributes: { kind: c.kind, values: c.values },
      book_link: { kind: c.kind, url: c.url ?? null, type: bookType },
    }[c.kind];
    const parsed = listingChangeSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ToolError("invalid_input", `${issue.path.join(".")}: ${issue.message}`);
    }
    const change = parsed.data;
    const problems = problemsWith(change, current);
    if (problems.length) throw new ToolError("invalid_input", problems.join(" "));
    const summary = describeChange(change, current);
    if (!summary.length)
      throw new ToolError("invalid_input", "That's already how the listing is: nothing to change.");

    const now = ctx.now?.() ?? new Date();
    const expires = new Date(now.getTime() + PREVIEW_TTL_MS);
    const { data, error } = await ctx.db
      .from("listing_change_previews")
      .insert({
        tenant_id: tenantId,
        created_by: ctx.principal.userId,
        client_id: ctx.principal.clientId,
        social_account_id: account.id,
        change,
        summary,
        expires_at: expires.toISOString(),
      })
      .select("id")
      .single();
    if (error || !data) throw new ToolError("unavailable", "Couldn't save the preview. Try again.");
    await writeAudit(ctx.db, {
      tenantId,
      action: "google_listing_change_previewed",
      actor: ctx.principal.userId,
      details: { previewId: data.id, part: change.kind, via: viaOf(ctx.principal) },
    });
    return {
      confirmation: data.id,
      expires_at: expires.toISOString(),
      summary,
      next_step:
        "Show the owner this summary and ask them to approve it. Only after they say yes, call apply_listing_change with this confirmation (valid 30 minutes, once). To change anything, make a new preview.",
    };
  },
});

export const applyListingChangeTool = defineTool({
  name: "apply_listing_change",
  title: "Apply an approved Google listing change",
  description:
    "Step 2: sends exactly the change preview_listing_change showed to Google, once. Call it only after the owner approved that summary in this conversation; never on your own. The listing is checked again first; if it changed in Google since the preview, make a new preview.",
  access: "act",
  ability: "brand.settings",
  annotations: PUBLIC_ACTION,
  wraps: "google-listing.applyListingChange",
  input: z.object({
    brand_id: brandId,
    confirmation: z
      .uuid()
      .describe("confirmation from preview_listing_change, after the owner approved it."),
  }),
  output: z.object({ applied: z.literal(true), changes: z.array(z.string()) }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    const now = ctx.now?.() ?? new Date();
    // Claim atomically: this brand, person and assistant, unused, unexpired.
    const { data: claimed } = await ctx.db
      .from("listing_change_previews")
      .update({ used_at: now.toISOString() })
      .eq("id", input.confirmation)
      .eq("tenant_id", tenantId)
      .eq("created_by", ctx.principal.userId)
      .eq("client_id", ctx.principal.clientId)
      .is("used_at", null)
      .gt("expires_at", now.toISOString())
      .select("*")
      .maybeSingle();
    if (!claimed) {
      const { data: seen } = await ctx.db
        .from("listing_change_previews")
        .select("used_at")
        .eq("id", input.confirmation)
        .eq("tenant_id", tenantId)
        .eq("created_by", ctx.principal.userId)
        .eq("client_id", ctx.principal.clientId)
        .maybeSingle();
      throw new ToolError(
        seen?.used_at ? "already_decided" : "invalid_input",
        seen?.used_at
          ? "This change was already applied. Call get_google_listing to see the listing."
          : seen
            ? "This preview expired (30 minutes). Make a new one and show it to the owner again."
            : "No preview with this confirmation for this brand. Call preview_listing_change first.",
      );
    }
    const account = (await googleAccounts(ctx.db, tenantId)).find(
      (a) => a.id === claimed.social_account_id,
    );
    if (!account) throw new ToolError("not_found", "That Google listing isn't connected any more.");
    const change = listingChangeSchema.parse(claimed.change);
    const approved = z.array(z.string()).parse(claimed.summary);
    // Google failing or timing out sends nothing: the confirmation is released so the same
    // approved change can be tried again (review fix, 14 Dec).
    const release = () =>
      ctx.db
        .from("listing_change_previews")
        .update({ used_at: null })
        .eq("id", claimed.id)
        .eq("used_at", now.toISOString());
    let r;
    try {
      r = await applyListingChange(
        { db: ctx.db, social: ctx.social() },
        {
          tenantId,
          account,
          change,
          actor: ctx.principal.userId,
          approved,
          via: { ...viaOf(ctx.principal), previewId: claimed.id },
        },
      );
    } catch (error) {
      await release();
      return providerFailed(error);
    }
    if (!r.ok) {
      throw new ToolError(
        "invalid_input",
        r.error === "nothing_to_change"
          ? "The listing already looks like this now: nothing was sent."
          : r.error === "changed"
            ? "The listing changed in Google since the preview, so the approved summary no longer matches: nothing was sent. Make a new preview and show it to the owner again."
            : `The listing changed since the preview: ${r.problems.join(" ")} Make a new preview.`,
      );
    }
    return { applied: true as const, changes: r.lines };
  },
});

export const GOOGLE_LISTING_TOOLS = [
  getGoogleListing,
  previewListingChange,
  applyListingChangeTool,
];
