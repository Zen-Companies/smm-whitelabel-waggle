import { describe, expect, it } from "vitest";
import {
  arrivalFromUrl,
  arrivalToSave,
  parseArrivalCookie,
  savedArrival,
  signupSourceRow,
} from "./signup-source";

const visit = (href: string) => arrivalFromUrl(new URL(href, "https://app.gowaggle.ai"));

describe("the visit in a link", () => {
  it("reads the tags, the click ids and the page they landed on", () => {
    expect(
      visit(
        "/signup?utm_source=meta&utm_medium=paid&utm_campaign=trial_launch&utm_content=barber_nyc&fbclid=IwAR_1-x&gclid=Cj0K.q&lp=/pricing",
      ),
    ).toEqual({
      utm_source: "meta",
      utm_medium: "paid",
      utm_campaign: "trial_launch",
      utm_content: "barber_nyc",
      fbclid: "IwAR_1-x",
      gclid: "Cj0K.q",
      landing_path: "/pricing",
    });
  });

  it("straight into the app: only the first part of the path, never an id or a token", () => {
    expect(visit("/invite/secret-token?utm_source=email")).toEqual({
      utm_source: "email",
      landing_path: "/invite",
    });
  });

  it("nothing in the link: nothing to keep", () => {
    expect(visit("/signup?plan=solo")).toBeNull();
  });

  it("drops click ids and landing pages that aren't plain", () => {
    expect(visit("/signup?gclid=<script>&lp=https://evil.test")).toBeNull();
    expect(visit(`/signup?fbclid=${"a".repeat(501)}`)).toBeNull();
  });
});

describe("first touch wins", () => {
  const ad = { utm_source: "meta", utm_content: "barber_nyc", landing_path: "/" };
  const google = { gclid: "abc", landing_path: "/" };

  it("saves the first visit and keeps it when another ad comes later", () => {
    expect(arrivalToSave(ad, null, false)).toEqual(ad);
    expect(arrivalToSave(google, ad, false)).toBeNull();
    expect(arrivalToSave(ad, google, false)).toBeNull();
    expect(arrivalToSave(null, ad, false)).toBeNull();
  });

  it("an untagged first visit gives way to the first tagged one", () => {
    expect(arrivalToSave(ad, { landing_path: "/pricing" }, false)).toEqual(ad);
    expect(arrivalToSave(ad, { fbclid: "shared", landing_path: "/" }, false)).toEqual(ad);
    expect(arrivalToSave({ fbclid: "later" }, { landing_path: "/" }, false)).toBeNull();
  });

  it("a campaign saved before this cookie existed still wins", () => {
    const saved = savedArrival(undefined, '{"utm_source":"tiktok"}');
    expect(saved).toEqual({ utm_source: "tiktok" });
    expect(arrivalToSave(ad, saved, false)).toBeNull();
  });
});

describe("opted out of ad tracking", () => {
  it("click ids are neither kept nor stored", () => {
    expect(arrivalToSave({ utm_source: "meta", fbclid: "x" }, null, true)).toEqual({
      utm_source: "meta",
    });
    expect(arrivalToSave({ gclid: "x" }, null, true)).toBeNull();
    expect(
      signupSourceRow("u1", { utm_source: "meta", gclid: "g", fbclid: "f" }, true),
    ).toMatchObject({ utm_source: "meta", gclid: null, fbclid: null });
  });
});

describe("cookie and row", () => {
  it("survives the cookie, ignoring anything that isn't ours", () => {
    const a = { utm_source: "google", gclid: "abc", landing_path: "/pricing" };
    expect(parseArrivalCookie(JSON.stringify({ ...a, evil: "x" }))).toEqual(a);
    expect(parseArrivalCookie('{"gclid":5,"landing_path":"no"}')).toBeNull();
    expect(parseArrivalCookie("not json")).toBeNull();
    expect(parseArrivalCookie("null")).toBeNull();
    expect(parseArrivalCookie(undefined)).toBeNull();
  });

  it("a sign-up with nothing known is still a row", () => {
    expect(signupSourceRow("u1", null, false)).toEqual({
      user_id: "u1",
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
      ref_code: null,
      landing_path: null,
      gclid: null,
      fbclid: null,
    });
  });
});
