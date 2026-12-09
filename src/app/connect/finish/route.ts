import { NextResponse, type NextRequest } from "next/server";
import { openFinishLink } from "@/features/accounts";
import { siteUrl } from "../../auth/site-url";

// "Finish on my computer" (approved 9 Dec): the emailed one-time link. Checks it, signs that login
// in on this browser and opens Connect with the platform ready (features/accounts). A used,
// expired or someone else's link goes to /connect/finish/ended, which says so in place.
export async function GET(request: NextRequest) {
  const to = await openFinishLink(request.nextUrl.searchParams.get("t"));
  return NextResponse.redirect(siteUrl(request, to));
}
