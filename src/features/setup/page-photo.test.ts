import { describe, expect, it, vi } from "vitest";
import type { SocialProvider } from "@/lib/social/types";
import { copyPagePhoto, PAGE_PHOTO_FAILED } from "./page-photo";

function social() {
  const uploadMedia = vi.fn(async () => ({ publicUrl: "https://media.zernio.com/abc.jpg" }));
  return { social: { uploadMedia } as unknown as SocialProvider, uploadMedia };
}

const reply = (body: Uint8Array<ArrayBuffer>, type: string, ok = true) =>
  vi.fn(async () =>
    ok
      ? new Response(body, { headers: { "content-type": type } })
      : new Response("no", { status: 403 }),
  ) as unknown as typeof fetch;

describe("a photo from the page, copied as ours", () => {
  it("downloads it and uploads it as our own media", async () => {
    const s = social();
    const r = await copyPagePhoto(
      { social: s.social, fetch: reply(new Uint8Array([1, 2, 3]), "image/jpeg") },
      { picture: "https://scontent.example/p.jpg?oh=1" },
    );
    expect(r).toEqual({ url: "https://media.zernio.com/abc.jpg" });
    expect(s.uploadMedia).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "page-photo.jpg", contentType: "image/jpeg" }),
    );
  });

  it("refuses links that aren't https, failed downloads and files that aren't photos", async () => {
    const s = social();
    const ok = reply(new Uint8Array([1]), "image/png");
    expect(
      await copyPagePhoto({ social: s.social, fetch: ok }, { picture: "http://x/p.png" }),
    ).toEqual({ error: PAGE_PHOTO_FAILED });
    expect(
      await copyPagePhoto(
        { social: s.social, fetch: reply(new Uint8Array([1]), "image/png", false) },
        { picture: "https://x/p.png" },
      ),
    ).toEqual({ error: PAGE_PHOTO_FAILED });
    expect(
      await copyPagePhoto(
        { social: s.social, fetch: reply(new Uint8Array([1]), "text/html") },
        { picture: "https://x/p.png" },
      ),
    ).toEqual({ error: PAGE_PHOTO_FAILED });
    expect(s.uploadMedia).not.toHaveBeenCalled();
  });

  it("refuses a photo over 5 MB", async () => {
    const s = social();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    expect(
      await copyPagePhoto(
        { social: s.social, fetch: reply(big, "image/jpeg") },
        { picture: "https://x/p.jpg" },
      ),
    ).toEqual({ error: "That photo is over 5 MB. Upload a smaller one." });
  });
});
