import { answerMobile } from "@/features/mobile";

// The phone app's one endpoint (docs/tdd.md §13): POST with the login's Supabase token, e.g.
// /api/mobile/v1/approvals.decideDraft. Thin: the rules live in features/mobile.

export const maxDuration = 120;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ action: string }> },
): Promise<Response> {
  return answerMobile((await params).action, request);
}
