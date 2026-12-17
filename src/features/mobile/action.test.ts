import { describe, expect, it } from "vitest";
import { z } from "zod";
import { action, formAction } from "./action";

describe("action", () => {
  it("needs a login and the app's own brand unless it says otherwise", () => {
    const input = z.object({});
    expect(action({ input, run: async () => 1 })).toMatchObject({ auth: "user", brand: "match" });
    expect(action({ input, run: async () => 1, auth: "public", brand: "any" })).toMatchObject({
      auth: "public",
      brand: "any",
    });
  });
});

describe("formAction: the app's JSON as the form the website's action reads", () => {
  const entries = formAction(async (prev: { error?: string }, form: FormData) => ({
    prev,
    form: [...form.entries()],
  }));

  it("sends each field, a list as the same field again, and an empty previous state", async () => {
    expect(await entries({ name: "Ana", count: 2, pair: ["a:b", "c:d"], empty: "" })).toEqual({
      prev: {},
      form: [
        ["name", "Ana"],
        ["count", "2"],
        ["pair", "a:b"],
        ["pair", "c:d"],
        ["empty", ""],
      ],
    });
  });

  it("leaves out a field the app didn't send, as a form would", async () => {
    expect((await entries({ name: "Ana", body: undefined })).form).toEqual([["name", "Ana"]]);
  });
});
