import { describe, expect, it, vi } from "vitest";
import { createGhlClient, ghlConfig, GhlError, rateLimitWaitMs, upsertBody } from "./client";

const config = { token: "pit-test", locationId: "loc1" };

describe("ghlConfig", () => {
  it("needs both the token and the sub-account", () => {
    expect(ghlConfig({ GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l" })).toEqual({
      token: "t",
      locationId: "l",
    });
    expect(ghlConfig({ GHL_PRIVATE_TOKEN: "t" })).toBeNull();
  });
});

describe("upsertBody", () => {
  it("carries the phone and SMS Do Not Disturb, never SMS without a phone (2 Dec)", () => {
    const withPhone = upsertBody("loc1", {
      email: "a@b.c",
      fields: {},
      phone: "+15552018890",
      smsDnd: { status: "active", message: "No SMS consent at sign-up" },
    });
    expect(withPhone).toMatchObject({
      phone: "+15552018890",
      dndSettings: { SMS: { status: "active", message: "No SMS consent at sign-up" } },
    });
    const noDnd = upsertBody("loc1", { email: "a@b.c", fields: {}, phone: "+15552018890" });
    expect(noDnd).not.toHaveProperty("dndSettings");
    const noPhone = upsertBody("loc1", {
      email: "a@b.c",
      fields: {},
      smsDnd: { status: "inactive" },
    });
    expect(noPhone).not.toHaveProperty("phone");
    expect(noPhone).not.toHaveProperty("dndSettings");
  });

  it("sends fields by their plain key (HighLevel ignores `contact.` keys) and never tags", () => {
    const body = upsertBody("loc1", {
      email: "ana@cafe.com",
      name: "Ana Cruz",
      fields: { waggle_plan: "team", waggle_founding: "true" },
    });
    expect(body).toEqual({
      locationId: "loc1",
      email: "ana@cafe.com",
      name: "Ana Cruz",
      customFields: [
        { key: "waggle_plan", fieldValue: "team" },
        { key: "waggle_founding", fieldValue: "true" },
      ],
    });
    expect(body).not.toHaveProperty("tags");
  });
});

describe("createGhlClient", () => {
  it("upserts with the token and Version header, then returns the contact id", async () => {
    const fetch = vi.fn(async () => Response.json({ contact: { id: "c1" }, new: true }));
    const client = createGhlClient(config, fetch as unknown as typeof globalThis.fetch);
    await expect(client.upsertContact({ email: "a@b.co", fields: {} })).resolves.toEqual({
      contactId: "c1",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://services.leadconnectorhq.com/contacts/upsert");
    expect(init.headers).toMatchObject({ Authorization: "Bearer pit-test", Version: "2021-07-28" });
  });

  it("a refused SMS setting is sent again without it, so the event still lands (3 Dec)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"message":["dndSettings.property SMS should not exist"]}', { status: 422 }),
      )
      .mockResolvedValueOnce(Response.json({ contact: { id: "c1" } }));
    const client = createGhlClient(config, fetch as unknown as typeof globalThis.fetch);
    await expect(
      client.upsertContact({
        email: "a@b.co",
        fields: {},
        phone: "+15552018890",
        smsDnd: { status: "active" },
      }),
    ).resolves.toEqual({ contactId: "c1" });
    const first = JSON.parse((fetch.mock.calls[0] as [string, RequestInit])[1].body as string);
    const second = JSON.parse((fetch.mock.calls[1] as [string, RequestInit])[1].body as string);
    expect(first.dndSettings).toEqual({ SMS: { status: "active" } });
    expect(second).not.toHaveProperty("dndSettings");
    expect(second.phone).toBe("+15552018890");
  });

  it("adds tags on the contact", async () => {
    const fetch = vi.fn(async () => Response.json({ tags: ["waggle-app-event"] }, { status: 201 }));
    await createGhlClient(config, fetch as unknown as typeof globalThis.fetch).addTags("c1", [
      "waggle-app-event",
    ]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://services.leadconnectorhq.com/contacts/c1/tags");
    expect(JSON.parse(init.body as string)).toEqual({ tags: ["waggle-app-event"] });
  });

  it("a 429 says how long to wait; other failures say the status", async () => {
    const limited = vi.fn(
      async () =>
        new Response("{}", {
          status: 429,
          headers: { "x-ratelimit-interval-milliseconds": "10000" },
        }),
    );
    const err = await createGhlClient(config, limited as unknown as typeof globalThis.fetch)
      .addTags("c1", ["x"])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GhlError);
    expect((err as GhlError).retryAfterMs).toBe(10000);

    const bad = vi.fn(async () => new Response("nope", { status: 401 }));
    await expect(
      createGhlClient(config, bad as unknown as typeof globalThis.fetch).upsertContact({
        email: "a@b.co",
        fields: {},
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("moves a contact to a new email with PUT /contacts/{id}, only the email (30 Nov)", async () => {
    const fetch = vi.fn(async () => Response.json({ succeeded: true }));
    await createGhlClient(config, fetch as unknown as typeof globalThis.fetch).updateContactEmail(
      "c1",
      "new@cafe.com",
    );
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://services.leadconnectorhq.com/contacts/c1");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ email: "new@cafe.com" });
  });

  it("finds a contact's id by email, or null", async () => {
    const found = vi.fn(async () => Response.json({ contact: { id: "c9" } }));
    await expect(
      createGhlClient(config, found as unknown as typeof globalThis.fetch).findContactId(
        "old@cafe.com",
      ),
    ).resolves.toBe("c9");
    const [url] = found.mock.calls[0] as unknown as [string];
    expect(url).toContain("/contacts/search/duplicate?locationId=loc1&email=old%40cafe.com");
    const none = vi.fn(async () => Response.json({ contact: null }));
    await expect(
      createGhlClient(config, none as unknown as typeof globalThis.fetch).findContactId("x@y.co"),
    ).resolves.toBeNull();
  });

  it("waits for the daily window when the day's budget is spent", () => {
    const h = new Headers({
      "x-ratelimit-daily-remaining": "0",
      "x-ratelimit-daily-reset": "5000",
    });
    expect(rateLimitWaitMs(h)).toBe(5000);
  });
});
