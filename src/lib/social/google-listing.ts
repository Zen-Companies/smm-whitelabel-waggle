import { z } from "zod";

// Google listing edits (T88, 12 Dec): what Waggle reads and writes on a Google Business Profile
// listing, in Waggle's own shapes, and the pure mapping to and from Zernio's. Zernio routes
// (docs.zernio.com/platforms/google-business, SDK @zernio/node 0.2.1369):
//   GET/PUT  /v1/accounts/{id}/gmb-location-details  (hours, holiday hours; updateMask)
//   GET/PUT  /v1/accounts/{id}/gmb-services          (PUT replaces the whole list)
//   GET/POST/DELETE /v1/accounts/{id}/gmb-media      (photos from a public URL)
//   GET      /v1/accounts/{id}/gmb-attribute-metadata, GET/PUT /gmb-attributes
//   GET/POST/PATCH/DELETE /v1/accounts/{id}/gmb-place-actions  (the Book button)

export const WEEKDAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** One opening on a weekday, "HH:MM" 24-hour. A close at or before the open runs past midnight. */
export interface HoursPeriod {
  day: Weekday;
  open: string;
  close: string;
}

/** A holiday or one-off day: closed, or open at other hours. `date` is YYYY-MM-DD. */
export interface SpecialDay {
  date: string;
  closed: boolean;
  open: string | null;
  close: string | null;
}

/** Money as Google stores it: a currency and an amount in the currency's units (two decimals). */
export interface ServicePrice {
  currency: string;
  amount: number;
}

/**
 * A service on the listing. `free` is one the owner typed (category = the listing's category);
 * `structured` is one picked from Google's own list: Waggle keeps it as it came (the whole list is
 * replaced on every write, so it must go back unchanged) and only lets the owner remove it.
 */
export type ListingService =
  | {
      kind: "free";
      category: string;
      name: string;
      description: string | null;
      price: ServicePrice | null;
    }
  | {
      kind: "structured";
      serviceTypeId: string;
      description: string | null;
      price: ServicePrice | null;
    };

export interface GoogleListing {
  name: string | null;
  /** Live on Google (Voice of Merchant). Unverified listings can't be edited. */
  verified: boolean;
  mapsUrl: string | null;
  reviewUrl: string | null;
  /** e.g. { id: "categories/gcid:plumber", label: "Plumber" }: new services go in it. */
  category: { id: string; label: string | null } | null;
  /** null: no hours on the listing. */
  hours: HoursPeriod[] | null;
  specialHours: SpecialDay[];
  services: ListingService[];
}

export const PHOTO_CATEGORIES = [
  "COVER",
  "PROFILE",
  "LOGO",
  "EXTERIOR",
  "INTERIOR",
  "AT_WORK",
  "TEAMS",
  "PRODUCT",
  "ADDITIONAL",
] as const;
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];

export interface ListingPhoto {
  /** The media item's id (last part of Google's resource name), for delete. */
  id: string;
  url: string | null;
  thumbnailUrl: string | null;
  category: string | null;
  description: string | null;
  createdAt: string | null;
}

/** A yes/no fact on the listing ("Wheelchair accessible entrance", "Online appointments"). */
export interface ListingAttribute {
  /** e.g. "has_wheelchair_accessible_entrance". */
  id: string;
  label: string;
  group: string | null;
  /** null: not set on the listing. */
  value: boolean | null;
}

export const BOOK_TYPES = ["APPOINTMENT", "ONLINE_APPOINTMENT"] as const;
export type BookType = (typeof BOOK_TYPES)[number];

export interface BookLink {
  /** Google's resource name (locations/…/placeActionLinks/…), for update and delete. */
  name: string;
  url: string;
  type: string;
}

// ---------- from Zernio ----------

const text = z
  .string()
  .nullish()
  .catch(null)
  .transform((v) => v?.trim() || null);

const priceSchema = z
  .object({
    currencyCode: z.string().nullish(),
    units: z.union([z.string(), z.number()]).nullish(),
    nanos: z.number().nullish(),
  })
  .nullish()
  .catch(null);

export function priceFromZernio(p: z.infer<typeof priceSchema>): ServicePrice | null {
  if (!p || (p.units == null && p.nanos == null)) return null;
  const units = Number(p.units ?? 0);
  if (!Number.isFinite(units)) return null;
  const amount = Math.round((units + (p.nanos ?? 0) / 1e9) * 100) / 100;
  return { currency: p.currencyCode || "USD", amount };
}

export function priceToZernio(p: ServicePrice) {
  const cents = Math.round(p.amount * 100);
  const units = Math.trunc(cents / 100);
  const nanos = (cents % 100) * 10_000_000;
  return { currencyCode: p.currency, units: String(units), ...(nanos ? { nanos } : {}) };
}

const timeSchema = z
  .string()
  .nullish()
  .catch(null)
  .transform((v) => (v && /^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, "0") : null));

export const serviceItemSchema = z.object({
  structuredServiceItem: z
    .object({ serviceTypeId: z.string(), description: text })
    .nullish()
    .catch(null),
  freeFormServiceItem: z
    .object({
      category: z.string().nullish(),
      label: z
        .object({ displayName: z.string().nullish(), description: text })
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  price: priceSchema,
});

export function serviceFromZernio(item: z.infer<typeof serviceItemSchema>): ListingService | null {
  const price = priceFromZernio(item.price);
  if (item.structuredServiceItem) {
    return {
      kind: "structured",
      serviceTypeId: item.structuredServiceItem.serviceTypeId,
      description: item.structuredServiceItem.description,
      price,
    };
  }
  const free = item.freeFormServiceItem;
  const name = free?.label?.displayName?.trim();
  if (!free || !name) return null;
  return {
    kind: "free",
    category: free.category ?? "",
    name,
    description: free.label?.description ?? null,
    price,
  };
}

export function serviceToZernio(s: ListingService) {
  const price = s.price ? { price: priceToZernio(s.price) } : {};
  if (s.kind === "structured") {
    return {
      structuredServiceItem: {
        serviceTypeId: s.serviceTypeId,
        ...(s.description ? { description: s.description } : {}),
      },
      ...price,
    };
  }
  return {
    freeFormServiceItem: {
      category: s.category,
      label: {
        displayName: s.name,
        ...(s.description ? { description: s.description } : {}),
      },
    },
    ...price,
  };
}

const dateSchema = z
  .object({ year: z.number(), month: z.number(), day: z.number() })
  .nullish()
  .catch(null);

const pad = (n: number) => String(n).padStart(2, "0");

export const locationDetailsSchema = z.object({
  title: text,
  location: z
    .object({
      name: text,
      mapsUri: text,
      reviewUrl: text,
      isVerified: z.boolean().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  categories: z
    .object({
      primaryCategory: z
        .object({ name: z.string().nullish(), displayName: text })
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  regularHours: z
    .object({
      periods: z
        .array(
          z.object({
            openDay: z.string().nullish(),
            openTime: timeSchema,
            closeDay: z.string().nullish(),
            closeTime: timeSchema,
          }),
        )
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  specialHours: z
    .object({
      specialHourPeriods: z
        .array(
          z.object({
            startDate: dateSchema,
            openTime: timeSchema,
            closeTime: timeSchema,
            closed: z.boolean().nullish().catch(null),
          }),
        )
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  serviceItems: z.array(serviceItemSchema).nullish().catch(null),
});

const isWeekday = (v: unknown): v is Weekday =>
  typeof v === "string" && (WEEKDAYS as readonly string[]).includes(v);

export function listingFromZernio(data: z.infer<typeof locationDetailsSchema>): GoogleListing {
  const periods = data.regularHours?.periods;
  const hours: HoursPeriod[] | null = periods
    ? periods.flatMap((p) =>
        isWeekday(p.openDay) && p.openTime
          ? [{ day: p.openDay, open: p.openTime, close: p.closeTime ?? "24:00" }]
          : [],
      )
    : null;
  const specialHours: SpecialDay[] = (data.specialHours?.specialHourPeriods ?? []).flatMap((p) =>
    p.startDate
      ? [
          {
            date: `${p.startDate.year}-${pad(p.startDate.month)}-${pad(p.startDate.day)}`,
            closed: !!p.closed || !p.openTime,
            open: p.closed ? null : p.openTime,
            close: p.closed ? null : p.closeTime,
          },
        ]
      : [],
  );
  const primary = data.categories?.primaryCategory;
  return {
    name: data.title ?? data.location?.name ?? null,
    verified: data.location?.isVerified ?? false,
    mapsUrl: data.location?.mapsUri ?? null,
    reviewUrl: data.location?.reviewUrl ?? null,
    category: primary?.name ? { id: primary.name, label: primary.displayName } : null,
    hours: periods ? hours : null,
    specialHours,
    services: (data.serviceItems ?? []).flatMap((s) => serviceFromZernio(s) ?? []),
  };
}

/** The day after `day` (a close at or before the open is on the next day). */
export function nextDay(day: Weekday): Weekday {
  return WEEKDAYS[(WEEKDAYS.indexOf(day) + 1) % 7];
}

export function hoursToZernio(hours: HoursPeriod[]) {
  return {
    periods: hours.map((h) => ({
      openDay: h.day,
      openTime: h.open,
      // "24:00" closes at the end of the same day; an earlier close runs past midnight.
      closeDay: h.close !== "24:00" && h.close <= h.open ? nextDay(h.day) : h.day,
      closeTime: h.close,
    })),
  };
}

/** The calendar day after YYYY-MM-DD, as Google's date object. */
function dayAfter(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year, month - 1, day + 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function specialHoursToZernio(days: SpecialDay[]) {
  return {
    specialHourPeriods: days.map((d) => {
      const [year, month, day] = d.date.split("-").map(Number);
      const date = { year, month, day };
      if (d.closed) return { startDate: date, endDate: date, closed: true };
      const close = d.close === "00:00" ? "24:00" : d.close;
      // Like weekly hours: a close at or before the open runs past midnight (review fix, 14 Dec).
      const overnight = !!close && !!d.open && close !== "24:00" && close <= d.open;
      return {
        startDate: date,
        endDate: overnight ? dayAfter(year, month, day) : date,
        openTime: d.open,
        closeTime: close,
      };
    }),
  };
}

export const mediaListSchema = z.object({
  mediaItems: z
    .array(
      z.object({
        name: z.string().nullish(),
        googleUrl: text,
        sourceUrl: text,
        thumbnailUrl: text,
        description: text,
        createTime: text,
        locationAssociation: z.object({ category: text }).nullish().catch(null),
      }),
    )
    .nullish()
    .catch(null),
});

/** Google's media name is accounts/…/locations/…/media/{id}; the delete takes the id. */
export const mediaIdOf = (name: string) => name.split("/").filter(Boolean).pop() ?? name;

export function photosFromZernio(data: z.infer<typeof mediaListSchema>): ListingPhoto[] {
  return (data.mediaItems ?? []).flatMap((m) =>
    m.name
      ? [
          {
            id: mediaIdOf(m.name),
            url: m.googleUrl ?? m.sourceUrl,
            thumbnailUrl: m.thumbnailUrl ?? m.googleUrl,
            category: m.locationAssociation?.category ?? null,
            description: m.description,
            createdAt: m.createTime,
          },
        ]
      : [],
  );
}

export const attributeMetadataSchema = z.object({
  attributeMetadata: z
    .array(
      z.object({
        parent: z.string().nullish(),
        valueType: z.string().nullish(),
        displayName: text,
        groupDisplayName: text,
        deprecated: z.boolean().nullish().catch(null),
      }),
    )
    .nullish()
    .catch(null),
});

export const attributeValuesSchema = z.object({
  attributes: z
    .array(
      z.object({
        name: z.string().nullish(),
        valueType: z.string().nullish(),
        values: z.array(z.unknown()).nullish().catch(null),
      }),
    )
    .nullish()
    .catch(null),
});

const attributeIdOf = (name: string) => name.replace(/^.*attributes\//, "");

/**
 * Yes/no attributes only (most of what a service business sets: accessibility, "onsite
 * services", "online appointments", payments). Enum and link attributes stay in Google.
 */
export function attributesFromZernio(
  meta: z.infer<typeof attributeMetadataSchema>,
  values: z.infer<typeof attributeValuesSchema>,
): ListingAttribute[] {
  const set = new Map<string, boolean>();
  for (const a of values.attributes ?? []) {
    if (!a.name) continue;
    const v = a.values?.[0];
    if (typeof v === "boolean") set.set(attributeIdOf(a.name), v);
  }
  return (meta.attributeMetadata ?? []).flatMap((m) =>
    m.parent && m.valueType === "BOOL" && !m.deprecated && m.displayName
      ? [
          {
            id: attributeIdOf(m.parent),
            label: m.displayName,
            group: m.groupDisplayName,
            value: set.get(attributeIdOf(m.parent)) ?? null,
          },
        ]
      : [],
  );
}

export function attributesToZernio(values: { id: string; value: boolean }[]) {
  return {
    attributes: values.map((v) => ({ name: v.id, valueType: "BOOL" as const, values: [v.value] })),
    attributeMask: values.map((v) => v.id).join(","),
  };
}

export const placeActionsSchema = z.object({
  placeActionLinks: z
    .array(z.object({ name: z.string().nullish(), uri: text, placeActionType: text }))
    .nullish()
    .catch(null),
});

export function bookLinksFromZernio(data: z.infer<typeof placeActionsSchema>): BookLink[] {
  return (data.placeActionLinks ?? []).flatMap((l) =>
    l.name && l.uri ? [{ name: l.name, url: l.uri, type: l.placeActionType ?? "" }] : [],
  );
}
