import { describe, expect, it } from "vitest";
import {
  cityFromAddressLine,
  cityFromCaptions,
  cityFromHashtag,
  looksGenericName,
  nameFromTexts,
} from "./listing-captions";

describe("cityFromAddressLine", () => {
  it("reads the city before a US state and ZIP", () => {
    expect(cityFromAddressLine("Book your trip!\n123 Harbor Rd, Miami, Florida 32550")).toBe(
      "Miami",
    );
    expect(cityFromAddressLine("Find us at 88 Ocean Dr Miami, FL 33139 🌴")).toBe("Miami");
    expect(cityFromAddressLine("Key West, FL 33040")).toBe("Key West");
  });

  it("without a ZIP only a line that is the city alone", () => {
    expect(cityFromAddressLine("📍 Miami, FL")).toBe("Miami");
    expect(cityFromAddressLine("We love Miami, Florida and the sun")).toBeNull();
    expect(cityFromAddressLine("Best trip to Miami, Florida")).toBeNull();
  });

  it("not a state: nothing", () => {
    expect(cityFromAddressLine("Paris, France")).toBeNull();
    expect(cityFromAddressLine("Bread, butter and jam")).toBeNull();
    expect(cityFromAddressLine(null)).toBeNull();
  });
});

describe("cityFromHashtag", () => {
  it("a known city, alone or with a plain suffix", () => {
    expect(cityFromHashtag("#miami")?.name).toBe("Miami");
    expect(cityFromHashtag("miamibeach")?.name).toBe("Miami");
    expect(cityFromHashtag("#NYC")?.name).toBe("New York");
    expect(cityFromHashtag("#cebucity")?.name).toBe("Cebu City");
  });

  it("anything else is not a city", () => {
    expect(cityFromHashtag("#miamivice")).toBeNull();
    expect(cityFromHashtag("#miamiheat")).toBeNull();
    expect(cityFromHashtag("#boatlife")).toBeNull();
    expect(cityFromHashtag("#sunset")).toBeNull();
  });
});

describe("cityFromCaptions", () => {
  it("address lines in two captions give the city", () => {
    expect(
      cityFromCaptions([
        "Sunset cruise tonight 🌅",
        "Charters daily. 123 Harbor Rd, Miami, Florida 32550",
        "📍 Miami, FL",
      ]),
    ).toEqual({ city: "Miami", from: "caption_text" });
  });

  it("one caption is not enough (a trip post isn't home, 11 Dec)", () => {
    expect(cityFromCaptions(["Charters daily. 123 Harbor Rd, Miami, Florida 32550"])).toBeNull();
    expect(cityFromCaptions(["Great day out #miami #miamibeach #miami"])).toBeNull();
  });

  it("city hashtags count once per caption, in the owner's country", () => {
    expect(cityFromCaptions(["Great day out #miami #boatlife", "#miamibeach vibes"])).toEqual({
      city: "Miami",
      from: "hashtag",
    });
    expect(cityFromCaptions(["Great day #london", "#london again"], { country: "US" })).toBeNull();
    expect(cityFromCaptions(["Great day #london", "#london again"], { country: "GB" })?.city).toBe(
      "London",
    );
  });

  it("a caption that states and tags the same city counts once", () => {
    expect(cityFromCaptions(["📍 Miami\n#miami"])).toBeNull();
    expect(cityFromCaptions(["📍 Miami\n#miami", "#miami sunsets"])).toEqual({
      city: "Miami",
      from: "caption_text",
    });
  });

  it("stated cities first; trips outnumbered; a tie gives nothing", () => {
    expect(
      cityFromCaptions(["#orlando trip", "#orlando again", "📍 Tampa", "📍 Tampa"])?.city,
    ).toBe("Tampa");
    // Our weekend in Paris, once; home twice.
    expect(
      cityFromCaptions(["📍 Paris, our weekend away", "📍 Miami", "Back home 📍 Miami"])?.city,
    ).toBe("Miami");
    expect(cityFromCaptions(["#miami", "#orlando", "#miami", "#orlando"])).toBeNull();
    expect(cityFromCaptions(["📍 Tampa", "📍 Miami"])).toBeNull();
  });

  it("false friends: a song, a TV show, a plain mention", () => {
    expect(cityFromCaptions(["Welcome to Miami 🎶 (Will Smith on repeat)"])).toBeNull();
    expect(cityFromCaptions(["Binge night #miamivice"])).toBeNull();
    expect(cityFromCaptions(["We went to Miami last summer"])).toBeNull();
    expect(cityFromCaptions([])).toBeNull();
  });
});

describe("looksGenericName", () => {
  it("test pages, the handle, empty and filler names", () => {
    expect(looksGenericName("Test Page")).toBe(true);
    expect(looksGenericName("")).toBe(true);
    expect(looksGenericName(null)).toBe(true);
    expect(looksGenericName("beachater_test_page", "beachater_test_page")).toBe(true);
    expect(looksGenericName("zenmarine", "@zenmarine")).toBe(true);
    expect(looksGenericName("My Business")).toBe(true);
    expect(looksGenericName("Official")).toBe(true);
    expect(looksGenericName("Demo Shop 2")).toBe(true);
  });

  it("a real business name is not generic", () => {
    expect(looksGenericName("Zen Marine Charters", "beachater_test_page")).toBe(false);
    expect(looksGenericName("Sunny Side Bakery")).toBe(false);
    expect(looksGenericName("Bea's Nails")).toBe(false);
  });
});

describe("nameFromTexts", () => {
  it("a run of Capitalised words ending in a business word", () => {
    expect(nameFromTexts(["Book Zen Marine Charters today! #miami"])).toBe("Zen Marine Charters");
    expect(nameFromTexts(["Fresh from Sunny Side Bakery this morning"])).toBe("Sunny Side Bakery");
  });

  it("the name stated most wins; nothing when none is stated", () => {
    expect(
      nameFromTexts([
        "Zen Marine Charters sunset run",
        "Thanks for riding with Zen Marine Charters",
        "Lunch at Blue Fin Grill",
      ]),
    ).toBe("Zen Marine Charters");
    expect(nameFromTexts(["what a day on the water", "Sunset vibes"])).toBeNull();
    expect(nameFromTexts(["The Bar was great"])).toBeNull();
    expect(nameFromTexts([null, undefined, ""])).toBeNull();
  });
});
