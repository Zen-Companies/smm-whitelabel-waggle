import { describe, expect, it } from "vitest";
import {
  attributesFromZernio,
  attributesToZernio,
  hoursToZernio,
  listingFromZernio,
  locationDetailsSchema,
  mediaIdOf,
  photosFromZernio,
  priceFromZernio,
  priceToZernio,
  serviceFromZernio,
  serviceItemSchema,
  serviceToZernio,
  specialHoursToZernio,
} from "./google-listing";

describe("Google listing mapping (T88)", () => {
  it("reads hours, holiday hours, category and both kinds of service", () => {
    const data = locationDetailsSchema.parse({
      title: "Ace Plumbing",
      location: {
        mapsUri: "https://maps.google.com/?cid=9",
        reviewUrl: "https://g.page/r/x",
        isVerified: true,
      },
      categories: { primaryCategory: { name: "categories/gcid:plumber", displayName: "Plumber" } },
      regularHours: {
        periods: [
          { openDay: "MONDAY", openTime: "8:00", closeDay: "MONDAY", closeTime: "17:00" },
          { openDay: "FUNDAY", openTime: "08:00", closeTime: "17:00" },
        ],
      },
      specialHours: {
        specialHourPeriods: [
          { startDate: { year: 2026, month: 12, day: 25 }, closed: true },
          { startDate: { year: 2026, month: 12, day: 24 }, openTime: "09:00", closeTime: "12:00" },
        ],
      },
      serviceItems: [
        {
          freeFormServiceItem: {
            category: "categories/gcid:plumber",
            label: { displayName: "Pipe Repair", description: "Same day" },
          },
          price: { currencyCode: "USD", units: "150", nanos: 500000000 },
        },
        { structuredServiceItem: { serviceTypeId: "job_type_id:install_faucet" } },
        { freeFormServiceItem: { category: "x", label: {} } },
      ],
    });
    expect(listingFromZernio(data)).toEqual({
      name: "Ace Plumbing",
      verified: true,
      mapsUrl: "https://maps.google.com/?cid=9",
      reviewUrl: "https://g.page/r/x",
      category: { id: "categories/gcid:plumber", label: "Plumber" },
      hours: [{ day: "MONDAY", open: "08:00", close: "17:00" }],
      specialHours: [
        { date: "2026-12-25", closed: true, open: null, close: null },
        { date: "2026-12-24", closed: false, open: "09:00", close: "12:00" },
      ],
      services: [
        {
          kind: "free",
          category: "categories/gcid:plumber",
          name: "Pipe Repair",
          description: "Same day",
          price: { currency: "USD", amount: 150.5 },
        },
        {
          kind: "structured",
          serviceTypeId: "job_type_id:install_faucet",
          description: null,
          price: null,
        },
      ],
    });
  });

  it("no regularHours means no hours set (null), not closed every day", () => {
    expect(listingFromZernio(locationDetailsSchema.parse({ title: "X" })).hours).toBeNull();
    expect(
      listingFromZernio(locationDetailsSchema.parse({ regularHours: { periods: [] } })).hours,
    ).toEqual([]);
  });

  it("writes hours, running past midnight onto the next day", () => {
    expect(
      hoursToZernio([
        { day: "FRIDAY", open: "18:00", close: "02:00" },
        { day: "SUNDAY", open: "20:00", close: "01:00" },
        { day: "MONDAY", open: "00:00", close: "24:00" },
      ]),
    ).toEqual({
      periods: [
        { openDay: "FRIDAY", openTime: "18:00", closeDay: "SATURDAY", closeTime: "02:00" },
        { openDay: "SUNDAY", openTime: "20:00", closeDay: "MONDAY", closeTime: "01:00" },
        { openDay: "MONDAY", openTime: "00:00", closeDay: "MONDAY", closeTime: "24:00" },
      ],
    });
  });

  it("holiday hours past midnight end the next day; a 00:00 close is midnight (review fix)", () => {
    expect(
      specialHoursToZernio([
        { date: "2026-12-31", closed: false, open: "18:00", close: "02:00" },
        { date: "2027-01-05", closed: false, open: "10:00", close: "00:00" },
      ]).specialHourPeriods,
    ).toEqual([
      {
        startDate: { year: 2026, month: 12, day: 31 },
        endDate: { year: 2027, month: 1, day: 1 },
        openTime: "18:00",
        closeTime: "02:00",
      },
      {
        startDate: { year: 2027, month: 1, day: 5 },
        endDate: { year: 2027, month: 1, day: 5 },
        openTime: "10:00",
        closeTime: "24:00",
      },
    ]);
  });

  it("writes holiday hours as one-day periods", () => {
    expect(
      specialHoursToZernio([
        { date: "2026-12-25", closed: true, open: null, close: null },
        { date: "2027-01-02", closed: false, open: "10:00", close: "14:00" },
      ]),
    ).toEqual({
      specialHourPeriods: [
        {
          startDate: { year: 2026, month: 12, day: 25 },
          endDate: { year: 2026, month: 12, day: 25 },
          closed: true,
        },
        {
          startDate: { year: 2027, month: 1, day: 2 },
          endDate: { year: 2027, month: 1, day: 2 },
          openTime: "10:00",
          closeTime: "14:00",
        },
      ],
    });
  });

  it("prices round-trip through Google's units and nanos", () => {
    expect(priceToZernio({ currency: "USD", amount: 120.5 })).toEqual({
      currencyCode: "USD",
      units: "120",
      nanos: 500000000,
    });
    expect(priceToZernio({ currency: "USD", amount: 80 })).toEqual({
      currencyCode: "USD",
      units: "80",
    });
    expect(priceFromZernio({ currencyCode: "USD", units: "99", nanos: 990000000 })).toEqual({
      currency: "USD",
      amount: 99.99,
    });
    expect(priceFromZernio(null)).toBeNull();
  });

  it("a structured service goes back exactly as it came", () => {
    const item = { structuredServiceItem: { serviceTypeId: "job_type_id:drain_cleaning" } };
    const s = serviceFromZernio(serviceItemSchema.parse(item))!;
    expect(serviceToZernio(s)).toEqual(item);
  });

  it("photos keep the media id the delete needs", () => {
    expect(mediaIdOf("accounts/1/locations/2/media/AF1Qip")).toBe("AF1Qip");
    expect(
      photosFromZernio({
        mediaItems: [
          {
            name: "accounts/1/locations/2/media/m1",
            googleUrl: "https://lh3.googleusercontent.com/p",
            sourceUrl: null,
            thumbnailUrl: null,
            description: null,
            createTime: "2026-12-01T00:00:00Z",
            locationAssociation: { category: "EXTERIOR" },
          },
          {
            name: null,
            googleUrl: null,
            sourceUrl: null,
            thumbnailUrl: null,
            description: null,
            createTime: null,
            locationAssociation: null,
          },
        ],
      }),
    ).toEqual([
      {
        id: "m1",
        url: "https://lh3.googleusercontent.com/p",
        thumbnailUrl: "https://lh3.googleusercontent.com/p",
        category: "EXTERIOR",
        description: null,
        createdAt: "2026-12-01T00:00:00Z",
      },
    ]);
  });

  it("offers yes/no attributes only, with their current values", () => {
    expect(
      attributesFromZernio(
        {
          attributeMetadata: [
            {
              parent: "attributes/has_onsite_services",
              valueType: "BOOL",
              displayName: "Onsite services",
              groupDisplayName: "Service options",
              deprecated: false,
            },
            {
              parent: "attributes/pay_types",
              valueType: "REPEATED_ENUM",
              displayName: "Payments",
              groupDisplayName: null,
              deprecated: false,
            },
            {
              parent: "attributes/old",
              valueType: "BOOL",
              displayName: "Old",
              groupDisplayName: null,
              deprecated: true,
            },
            {
              parent: "attributes/has_wheelchair_accessible_entrance",
              valueType: "BOOL",
              displayName: "Wheelchair accessible entrance",
              groupDisplayName: "Accessibility",
              deprecated: null,
            },
          ],
        },
        { attributes: [{ name: "has_onsite_services", valueType: "BOOL", values: [true] }] },
      ),
    ).toEqual([
      {
        id: "has_onsite_services",
        label: "Onsite services",
        group: "Service options",
        value: true,
      },
      {
        id: "has_wheelchair_accessible_entrance",
        label: "Wheelchair accessible entrance",
        group: "Accessibility",
        value: null,
      },
    ]);
    expect(attributesToZernio([{ id: "has_onsite_services", value: false }])).toEqual({
      attributes: [{ name: "has_onsite_services", valueType: "BOOL", values: [false] }],
      attributeMask: "has_onsite_services",
    });
  });
});
