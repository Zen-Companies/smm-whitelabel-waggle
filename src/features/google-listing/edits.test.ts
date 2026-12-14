import { describe, expect, it } from "vitest";
import type { GoogleListing } from "@/lib/social/google-listing";
import {
  changeFromForm,
  describeChange,
  listingChangeSchema,
  parseHoursForm,
  parsePrice,
  problemsWith,
  serviceTypeLabel,
  timeLabel,
  type ListingNow,
} from "./edits";

const listing: GoogleListing = {
  name: "Ace Plumbing",
  verified: true,
  mapsUrl: null,
  reviewUrl: null,
  category: { id: "categories/gcid:plumber", label: "Plumber" },
  hours: [
    { day: "MONDAY", open: "08:00", close: "17:00" },
    { day: "TUESDAY", open: "08:00", close: "17:00" },
  ],
  specialHours: [{ date: "2026-12-25", closed: true, open: null, close: null }],
  services: [
    {
      kind: "free",
      category: "categories/gcid:plumber",
      name: "Pipe repair",
      description: null,
      price: { currency: "USD", amount: 150 },
    },
    {
      kind: "structured",
      serviceTypeId: "job_type_id:install_faucet",
      description: null,
      price: null,
    },
  ],
};
const now: ListingNow = {
  listing,
  photos: [
    {
      id: "m1",
      url: "https://x",
      thumbnailUrl: null,
      category: "EXTERIOR",
      description: null,
      createdAt: null,
    },
  ],
  attributes: [
    { id: "has_onsite_services", label: "Onsite services", group: null, value: true },
    { id: "has_online_appointments", label: "Online appointments", group: null, value: null },
  ],
  links: [
    {
      name: "locations/1/placeActionLinks/1",
      url: "https://book.example.com",
      type: "APPOINTMENT",
    },
  ],
};

const form = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, val] of Object.entries(v)) f.set(k, val);
  return f;
};

describe("Google listing edits (T88)", () => {
  it("says hours in plain words", () => {
    expect(timeLabel("08:00")).toBe("8 am");
    expect(timeLabel("17:30")).toBe("5:30 pm");
    expect(timeLabel("12:00")).toBe("12 pm");
    expect(timeLabel("24:00")).toBe("midnight");
  });

  it("describes only the days that change", () => {
    expect(
      describeChange(
        {
          kind: "hours",
          hours: [
            { day: "MONDAY", open: "07:00", close: "17:00" },
            { day: "TUESDAY", open: "08:00", close: "17:00" },
            { day: "SATURDAY", open: "09:00", close: "13:00" },
          ],
        },
        now,
      ),
    ).toEqual(["Monday: 8 am–5 pm → 7 am–5 pm", "Saturday: closed → 9 am–1 pm"]);
  });

  it("describes holiday hours added, changed and removed", () => {
    expect(
      describeChange(
        {
          kind: "special_hours",
          specialHours: [{ date: "2026-12-24", closed: false, open: "09:00", close: "12:00" }],
        },
        now,
      ),
    ).toEqual(["Dec 24, 2026: 9 am–12 pm", "Dec 25, 2026: remove (closed)"]);
  });

  it("describes services added, changed and removed; keeps Google's own ones by name", () => {
    expect(
      describeChange(
        {
          kind: "services",
          services: [
            {
              kind: "free",
              category: "categories/gcid:plumber",
              name: "Pipe repair",
              description: null,
              price: { currency: "USD", amount: 175 },
            },
            {
              kind: "free",
              category: "categories/gcid:plumber",
              name: "Drain cleaning",
              description: null,
              price: null,
            },
          ],
        },
        now,
      ),
    ).toEqual([
      "Change “Pipe repair”: price $150 → $175",
      "Add “Drain cleaning” (no price)",
      "Remove “Install faucet”",
    ]);
    expect(serviceTypeLabel("job_type_id:install_faucet")).toBe("Install faucet");
  });

  it("describes the Book button", () => {
    expect(
      describeChange(
        { kind: "book_link", url: "https://cal.example.com/ace", type: "APPOINTMENT" },
        now,
      ),
    ).toEqual(["Book button: https://book.example.com → https://cal.example.com/ace"]);
    expect(describeChange({ kind: "book_link", url: null, type: "APPOINTMENT" }, now)).toEqual([
      "Take the Book button off (https://book.example.com)",
    ]);
    expect(
      describeChange(
        { kind: "book_link", url: "https://book.example.com", type: "APPOINTMENT" },
        now,
      ),
    ).toEqual([]);
    expect(
      describeChange(
        { kind: "book_link", url: "https://cal.example.com", type: "APPOINTMENT" },
        { ...now, links: [] },
      ),
    ).toEqual(["Add a Book button to https://cal.example.com"]);
  });

  it("describes attributes and photos", () => {
    expect(
      describeChange(
        {
          kind: "attributes",
          values: [
            { id: "has_onsite_services", value: true },
            { id: "has_online_appointments", value: true },
          ],
        },
        now,
      ),
    ).toEqual(["Online appointments: yes"]);
    expect(describeChange({ kind: "photo_remove", photoId: "m1" }, now)).toEqual([
      "Remove a photo (Outside)",
    ]);
    expect(
      describeChange(
        { kind: "photo_add", url: "https://x/a.jpg", category: "AT_WORK", description: "New van" },
        now,
      ),
    ).toEqual(["Add a photo as At work: “New van”"]);
  });

  it("refuses an unverified listing, overlaps, duplicates and invented Google services", () => {
    expect(
      problemsWith(
        { kind: "photo_remove", photoId: "m1" },
        { ...now, listing: { ...listing, verified: false } },
      ),
    ).toHaveLength(1);
    expect(
      problemsWith(
        {
          kind: "hours",
          hours: [
            { day: "MONDAY", open: "08:00", close: "12:00" },
            { day: "MONDAY", open: "11:00", close: "17:00" },
          ],
        },
        now,
      ),
    ).toEqual(["Monday: two openings overlap."]);
    expect(
      problemsWith(
        {
          kind: "special_hours",
          specialHours: [
            { date: "2026-12-24", closed: false, open: null, close: null },
            { date: "2026-12-24", closed: true, open: null, close: null },
          ],
        },
        now,
      ),
    ).toHaveLength(2);
    expect(
      problemsWith(
        {
          kind: "services",
          services: [
            {
              kind: "structured",
              serviceTypeId: "job_type_id:made_up",
              description: null,
              price: null,
            },
          ],
        },
        now,
      ),
    ).toEqual(["Services from Google's own list can be kept or removed, not added."]);
    expect(
      problemsWith({ kind: "attributes", values: [{ id: "has_pool", value: true }] }, now),
    ).toHaveLength(1);
    expect(problemsWith({ kind: "photo_remove", photoId: "nope" }, now)).toHaveLength(1);
  });

  it("only takes https links and known photo kinds", () => {
    expect(
      listingChangeSchema.safeParse({ kind: "book_link", url: "http://x.com", type: "APPOINTMENT" })
        .success,
    ).toBe(false);
    expect(
      listingChangeSchema.safeParse({
        kind: "photo_add",
        url: "https://x.com/a.jpg",
        category: "MENU",
        description: null,
      }).success,
    ).toBe(false);
  });

  it("reads the hours form; a closed day has no opening", () => {
    expect(
      parseHoursForm(
        form({
          "open-MONDAY": "08:00",
          "close-MONDAY": "17:00",
          "closed-TUESDAY": "on",
          "open-WEDNESDAY": "22:00",
          "close-WEDNESDAY": "00:00",
          "closed-THURSDAY": "on",
          "closed-FRIDAY": "on",
          "closed-SATURDAY": "on",
          "closed-SUNDAY": "on",
        }),
      ),
    ).toEqual({
      ok: true,
      value: [
        { day: "MONDAY", open: "08:00", close: "17:00" },
        { day: "WEDNESDAY", open: "22:00", close: "24:00" },
      ],
    });
    expect(parseHoursForm(form({ "open-MONDAY": "08:00" }))).toEqual({
      ok: false,
      error: "Monday: pick an opening and closing time.",
    });
  });

  it("reads prices", () => {
    expect(parsePrice("$1,200")).toEqual({ ok: true, value: { currency: "USD", amount: 1200 } });
    expect(parsePrice("99.5")).toEqual({ ok: true, value: { currency: "USD", amount: 99.5 } });
    expect(parsePrice("")).toEqual({ ok: true, value: null });
    expect(parsePrice("call us").ok).toBe(false);
  });
});

describe("changeFromForm (T88)", () => {
  it("services: keeps Google's own by id, adds typed ones in the listing's category, drops removed rows", () => {
    const r = changeFromForm(
      form({
        part: "services",
        "row-0": "1",
        "name-0": "Pipe repair",
        "price-0": "$175",
        "row-1": "1",
        "type-1": "job_type_id:install_faucet",
        "remove-1": "on",
        "row-2": "1",
        "name-2": "Water heaters",
        "description-2": "Install and repair",
        "price-2": "",
        "row-3": "1",
        "name-3": "",
      }),
      now,
    );
    expect(r).toEqual({
      ok: true,
      value: {
        kind: "services",
        services: [
          {
            kind: "free",
            category: "categories/gcid:plumber",
            name: "Pipe repair",
            description: null,
            price: { currency: "USD", amount: 175 },
          },
          {
            kind: "free",
            category: "categories/gcid:plumber",
            name: "Water heaters",
            description: "Install and repair",
            price: null,
          },
        ],
      },
    });
  });

  it("holiday hours: closed days have no times", () => {
    expect(
      changeFromForm(
        form({
          part: "special_hours",
          "row-0": "1",
          "date-0": "2026-12-25",
          "closed-0": "on",
          "open-0": "09:00",
        }),
        now,
      ),
    ).toEqual({
      ok: true,
      value: {
        kind: "special_hours",
        specialHours: [{ date: "2026-12-25", closed: true, open: null, close: null }],
      },
    });
  });

  it("attributes: only the ones that change; none is an error", () => {
    expect(
      changeFromForm(
        form({
          part: "attributes",
          "attr-has_onsite_services": "yes",
          "attr-has_online_appointments": "yes",
        }),
        now,
      ),
    ).toEqual({
      ok: true,
      value: { kind: "attributes", values: [{ id: "has_online_appointments", value: true }] },
    });
    expect(
      changeFromForm(form({ part: "attributes", "attr-has_onsite_services": "yes" }), now),
    ).toEqual({
      ok: false,
      error: "Nothing changed.",
    });
  });

  it("book link: empty takes it off; http is refused", () => {
    expect(changeFromForm(form({ part: "book_link", url: "" }), now)).toEqual({
      ok: true,
      value: { kind: "book_link", url: null, type: "APPOINTMENT" },
    });
    expect(changeFromForm(form({ part: "book_link", url: "http://x.com" }), now)).toEqual({
      ok: false,
      error: "The link must start with https://.",
    });
  });
});

describe("review fixes (14 Dec)", () => {
  it("a price typed on a non-dollar listing keeps the listing's currency", () => {
    const gbp: ListingNow = {
      ...now,
      listing: {
        ...listing,
        services: [
          {
            kind: "free",
            category: "categories/gcid:plumber",
            name: "Pipe repair",
            description: null,
            price: { currency: "GBP", amount: 120 },
          },
        ],
      },
    };
    const r = changeFromForm(
      form({
        part: "services",
        "row-0": "1",
        "name-0": "Pipe repair",
        "price-0": "120",
        "row-1": "1",
        "name-1": "Boiler check",
        "price-1": "80",
      }),
      gbp,
    );
    expect(r.ok && r.value.kind === "services" && r.value.services.map((x) => x.price)).toEqual([
      { currency: "GBP", amount: 120 },
      { currency: "GBP", amount: 80 },
    ]);
    expect(r.ok && describeChange(r.value, gbp)).toEqual(["Add “Boiler check” (80 GBP)"]);
  });

  it("saving the Book button keeps an online-appointment link's type", () => {
    const online: ListingNow = {
      ...now,
      links: [{ ...now.links[0], type: "ONLINE_APPOINTMENT" }],
    };
    const r = changeFromForm(form({ part: "book_link", url: now.links[0].url }), online);
    expect(r.ok && r.value).toEqual({
      kind: "book_link",
      url: now.links[0].url,
      type: "ONLINE_APPOINTMENT",
    });
    expect(r.ok && describeChange(r.value, online)).toEqual([]);
  });

  it("a holiday closing at 00:00 is midnight, not before the opening", () => {
    const r = changeFromForm(
      form({
        part: "special_hours",
        "row-0": "1",
        "date-0": "2027-01-05",
        "open-0": "10:00",
        "close-0": "00:00",
      }),
      now,
    );
    expect(r.ok && r.value.kind === "special_hours" && r.value.specialHours[0].close).toBe("24:00");
  });
});
