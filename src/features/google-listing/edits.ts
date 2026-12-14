import { z } from "zod";
import {
  BOOK_TYPES,
  PHOTO_CATEGORIES,
  WEEKDAYS,
  type BookLink,
  type GoogleListing,
  type HoursPeriod,
  type ListingAttribute,
  type ListingPhoto,
  type ListingService,
  type SpecialDay,
  type Weekday,
} from "@/lib/social/google-listing";

// Google listing edits (T88, 12 Dec). Pure: the one shape every edit takes (the Settings section
// and the AI-assistant tools both make one), its checks, and the plain words the owner confirms
// before anything is sent to Google.

export const NAME_MAX = 140;
export const DESCRIPTION_MAX = 300;
export const SERVICES_MAX = 100;
export const SPECIAL_DAYS_MAX = 50;

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Times are HH:MM, 24-hour (like 08:00 or 17:30).");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates are YYYY-MM-DD.");
const httpsUrl = z
  .url("That isn't a web address.")
  .max(2000)
  .refine((u) => u.startsWith("https://"), "The link must start with https://.");

const price = z
  .object({ currency: z.string().regex(/^[A-Z]{3}$/), amount: z.number().min(0).max(1_000_000) })
  .nullable();

const freeService = z.object({
  kind: z.literal("free"),
  category: z.string().min(1),
  name: z.string().trim().min(1).max(NAME_MAX),
  description: z.string().trim().max(DESCRIPTION_MAX).nullable(),
  price,
});
const structuredService = z.object({
  kind: z.literal("structured"),
  serviceTypeId: z.string().min(1),
  description: z.string().nullable(),
  price,
});

export const listingChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("hours"),
    hours: z.array(z.object({ day: z.enum(WEEKDAYS), open: time, close: time })).max(28),
  }),
  z.object({
    kind: z.literal("special_hours"),
    specialHours: z
      .array(
        z.object({
          date,
          closed: z.boolean(),
          open: time.nullable(),
          close: time.nullable(),
        }),
      )
      .max(SPECIAL_DAYS_MAX),
  }),
  z.object({
    kind: z.literal("services"),
    services: z
      .array(z.discriminatedUnion("kind", [freeService, structuredService]))
      .max(SERVICES_MAX),
  }),
  z.object({
    kind: z.literal("photo_add"),
    url: httpsUrl,
    category: z.enum(PHOTO_CATEGORIES),
    description: z.string().trim().max(DESCRIPTION_MAX).nullable(),
  }),
  z.object({ kind: z.literal("photo_remove"), photoId: z.string().min(1).max(200) }),
  z.object({
    kind: z.literal("attributes"),
    values: z
      .array(z.object({ id: z.string().regex(/^[a-z0-9_]+$/), value: z.boolean() }))
      .min(1)
      .max(50),
  }),
  z.object({
    kind: z.literal("book_link"),
    /** null takes the Book button off. */
    url: httpsUrl.nullable(),
    type: z.enum(BOOK_TYPES),
  }),
]);
export type ListingChange = z.infer<typeof listingChangeSchema>;

/** What the listing looks like now, as far as a change needs to describe and check itself. */
export interface ListingNow {
  listing: GoogleListing;
  photos: ListingPhoto[];
  attributes: ListingAttribute[];
  links: BookLink[];
}

export const DAY_LABEL: Record<Weekday, string> = {
  MONDAY: "Monday",
  TUESDAY: "Tuesday",
  WEDNESDAY: "Wednesday",
  THURSDAY: "Thursday",
  FRIDAY: "Friday",
  SATURDAY: "Saturday",
  SUNDAY: "Sunday",
};

/** "08:00" → "8 am", "17:30" → "5:30 pm", "24:00" → "midnight". */
export function timeLabel(t: string): string {
  if (t === "24:00" || t === "00:00") return "midnight";
  const [h, m] = t.split(":").map(Number);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}

function dayLine(hours: HoursPeriod[] | null, day: Weekday): string {
  if (!hours) return "not set";
  const open = hours.filter((h) => h.day === day).sort((a, b) => a.open.localeCompare(b.open));
  if (!open.length) return "closed";
  if (open.length === 1 && open[0].open === "00:00" && open[0].close === "24:00")
    return "open 24 hours";
  return open.map((h) => `${timeLabel(h.open)}–${timeLabel(h.close)}`).join(", ");
}

/** "May 25, 2027" from YYYY-MM-DD, without time zones moving the day. */
export function dateLabel(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[m - 1]} ${day}, ${y}`;
}

function specialLine(d: SpecialDay): string {
  return d.closed || !d.open || !d.close ? "closed" : `${timeLabel(d.open)}–${timeLabel(d.close)}`;
}

export function priceLabel(p: { currency: string; amount: number } | null): string {
  if (!p) return "no price";
  const amount = Number.isInteger(p.amount) ? String(p.amount) : p.amount.toFixed(2);
  return p.currency === "USD" ? `$${amount}` : `${amount} ${p.currency}`;
}

/** A structured service's id ("job_type_id:install_faucet") as words ("Install faucet"). */
export function serviceTypeLabel(id: string): string {
  const words = id.replace(/^.*:/, "").replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : id;
}

export const serviceName = (s: ListingService) =>
  s.kind === "free" ? s.name : serviceTypeLabel(s.serviceTypeId);

export const PHOTO_LABEL: Record<(typeof PHOTO_CATEGORIES)[number], string> = {
  COVER: "Cover photo",
  PROFILE: "Profile photo",
  LOGO: "Logo",
  EXTERIOR: "Outside",
  INTERIOR: "Inside",
  AT_WORK: "At work",
  TEAMS: "Team",
  PRODUCT: "Product",
  ADDITIONAL: "Other",
};

/**
 * The change in plain words, line by line, against the listing as it is now: what the owner
 * confirms before Waggle sends it. Empty when nothing would change.
 */
export function describeChange(change: ListingChange, now: ListingNow): string[] {
  switch (change.kind) {
    case "hours": {
      const lines: string[] = [];
      for (const day of WEEKDAYS) {
        const before = dayLine(now.listing.hours, day);
        const after = dayLine(change.hours, day);
        if (before !== after) lines.push(`${DAY_LABEL[day]}: ${before} → ${after}`);
      }
      return lines;
    }
    case "special_hours": {
      const before = new Map(now.listing.specialHours.map((d) => [d.date, specialLine(d)]));
      const after = new Map(change.specialHours.map((d) => [d.date, specialLine(d)]));
      const dates = [...new Set([...before.keys(), ...after.keys()])].sort();
      return dates.flatMap((d) => {
        const b = before.get(d);
        const a = after.get(d);
        if (b === a) return [];
        if (!a) return [`${dateLabel(d)}: remove (${b})`];
        if (!b) return [`${dateLabel(d)}: ${a}`];
        return [`${dateLabel(d)}: ${b} → ${a}`];
      });
    }
    case "services": {
      const key = (s: ListingService) =>
        `${serviceName(s)}|${s.description ?? ""}|${priceLabel(s.price)}`;
      const before = new Map(now.listing.services.map((s) => [serviceName(s), s]));
      const after = new Map(change.services.map((s) => [serviceName(s), s as ListingService]));
      const lines: string[] = [];
      for (const [name, s] of after) {
        const b = before.get(name);
        if (!b) lines.push(`Add “${name}” (${priceLabel(s.price)})`);
        else if (key(b) !== key(s)) {
          const parts = [
            priceLabel(b.price) !== priceLabel(s.price)
              ? `price ${priceLabel(b.price)} → ${priceLabel(s.price)}`
              : null,
            (b.description ?? "") !== (s.description ?? "") ? "new description" : null,
          ].filter(Boolean);
          lines.push(`Change “${name}”: ${parts.join(", ")}`);
        }
      }
      for (const name of before.keys()) if (!after.has(name)) lines.push(`Remove “${name}”`);
      return lines;
    }
    case "photo_add":
      return [
        `Add a photo as ${PHOTO_LABEL[change.category]}${change.description ? `: “${change.description}”` : ""}`,
      ];
    case "photo_remove": {
      const p = now.photos.find((x) => x.id === change.photoId);
      if (!p) return [];
      return [`Remove a photo${p.category ? ` (${categoryLabel(p.category)})` : ""}`];
    }
    case "attributes":
      return change.values.flatMap((v) => {
        const a = now.attributes.find((x) => x.id === v.id);
        if (!a || a.value === v.value) return [];
        return [`${a.label}: ${v.value ? "yes" : "no"}`];
      });
    case "book_link": {
      const current = bookLinkOf(now.links);
      if (!change.url) return current ? [`Take the Book button off (${current.url})`] : [];
      if (current?.url === change.url && current.type === change.type) return [];
      return [
        current
          ? `Book button: ${current.url} → ${change.url}`
          : `Add a Book button to ${change.url}`,
      ];
    }
  }
}

export function categoryLabel(category: string): string {
  return (PHOTO_LABEL as Record<string, string>)[category] ?? category.toLowerCase();
}

/** The listing's booking link (Google's "Book" button), if any. */
export function bookLinkOf(links: BookLink[]): BookLink | null {
  return links.find((l) => (BOOK_TYPES as readonly string[]).includes(l.type)) ?? null;
}

/**
 * Checks a change against the listing as it is: problems the owner can fix, or [] when it can go.
 * Zod has already checked the shapes.
 */
export function problemsWith(change: ListingChange, now: ListingNow): string[] {
  if (!now.listing.verified)
    return ["Google hasn't verified this listing yet, so it can't be changed from Waggle."];
  switch (change.kind) {
    case "hours": {
      const problems: string[] = [];
      for (const day of WEEKDAYS) {
        const spans = change.hours
          .filter((h) => h.day === day)
          .sort((a, b) => a.open.localeCompare(b.open));
        for (const [i, h] of spans.entries()) {
          if (h.open === h.close)
            problems.push(`${DAY_LABEL[day]}: opening and closing times are the same.`);
          const next = spans[i + 1];
          if (next && h.close > h.open && h.close !== "24:00" && next.open < h.close)
            problems.push(`${DAY_LABEL[day]}: two openings overlap.`);
        }
      }
      return problems;
    }
    case "special_hours": {
      const seen = new Set<string>();
      const problems: string[] = [];
      for (const d of change.specialHours) {
        if (seen.has(d.date)) problems.push(`${dateLabel(d.date)} is listed twice.`);
        seen.add(d.date);
        if (!d.closed && (!d.open || !d.close))
          problems.push(`${dateLabel(d.date)}: give opening and closing times, or mark it closed.`);
      }
      return problems;
    }
    case "services": {
      const names = change.services.map((s) => serviceName(s as ListingService).toLowerCase());
      const dup = names.find((n, i) => names.indexOf(n) !== i);
      // A structured service can only stay as it was (Google's own list; Waggle doesn't add them).
      const known = new Set(
        now.listing.services.flatMap((s) => (s.kind === "structured" ? [s.serviceTypeId] : [])),
      );
      const invented = change.services.find(
        (s) => s.kind === "structured" && !known.has(s.serviceTypeId),
      );
      return [
        ...(dup ? [`“${dup}” is listed twice.`] : []),
        ...(invented ? ["Services from Google's own list can be kept or removed, not added."] : []),
        ...(change.services.some((s) => s.kind === "free") && !now.listing.category
          ? ["This listing has no category on Google, so services can't be added."]
          : []),
      ];
    }
    case "photo_remove":
      return now.photos.some((p) => p.id === change.photoId)
        ? []
        : ["That photo isn't on the listing."];
    case "attributes": {
      const unknown = change.values.find((v) => !now.attributes.some((a) => a.id === v.id));
      return unknown ? [`Google doesn't offer “${unknown.id}” for this kind of business.`] : [];
    }
    default:
      return [];
  }
}

// ---------- from the Settings forms ----------

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Settings → Google listing → Hours: per day `closed-<DAY>` ("on" when closed) and
 * `open-<DAY>` / `close-<DAY>` (HH:MM). One opening a day; split days stay in Google for now.
 */
export function parseHoursForm(f: FormData): Parsed<HoursPeriod[]> {
  const hours: HoursPeriod[] = [];
  for (const day of WEEKDAYS) {
    if (f.get(`closed-${day}`) === "on") continue;
    const open = String(f.get(`open-${day}`) ?? "");
    const close = String(f.get(`close-${day}`) ?? "");
    const t = z.object({ open: time, close: time }).safeParse({ open, close });
    if (!t.success)
      return { ok: false, error: `${DAY_LABEL[day]}: pick an opening and closing time.` };
    hours.push({ day, open, close: close === "00:00" ? "24:00" : close });
  }
  return { ok: true, value: hours };
}

/** "$120", "120.50", "" (no price) → a price in the listing's currency. */
export function parsePrice(
  raw: string,
  currency = "USD",
): Parsed<{ currency: string; amount: number } | null> {
  const t = raw.replace(/[$,\s]/g, "");
  if (!t) return { ok: true, value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, error: `“${raw}” isn't a price.` };
  return { ok: true, value: { currency, amount: Number(t) } };
}

/**
 * The currency a price typed without one is in (review fix, 14 Dec): the service's own, else the
 * listing's (its first priced service), else US dollars.
 */
export function listingCurrency(services: ListingService[], own?: ListingService | null): string {
  return own?.price?.currency ?? services.find((s) => s.price)?.price?.currency ?? "USD";
}

export const LISTING_PARTS = [
  "hours",
  "special_hours",
  "services",
  "photo_add",
  "photo_remove",
  "attributes",
  "book_link",
] as const;
export type ListingPart = (typeof LISTING_PARTS)[number];

const rowsOf = (f: FormData) =>
  [...new Set([...f.keys()].flatMap((k) => (/^row-(\d+)$/.exec(k)?.[1] ? [k.slice(4)] : [])))]
    .map(Number)
    .sort((a, b) => a - b);

/**
 * One Settings form → one change. Rows are `row-<i>` markers with `<field>-<i>` inputs; a row
 * with `remove-<i>` = "on" is left out. Zod checks the result (listingChangeSchema).
 */
export function changeFromForm(f: FormData, now: ListingNow): Parsed<ListingChange> {
  const part = String(f.get("part") ?? "");
  const get = (k: string) => String(f.get(k) ?? "").trim();
  let raw: unknown;
  switch (part as ListingPart) {
    case "hours": {
      const h = parseHoursForm(f);
      if (!h.ok) return h;
      raw = { kind: "hours", hours: h.value };
      break;
    }
    case "special_hours":
      raw = {
        kind: "special_hours",
        specialHours: rowsOf(f).flatMap((i) => {
          if (f.get(`remove-${i}`) === "on" || !get(`date-${i}`)) return [];
          const closed = f.get(`closed-${i}`) === "on";
          return [
            {
              date: get(`date-${i}`),
              closed,
              open: closed ? null : get(`open-${i}`) || null,
              // A 00:00 close is the end of that day, like weekly hours (review fix, 14 Dec).
              close: closed
                ? null
                : get(`close-${i}`) === "00:00"
                  ? "24:00"
                  : get(`close-${i}`) || null,
            },
          ];
        }),
      };
      break;
    case "services": {
      const services: ListingService[] = [];
      for (const i of rowsOf(f)) {
        if (f.get(`remove-${i}`) === "on") continue;
        const typeId = get(`type-${i}`);
        const name = get(`name-${i}`);
        const own =
          now.listing.services.find((s) =>
            typeId
              ? s.kind === "structured" && s.serviceTypeId === typeId
              : s.kind === "free" && s.name === name,
          ) ?? null;
        const price = parsePrice(get(`price-${i}`), listingCurrency(now.listing.services, own));
        if (!price.ok) return price;
        if (typeId) {
          const kept = now.listing.services.find(
            (s) => s.kind === "structured" && s.serviceTypeId === typeId,
          );
          if (kept) services.push({ ...kept, price: price.value });
          continue;
        }
        if (!name) continue;
        services.push({
          kind: "free",
          category: now.listing.category?.id ?? "",
          name,
          description: get(`description-${i}`) || null,
          price: price.value,
        });
      }
      raw = { kind: "services", services };
      break;
    }
    case "photo_add":
      raw = {
        kind: "photo_add",
        url: get("url"),
        category: get("category"),
        description: get("description") || null,
      };
      break;
    case "photo_remove":
      raw = { kind: "photo_remove", photoId: get("photoId") };
      break;
    case "attributes":
      raw = {
        kind: "attributes",
        values: now.attributes.flatMap((a) => {
          const v = f.get(`attr-${a.id}`);
          const value = v === "yes" ? true : v === "no" ? false : null;
          return value === null || value === a.value ? [] : [{ id: a.id, value }];
        }),
      };
      if ((raw as { values: unknown[] }).values.length === 0)
        return { ok: false, error: "Nothing changed." };
      break;
    case "book_link":
      raw = {
        kind: "book_link",
        url: get("url") || null,
        // The form has no type: keep the current link's (review fix, 14 Dec).
        type:
          (get("type") || bookLinkOf(now.links)?.type) === "ONLINE_APPOINTMENT"
            ? "ONLINE_APPOINTMENT"
            : "APPOINTMENT",
      };
      break;
    default:
      return { ok: false, error: "Reload the page and try again." };
  }
  const parsed = listingChangeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  return { ok: true, value: parsed.data };
}
