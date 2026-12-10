import { describe, expect, it } from "vitest";
import { sniffPictureType } from "./pictures";

describe("sniffPictureType (the bytes, not the browser's word)", () => {
  it("knows PNG, JPEG and WebP by their first bytes", () => {
    expect(sniffPictureType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      "image/png",
    );
    expect(sniffPictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(sniffPictureType(webp)).toBe("image/webp");
  });
  it("refuses anything else, whatever it's called", () => {
    expect(sniffPictureType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffPictureType(new TextEncoder().encode("<html>"))).toBeNull();
    expect(sniffPictureType(new Uint8Array([]))).toBeNull();
  });
});
