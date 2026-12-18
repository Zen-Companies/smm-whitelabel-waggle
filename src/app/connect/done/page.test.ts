import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Where a connect comes back to. Both ways in: a browser tab (as always) and the phone app's
// sign-in window, where nobody is signed in to the website.
const asked = vi.hoisted(() => ({ login: 0 }));
vi.mock("@/lib/supabase/server", () => {
  const ask = async () => {
    asked.login += 1;
    throw new Error("nobody is signed in here");
  };
  return { createServerSupabase: ask, getCurrentUser: ask };
});
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));

import ConnectDonePage from "./page";

async function page(params: Record<string, string>) {
  const stream = await renderToReadableStream(
    createElement(ConnectDonePage, { searchParams: Promise.resolve(params) }),
  );
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "").replaceAll("&amp;", "&");
}

describe("from the phone app (app=1)", () => {
  it("links back to the app with the platform and the error only", async () => {
    const html = await page({
      app: "1",
      platform: "instagram",
      error: "oauth_denied",
      error_message: "secret words",
      accountId: "acc_1",
      back: "/today",
    });
    expect(html).toContain('href="waggle://connect/done?platform=instagram&error=oauth_denied"');
    expect(html).toContain("Back to Waggle");
    expect(html).toContain("Instagram didn&#x27;t connect");
    expect(html).not.toMatch(/secret words|acc_1|today/);
    expect(asked.login).toBe(0);
  });

  it("a connect that worked", async () => {
    const html = await page({ app: "1", platform: "tiktok", connected: "tiktok" });
    expect(html).toContain('href="waggle://connect/done?platform=tiktok"');
    expect(html).toContain("TikTok is connected");
  });
});

describe("from a browser", () => {
  it("is as before, also with any other app value", async () => {
    for (const app of ["", "0", "true"]) {
      const html = await page({ platform: "instagram", back: "/today", app });
      expect(html).not.toContain("waggle://");
      expect(html).toContain('href="/today"');
      expect(html).toContain("Go back to your other Waggle tab: it already shows it.");
    }
  });
});
