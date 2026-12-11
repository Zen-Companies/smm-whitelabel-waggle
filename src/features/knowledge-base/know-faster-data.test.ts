import { describe, expect, it } from "vitest";
import { foundOnWords, shortUrl, socialNames, sourceLabel, whatFound } from "./know-faster-data";
import { toFoundEntries } from "./found-facts";
import { mockWebsiteFacts, websiteSources } from "./website-run";

describe("source words (Business info and the reading screen)", () => {
  it("labels each source", () => {
    expect(sourceLabel("google_listing")).toBe("From Google");
    expect(sourceLabel("website", "https://sunnysidebakery.ph/prices")).toBe("From your website");
    expect(sourceLabel("website", "https://linktr.ee/pixelandpine")).toBe("From your link in bio");
    expect(sourceLabel("instagram_profile")).toBe("From your Instagram bio");
    expect(sourceLabel("facebook_page")).toBe("From your Facebook Page");
    expect(sourceLabel(null)).toBeNull();
  });
  it("says where a topic was found", () => {
    expect(foundOnWords("google_listing")).toBe("your Google listing");
    expect(foundOnWords("website", "https://www.sunnysidebakery.ph/menu")).toBe(
      "your website (sunnysidebakery.ph)",
    );
    expect(foundOnWords("website", "https://linktr.ee/pixelandpine")).toBe(
      "your link in bio (linktr.ee/pixelandpine)",
    );
    expect(foundOnWords("instagram_profile")).toBe("your Instagram profile");
    expect(foundOnWords(null)).toBe("your account");
    expect(shortUrl("https://linktr.ee/pixelandpine/")).toBe("linktr.ee/pixelandpine");
  });
  it("names skipped socials", () => {
    expect(socialNames(["tiktok.com", "pinterest.com"])).toBe("TikTok and Pinterest");
    expect(socialNames(["tiktok.com", "instagram.com", "youtube.com"])).toBe(
      "TikTok, Instagram and YouTube",
    );
    expect(socialNames(["unknown.example"])).toBeNull();
  });
});

describe("whatFound", () => {
  it("counts prices and answers, names the rest", () => {
    expect(
      whatFound([
        { title: "Prices", content: "A: 1\nB: 2\nC: 3", found_kind: "price" },
        { title: "Delivery area", content: "Cebu", found_kind: "address" },
        { title: "Do you deliver?", content: "Yes", found_kind: "answer" },
        { title: "Refunds?", content: "No", found_kind: "answer" },
      ]),
    ).toBe("3 prices, delivery area, 2 answers");
  });
  it("one topic shows its words", () => {
    expect(
      whatFound([{ title: "How to order", content: "DM us before 3 PM", found_kind: "answer" }]),
    ).toBe("How to order: “DM us before 3 PM”");
  });
});

describe("website facts", () => {
  const pages = [
    { url: "https://s.example.com/", title: "Home", text: "Welcome" },
    { url: "https://s.example.com/prices", title: "Prices", text: "Loaf: ₱220\nCake: ₱1,200" },
    { url: "https://s.example.com/empty", title: null, text: " " },
  ];
  it("numbers the pages with their addresses, skipping empty ones", () => {
    const s = websiteSources(pages);
    expect(s.map((x) => x.url)).toEqual(["https://s.example.com/", "https://s.example.com/prices"]);
    expect(s[1]).toMatchObject({ source: "website", text: "Prices\nLoaf: ₱220\nCake: ₱1,200" });
  });
  it("the mock's prices pass the grounding check and keep their page", () => {
    const s = websiteSources(pages);
    const entries = toFoundEntries(mockWebsiteFacts(s), s);
    expect(entries).toEqual([
      {
        title: "Prices",
        content: "Loaf: ₱220\nCake: ₱1,200",
        kind: "price",
        source: "website",
        url: "https://s.example.com/prices",
      },
    ]);
  });
  it("a price the page doesn't state is dropped (nothing invented)", () => {
    const s = websiteSources(pages);
    const entries = toFoundEntries(
      {
        prices: [{ item: "Loaf", price: "₱200", from: 1, quote: "Loaf: ₱220" }],
        hours: null,
        address: null,
        contact: null,
        answers: [{ question: "Open Sundays?", answer: "Yes", from: 0, quote: "Open Sundays" }],
      },
      s,
    );
    expect(entries).toEqual([]);
  });
});
