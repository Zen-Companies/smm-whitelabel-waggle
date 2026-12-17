import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));

import { config, proxy } from "./proxy";

const AD = "https://app.gowaggle.ai/signup?utm_source=meta&utm_content=barber_nyc&fbclid=Iw1&lp=/";

async function arrivalCookie(url: string, headers: Record<string, string> = {}) {
  const res = await proxy(new NextRequest(url, { headers }));
  const raw = res.cookies.get("waggle_arrival")?.value;
  return raw ? JSON.parse(raw) : null;
}

describe("the arrival cookie (which ad brought them)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  });

  it("keeps the tags, the click id and the landing page", async () => {
    expect(await arrivalCookie(AD)).toEqual({
      utm_source: "meta",
      utm_content: "barber_nyc",
      fbclid: "Iw1",
      landing_path: "/",
    });
  });

  it("the first one wins, the older campaign cookie included", async () => {
    const first = encodeURIComponent('{"utm_source":"tiktok"}');
    expect(await arrivalCookie(AD, { cookie: `waggle_arrival=${first}` })).toBeNull();
    expect(await arrivalCookie(AD, { cookie: `waggle_utm=${first}` })).toBeNull();
  });

  it("no click ids for someone who said no to ad tracking", async () => {
    const tagsOnly = { utm_source: "meta", utm_content: "barber_nyc", landing_path: "/" };
    expect(await arrivalCookie(AD, { "sec-gpc": "1" })).toEqual(tagsOnly);
    expect(await arrivalCookie(AD, { cookie: "waggle_no_ads=1" })).toEqual(tagsOnly);
  });

  it("an untagged page sets nothing", async () => {
    expect(await arrivalCookie("https://app.gowaggle.ai/signup?plan=solo")).toBeNull();
  });
});

describe("which requests it sees", () => {
  const sees = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it("pages, not the calls that bring their own login (the phone app, AI assistants, jobs)", () => {
    expect(sees("/inbox")).toBe(true);
    expect(sees("/api/mobile/v1/approvals.decideDraft")).toBe(false);
    expect(sees("/api/mcp")).toBe(false);
    expect(sees("/api/jobs/process")).toBe(false);
  });
});
