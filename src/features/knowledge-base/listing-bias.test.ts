import { describe, expect, it } from "vitest";
import {
  biasAudit,
  biasForSearch,
  countryFromPhone,
  pickSearchBias,
  zoneOf,
} from "./listing-bias";

describe("countryFromPhone", () => {
  it("a calling code only one of Waggle's countries has", () => {
    expect(countryFromPhone("+63 917 555 0142")).toBe("PH");
    expect(countryFromPhone("+447700900123")).toBe("GB");
    expect(countryFromPhone("+353861234567")).toBe("IE");
  });

  it("+1 is several countries; a local number says nothing", () => {
    expect(countryFromPhone("+13055550142")).toBeNull();
    expect(countryFromPhone("0917 555 0142")).toBeNull();
    expect(countryFromPhone(null)).toBeNull();
  });
});

describe("pickSearchBias", () => {
  it("the phone country wins; the zone's area only when it's the same country", () => {
    expect(
      pickSearchBias({ phoneCountry: "US", phone: "+13055550142", timezone: "America/New_York" }),
    ).toEqual({
      regionCode: "US",
      locationBias: zoneOf("America/New_York")!.area,
      from: "phone",
    });
    // The staging case: a US number, a phone set to Manila time.
    expect(
      pickSearchBias({ phoneCountry: "US", phone: "+13055550142", timezone: "Asia/Manila" }),
    ).toEqual({ regionCode: "US", locationBias: null, from: "phone" });
  });

  it("no phone country: the calling code, then the time zone", () => {
    expect(pickSearchBias({ phoneCountry: null, phone: "+639175550142", timezone: null })).toEqual({
      regionCode: "PH",
      locationBias: null,
      from: "phone",
    });
    expect(
      pickSearchBias({ phoneCountry: null, phone: null, timezone: "America/Los_Angeles" }),
    ).toMatchObject({ regionCode: "US", from: "timezone" });
    expect(
      pickSearchBias({ phoneCountry: null, phone: null, timezone: "America/Los_Angeles" })
        .locationBias,
    ).not.toBeNull();
  });

  it("nothing known, or junk: no bias", () => {
    expect(pickSearchBias({ phoneCountry: null, phone: null, timezone: "Mars/Olympus" })).toEqual({
      regionCode: null,
      locationBias: null,
      from: null,
    });
    expect(pickSearchBias({ phoneCountry: "usa", phone: null, timezone: null }).regionCode).toBe(
      null,
    );
  });
});

describe("biasForSearch", () => {
  // The staging case (11 Dec): a Philippine owner phone, a business in Miami.
  const owner = pickSearchBias({ phoneCountry: "PH", phone: "+639175550142", timezone: null });
  const usOwner = pickSearchBias({
    phoneCountry: "US",
    phone: "+13055550142",
    timezone: "America/New_York",
  });

  it("a search with a city sends no owner region or area", () => {
    expect(biasForSearch("name_city", owner)).toBeNull();
    expect(biasForSearch("name_city", usOwner)).toBeNull();
  });

  it("a search by the business's phone sends none either", () => {
    expect(biasForSearch("name_phone", owner)).toBeNull();
  });

  it("a name-only search keeps the owner's area", () => {
    expect(biasForSearch("name_only", owner)).toEqual({
      regionCode: "PH",
      locationBias: null,
      from: "phone",
    });
    expect(biasForSearch("name_only", usOwner)?.locationBias).toHaveProperty("rectangle");
  });

  it("no owner country: nothing to send", () => {
    expect(
      biasForSearch("name_only", { regionCode: null, locationBias: null, from: null }),
    ).toBeNull();
    expect(biasForSearch("name_only", null)).toBeNull();
  });
});

describe("biasAudit", () => {
  it("null region and source when no bias was sent", () => {
    expect(biasAudit(null)).toEqual({ region: null, regionFrom: null, area: false });
  });

  it("the region, its source and whether an area went with it", () => {
    expect(
      biasAudit(
        pickSearchBias({ phoneCountry: "US", phone: null, timezone: "America/New_York" }),
      ),
    ).toEqual({ region: "US", regionFrom: "phone", area: true });
  });
});
