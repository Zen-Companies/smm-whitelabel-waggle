import { describe, expect, it } from "vitest";
import { countryFromPhone, pickSearchBias, zoneOf } from "./listing-bias";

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
