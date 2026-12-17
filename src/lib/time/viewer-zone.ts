import "server-only";
import { cookies } from "next/headers";
import { mobileContext } from "@/lib/mobile/context";
import { TZ_COOKIE, validTimeZone } from "./zone";

/** The signed-in viewer's time zone from their browser or phone, or "UTC" when it has said none. */
export async function viewerTimeZone(): Promise<string> {
  const mobile = mobileContext();
  if (mobile) return validTimeZone(mobile.timeZone);
  return validTimeZone((await cookies()).get(TZ_COOKIE)?.value);
}
