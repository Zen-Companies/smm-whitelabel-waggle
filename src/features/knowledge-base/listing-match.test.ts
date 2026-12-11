import { describe, expect, it } from "vitest";
import type { PlaceDetails } from "@/lib/places/types";
import {
  cityFromText,
  cityMatches,
  combineClues,
  factList,
  factWords,
  googleFacts,
  judge,
  judgeNameOnly,
  kindLine,
  listingQuery,
  looksOnlineOnly,
  nameMatches,
  phoneFromText,
  phoneMatches,
  singular,
  strongNameMatch,
  matchTokens,
  todayLine,
} from "./listing-match";

const place = (over: Partial<PlaceDetails> = {}): PlaceDetails => ({
  placeId: "p1",
  name: "Sunny Side Bakery",
  address: "12 Gorordo Ave, Lahug, Cebu City",
  phone: "0917 555 0142",
  website: null,
  types: ["bakery", "store"],
  rating: 4.7,
  ratingCount: 212,
  dineIn: null,
  takeout: true,
  delivery: false,
  summary: null,
  hours: ["Monday: 7:00 AM – 8:00 PM", "Sunday: Closed"],
  ...over,
});

describe("nameMatches", () => {
  it.each([
    ["Sunny Side Bakery", "Sunny Side Bakery"],
    ["Sunnyside Bakery", "Sunny Side Bakery"],
    ["The Sunny Side Bakery", "Sunny Side Bakery & Co."],
    ["Sunny Side", "Sunny Side Bakery"],
    ["Café Olé", "Cafe Ole"],
  ])("%s ~ %s", (a, b) => expect(nameMatches(a, b)).toBe(true));
  it.each([
    ["Sunny Side Bakery", "Moonlight Bakery"],
    ["Bea's Nails", "Bea Salon & Spa Makati"],
    ["Pan", "Pandesal Haus"],
  ])("%s !~ %s", (a, b) => expect(nameMatches(a, b)).toBe(false));
});

describe("name variants (11 Dec)", () => {
  it.each([
    ["Zen Marine Charters LLC", "Zen Marine Charter"],
    ["Zen Marine Charters", "Zen Marine Charters, Inc."],
    ["Bloom & Stem", "Bloom and Stem"],
    ["Bloom and Stem Florists", "Bloom & Stem Florist Pty Ltd"],
    ["Café Olé 🌴", "Cafe Ole"],
    ["Harbour Bean Café ☕️", "Harbour Bean Cafe Company"],
    ["Sunny Side Bakeries", "Sunny Side Bakery"],
    ["Müller Bäckerei GmbH", "Muller Backerei"],
    ["J.R.'s Fish Tours", "JRs Fish Tour"],
    ["Coral Reef Corporation", "Coral Reef Corp."],
  ])("%s ~ %s (both rules)", (a, b) => {
    expect(nameMatches(a, b)).toBe(true);
    expect(strongNameMatch(a, b)).toBe(true);
  });

  it.each([
    ["Zen Marine Charters", "Blue Fin Charters"],
    ["Coral Reef Charters", "Coral Reef Restaurant"],
    ["Blue Fin Tours", "Blue Water Tours"],
    ["Sunny Side Café", "Sunny Days Bakery"],
    ["Bloom & Stem", "Stem Cell Clinic"],
    ["The Company", "Company Inc"],
    ["Glass House", "Glas Haus"],
  ])("%s !~ %s (either rule)", (a, b) => {
    expect(nameMatches(a, b)).toBe(false);
    expect(strongNameMatch(a, b)).toBe(false);
  });

  it("singular: the last word only, short and -ss words stay", () => {
    expect(singular("charters")).toBe("charter");
    expect(singular("bakeries")).toBe("bakery");
    expect(singular("glass")).toBe("glass");
    expect(singular("bus")).toBe("bus");
    expect(singular("tours")).toBe("tour");
    expect(matchTokens("Zen Marine Charters LLC")).toEqual(["zen", "marine", "charter"]);
  });
});

describe("cityMatches and phoneMatches", () => {
  it("city in the address", () => {
    expect(cityMatches("Cebu City", "12 Gorordo Ave, Lahug, Cebu City")).toBe(true);
    expect(cityMatches("Cebu", "12 Gorordo Ave, Lahug, Cebu City")).toBe(true);
    expect(cityMatches("Makati", "12 Gorordo Ave, Lahug, Cebu City")).toBe(false);
    expect(cityMatches("Cebu", null)).toBe(false);
  });

  it("cityMatches: whole words anywhere in Google's address (11 Dec)", () => {
    // A city that is any part of the address.
    expect(cityMatches("Miami", "1200 Brickell Ave, Miami, FL 33131, USA")).toBe(true);
    expect(cityMatches("Destin", "4 Harbor Blvd, Miramar Beach, Destin, FL 32550")).toBe(true);
    expect(cityMatches("City of Makati", "Ayala Ave, Legazpi Village, Makati City")).toBe(true);
    expect(cityMatches("St. Petersburg", "100 2nd Ave N, Saint Petersburg, FL 33701")).toBe(true);
    expect(cityMatches("Fort Lauderdale", "5 Las Olas Blvd, Ft Lauderdale, FL")).toBe(true);
    expect(cityMatches("Parañaque", "Aseana Ave, Paranaque, Metro Manila")).toBe(true);
    // The staging case: the captions say Miami, Google's place is in Miramar Beach.
    expect(cityMatches("Miami", "123 Harbor Blvd, Miramar Beach, FL 32550, USA")).toBe(false);
    // A neighbourhood Google doesn't write: no distance check (it would need a geocode call).
    expect(cityMatches("Lahug", "12 Gorordo Ave, Cebu City, 6000 Cebu")).toBe(false);
    // Part of a word is not the city.
    expect(cityMatches("Mia", "1200 Brickell Ave, Miami, FL")).toBe(false);
  });
  it("phones however they are written", () => {
    expect(phoneMatches("+63 917 555 0142", "0917 555 0142")).toBe(true);
    expect(phoneMatches("0917-555-0142", "(0917) 5550142")).toBe(true);
    expect(phoneMatches("0917 555 0143", "0917 555 0142")).toBe(false);
    expect(phoneMatches("12345", "12345")).toBe(false);
    expect(phoneMatches(null, "0917 555 0142")).toBe(false);
  });
});

describe("judge (decision 5)", () => {
  it("one listing with name + city: ask", () => {
    const r = judge({ name: "Sunny Side Bakery", city: "Cebu City", phone: null }, [place()]);
    expect(r).toEqual({ kind: "one", place: place() });
  });
  it("the phone alone is enough", () => {
    const r = judge({ name: "Sam's", city: null, phone: "+63 917 555 0142" }, [place()]);
    expect(r.kind).toBe("one");
  });
  it("name without the city, or city without the name: nothing", () => {
    expect(judge({ name: "Sunny Side Bakery", city: "Makati", phone: null }, [place()]).kind).toBe(
      "none",
    );
    expect(judge({ name: "Moon Bakery", city: "Cebu City", phone: null }, [place()]).kind).toBe(
      "none",
    );
  });
  it("2 or 3 good ones: pick", () => {
    const r = judge({ name: "Sunny Side Bakery", city: "Cebu City", phone: null }, [
      place(),
      place({ placeId: "p2", address: "Banilad, Cebu City" }),
      place({ placeId: "p3", name: "Other", phone: null }),
    ]);
    expect(r.kind).toBe("pick");
    expect(r.kind === "pick" && r.places.map((p) => p.placeId)).toEqual(["p1", "p2"]);
  });
});

describe("looksOnlineOnly (decision 6) and the search", () => {
  it("creators and accounts with nothing to match on skip Google", () => {
    expect(looksOnlineOnly({ category: "Digital creator", city: "Cebu", phone: null })).toBe(true);
    expect(looksOnlineOnly({ category: null, city: null, phone: null })).toBe(true);
    expect(looksOnlineOnly({ category: "Bakery", city: "Cebu City", phone: null })).toBe(false);
    expect(looksOnlineOnly({ category: null, city: null, phone: "0917 555 0142" })).toBe(false);
  });
  it("other platforms' creator types and online-only industries skip Google too", () => {
    for (const category of ["Gaming", "People & Blogs", "Vlogger", "Online Audio and Video Media"])
      expect(looksOnlineOnly({ category, city: "Cebu", phone: null })).toBe(true);
    for (const category of ["Restaurants", "Food and Beverage Services", "Retail"])
      expect(looksOnlineOnly({ category, city: "Cebu", phone: null })).toBe(false);
  });
  it("name + city, else name + phone", () => {
    expect(listingQuery({ name: "Sunny Side Bakery", city: "Cebu City", phone: "1" })).toBe(
      "Sunny Side Bakery, Cebu City",
    );
    expect(listingQuery({ name: "Sunny", city: null, phone: "0917 555 0142" })).toBe(
      "Sunny 0917 555 0142",
    );
    expect(listingQuery({ name: null, city: "Cebu", phone: null })).toBeNull();
    expect(listingQuery({ name: "Sunny", city: null, phone: null })).toBeNull();
  });
});

describe("combineClues (every platform, 11 Dec)", () => {
  const none = { name: null, text: null, phone: null, website: null, category: null };
  it("one platform's empty answer doesn't wipe another's", () => {
    expect(
      combineClues([
        { ...none, name: "Sunny Side", category: "Content creator" },
        { ...none, text: "Bakery 📍 Cebu City", website: "https://sunny.example.com" },
        { ...none, phone: "0917 555 0142", category: "Bakeries" },
      ]),
    ).toEqual({
      name: "Sunny Side",
      city: "Cebu City",
      phone: "0917 555 0142",
      websites: ["https://sunny.example.com"],
      // A real category from any account wins over a creator one.
      category: "Bakeries",
    });
  });
  it("a structured phone beats one read from a bio; the first bio with a city gives it", () => {
    const c = combineClues([
      { ...none, text: "📍 Makati · call 0917 111 2222" },
      { ...none, text: "based in Cebu", phone: "+63 32 255 0000" },
    ]);
    expect(c.city).toBe("Makati");
    expect(c.phone).toBe("+63 32 255 0000");
  });
  it("bio text gives the city and phone when nothing is structured; all creator stays creator", () => {
    const c = combineClues([
      { ...none, text: "Call or text 0917 555 0142", category: "Digital creator" },
      { ...none, text: "based in Davao" },
    ]);
    expect(c).toMatchObject({ city: "Davao", phone: "0917 555 0142", category: "Digital creator" });
    expect(combineClues([])).toEqual({
      name: null,
      city: null,
      phone: null,
      websites: [],
      category: null,
    });
  });
});

describe("what the bio says", () => {
  it("finds a city", () => {
    expect(cityFromText("Fresh bread daily 🍞\n📍 Cebu City\nDM to order")).toBe("Cebu City");
    expect(cityFromText("📍 12 Gorordo Ave, Lahug, Cebu City")).toBe("Cebu City");
    expect(cityFromText("📍 Makati, PH")).toBe("Makati");
    expect(cityFromText("Location: Quezon City | Open daily")).toBe("Quezon City");
    expect(cityFromText("Nail studio based in Davao. Book via DM")).toBe("Davao");
    expect(cityFromText("Canva templates for small brands ✨")).toBeNull();
    expect(cityFromText(null)).toBeNull();
  });
  it("finds a phone", () => {
    expect(phoneFromText("Call or text 0917 555 0142 to order")).toBe("0917 555 0142");
    expect(phoneFromText("Open 7am to 4pm")).toBeNull();
  });
});

describe("what a listing adds", () => {
  it("hours, address, phone and takeout as facts", () => {
    const facts = googleFacts(place());
    expect(facts.map((f) => f.key)).toEqual(["hours", "address", "phone", "service"]);
    expect(facts[3].content).toBe("Takeout: yes\nDelivery: no");
    expect(
      googleFacts(place({ hours: [], phone: null, takeout: null, delivery: null })).map(
        (f) => f.key,
      ),
    ).toEqual(["address"]);
  });
  it("the card's words", () => {
    expect(factWords(["address", "hours", "phone", "service"])).toBe(
      "hours, phone, address and takeout",
    );
    expect(factWords(["address"])).toBe("address");
    expect(factList(["hours", "phone", "address", "service"])).toBe(
      "Hours, phone, address, takeout",
    );
    expect(todayLine(place().hours, 1)).toBe("Open today 7 AM–8 PM");
    expect(todayLine(place().hours, 0)).toBe("Closed today");
    expect(todayLine(place().hours, 3)).toBeNull();
    expect(kindLine(place())).toBe("Bakery · ★ 4.7 (212 reviews)");
  });
});

describe("name-only (11 Dec): exactly one strong match", () => {
  const at = (name: string, placeId = name): PlaceDetails => ({
    placeId,
    name,
    address: "1 Harbor Rd, Miami, FL 33139, USA",
    phone: null,
    website: null,
    types: [],
    rating: null,
    ratingCount: null,
    dineIn: null,
    takeout: null,
    delivery: null,
    summary: null,
    hours: [],
  });

  it("strongNameMatch: the same name, or ours inside with one word more", () => {
    expect(strongNameMatch("Zen Marine Charters", "Zen Marine Charters")).toBe(true);
    expect(strongNameMatch("Zen Marine Charters", "Zen Marine Charters LLC")).toBe(true);
    expect(strongNameMatch("Zen Marine Charters", "ZenMarine Charters")).toBe(true);
    expect(strongNameMatch("Zen Marine Charters", "Zen Marine Charters & Fishing Tours")).toBe(
      false,
    );
    expect(strongNameMatch("Zen Marine", "Zen Marine Charters")).toBe(true);
    expect(strongNameMatch("Zen", "Zen Spa")).toBe(false);
    expect(strongNameMatch("Zen Marine Charters", "Blue Fin Charters")).toBe(false);
  });

  it("one strong match and nothing else close: ask", () => {
    const r = judgeNameOnly("Zen Marine Charters", [
      at("Zen Marine Charters"),
      at("Miami Boat Rentals"),
    ]);
    expect(r.kind).toBe("one");
  });

  it("two plausible listings, or none strong: ask nothing", () => {
    expect(
      judgeNameOnly("Zen Marine Charters", [
        at("Zen Marine Charters", "a"),
        at("Zen Marine Charters", "b"),
      ]),
    ).toEqual({ kind: "none", plausible: 2 });
    expect(
      judgeNameOnly("Zen Marine Charters", [at("Zen Marine Charters"), at("Zen Marine Charter Co")])
        .kind,
    ).toBe("none");
    expect(judgeNameOnly("Zen Marine Charters", [at("Blue Fin Grill")])).toEqual({
      kind: "none",
      plausible: 0,
    });
  });

  it("a permanently closed listing is never offered; a temporarily closed one is (11 Dec)", () => {
    const closed = {
      ...at("Zen Marine Charters", "old"),
      businessStatus: "CLOSED_PERMANENTLY" as const,
    };
    const open = at("Zen Marine Charters", "new");
    expect(judgeNameOnly("Zen Marine Charters", [closed])).toEqual({ kind: "none", plausible: 0 });
    // The closed one doesn't count as a second plausible listing either.
    expect(judgeNameOnly("Zen Marine Charters", [closed, open])).toMatchObject({
      kind: "one",
      place: { placeId: "new" },
    });
    const want = { name: "Sunny Side Bakery", city: "Cebu", phone: null };
    expect(judge(want, [place({ businessStatus: "CLOSED_PERMANENTLY" })])).toEqual({
      kind: "none",
    });
    expect(judge(want, [place({ businessStatus: "CLOSED_TEMPORARILY" })]).kind).toBe("one");
    expect(judge(want, [place({ businessStatus: "OPERATIONAL" })]).kind).toBe("one");
  });
});
