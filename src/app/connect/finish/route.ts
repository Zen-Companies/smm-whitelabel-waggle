import { NextResponse, type NextRequest } from "next/server";
import { openFinishLink } from "@/features/accounts";
import { siteUrl } from "../../auth/site-url";

// "Finish on my computer" (approved 9 Dec): the emailed one-time link. Opening it (GET) uses
// nothing up: it shows a page with one button (/connect/finish/confirm), because some work email
// systems open every link to check it. The owner's tap (POST) checks the link, signs that login in
// on this browser and opens Connect with the platform ready (features/accounts). A used, expired
// or someone else's link goes to /connect/finish/ended, which says so in place.
export function GET(request: NextRequest) {
  const t = request.nextUrl.searchParams.get("t") ?? "";
  return NextResponse.redirect(
    siteUrl(request, `/connect/finish/confirm?t=${encodeURIComponent(t)}`),
  );
}

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const to = await openFinishLink(form?.get("t"));
  return NextResponse.redirect(siteUrl(request, to), 303);
}
