import { describe, expect, it, vi } from "vitest";
import { GhlError, type GhlClient } from "@/lib/ghl/client";
import { moveContactEmail } from "./email-move";

// A fake HighLevel (rule 14): contacts by id, with HighLevel's email uniqueness.
function fakeGhl(contacts: Record<string, string>) {
  const client = {
    upsertContact: vi.fn(),
    addTags: vi.fn(),
    addNote: vi.fn(),
    contactFields: vi.fn(async () => ({})),
    findContactId: vi.fn(
      async (email: string) => Object.entries(contacts).find(([, e]) => e === email)?.[0] ?? null,
    ),
    updateContactEmail: vi.fn(async (id: string, email: string) => {
      if (!(id in contacts)) throw new GhlError("not found", 404);
      if (Object.entries(contacts).some(([k, e]) => e === email && k !== id)) {
        throw new GhlError("duplicate email", 400);
      }
      contacts[id] = email;
    }),
  } satisfies GhlClient;
  return { client, contacts };
}

const input = { oldEmail: "ana@old.com", newEmail: "ana@new.com" };

describe("moveContactEmail", () => {
  it("moves the contact Waggle last sent to, without looking it up", async () => {
    const { client, contacts } = fakeGhl({ c1: "ana@old.com" });
    expect(await moveContactEmail(client, { ...input, knownId: "c1" })).toEqual({ moved: "c1" });
    expect(contacts).toEqual({ c1: "ana@new.com" });
    expect(client.findContactId).not.toHaveBeenCalled();
  });

  it("without a known id, finds the contact by the old email", async () => {
    const { client, contacts } = fakeGhl({ c7: "ana@old.com" });
    expect(await moveContactEmail(client, { ...input, knownId: null })).toEqual({ moved: "c7" });
    expect(contacts.c7).toBe("ana@new.com");
  });

  it("a known id HighLevel no longer has falls back to the old email", async () => {
    const { client } = fakeGhl({ c7: "ana@old.com" });
    expect(await moveContactEmail(client, { ...input, knownId: "gone" })).toEqual({ moved: "c7" });
  });

  it("no contact anywhere: nothing to move (the upsert makes the first one)", async () => {
    const { client } = fakeGhl({});
    expect(await moveContactEmail(client, { ...input, knownId: null })).toEqual({ none: true });
    expect(client.updateContactEmail).not.toHaveBeenCalled();
  });

  it("the new address already has its own contact: no second one, no error", async () => {
    const { client, contacts } = fakeGhl({ c1: "ana@old.com", c2: "ana@new.com" });
    expect(await moveContactEmail(client, { ...input, knownId: "c1" })).toEqual({ taken: true });
    expect(contacts).toEqual({ c1: "ana@old.com", c2: "ana@new.com" });
  });

  it("the same address (only the case changed) needs no move", async () => {
    const { client } = fakeGhl({ c1: "ana@old.com" });
    expect(
      await moveContactEmail(client, {
        oldEmail: "Ana@Old.com",
        newEmail: "ana@old.com",
        knownId: "c1",
      }),
    ).toEqual({ none: true });
    expect(client.updateContactEmail).not.toHaveBeenCalled();
  });

  it("HighLevel down: throws, so the queue retries", async () => {
    const { client } = fakeGhl({ c1: "ana@old.com" });
    client.updateContactEmail.mockRejectedValueOnce(new GhlError("HighLevel unreachable", 0));
    await expect(moveContactEmail(client, { ...input, knownId: "c1" })).rejects.toBeInstanceOf(
      GhlError,
    );
  });
});
