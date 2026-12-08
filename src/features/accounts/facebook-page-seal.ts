import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// The Facebook picker's cookie (8 Dec) holds the sign-in token between the return and the pick,
// so it is encrypted and authenticated (AES-256-GCM), never readable or changeable in the
// browser. The key is derived (HKDF-SHA256, its own label) from a server secret the app already
// has; no new env var. Pure apart from the random IV.

const LABEL = "waggle:facebook-page-picker:v1";

function keyFrom(secret: string): Buffer {
  if (!secret) throw new Error("no secret for the picker cookie");
  return Buffer.from(hkdfSync("sha256", secret, "", LABEL, 32));
}

/** base64url(iv | tag | ciphertext) of the JSON value. */
export function seal(value: unknown, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** The sealed value, or null when it was changed, sealed with another key, or isn't ours. */
export function unseal(raw: string | undefined | null, secret: string): unknown {
  if (!raw || raw.length > 8000) return null;
  try {
    const buf = Buffer.from(raw, "base64url");
    if (buf.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const text = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString(
      "utf8",
    );
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
