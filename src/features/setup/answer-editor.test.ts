import { describe, expect, it } from "vitest";
import { editorFor, endingWords, factsFrom } from "./answer-editor";

describe("the chat's ending words (2 Dec)", () => {
  it("says all caught up only when nothing was skipped", () => {
    expect(endingWords(7, 0)).toMatchObject({ head: "All caught up!", sub: "7 replies sent" });
    expect(endingWords(7, 2)).toEqual({
      bee: "That’s everyone for now. 7 replies are on the way, and the 2 you skipped are still waiting.",
      head: "Nice work!",
      sub: "7 sent · 2 skipped for later",
      celebrate: true,
    });
    expect(endingWords(0, 2)).toMatchObject({
      bee: "That’s everyone for now. The 2 you skipped are still waiting.",
      head: "Done for now",
      sub: "2 skipped for later",
      celebrate: true,
    });
    expect(endingWords(1, 1).bee).toBe(
      "That’s everyone for now. 1 reply is on the way, and the 1 you skipped is still waiting.",
    );
  });
});

describe("the right editor in the catch-up chat (approved 2 Dec)", () => {
  it("picks it from the customer's words", () => {
    expect(editorFor("Are you open Sunday?")).toBe("hours");
    expect(editorFor("what time do you close")).toBe("hours");
    expect(editorFor("Where are you located?")).toBe("address");
    expect(editorFor("How much for 2 dozen?")).toBe("price");
    expect(editorFor("magkano po")).toBe("price");
    expect(editorFor("What's your phone number")).toBe("contact");
    expect(editorFor("Do you accept GCash?")).toBe("yesno");
    expect(editorFor("hi is this still available")).toBe("yesno");
    expect(editorFor("I loved the cake!")).toBe("text");
    expect(editorFor("")).toBe("text");
  });

  it("saves one business-info line", () => {
    expect(factsFrom("yesno", { yes: true })).toBe("Yes.");
    expect(factsFrom("yesno", { yes: false, detail: "Cash and cards only" })).toBe(
      "No. Cash and cards only",
    );
    expect(factsFrom("address", { text: "12 Rizal St, Cebu" })).toBe("Address: 12 Rizal St, Cebu");
    expect(
      factsFrom("price", {
        rows: [
          { item: "Dozen cupcakes", price: "$30" },
          { item: "", price: "$1" },
        ],
      }),
    ).toBe("Prices: Dozen cupcakes: $30");
    expect(factsFrom("hours", { days: [{ day: "sun", open: "10:00", close: "16:00" }] })).toMatch(
      /^Opening hours: /,
    );
  });
});
