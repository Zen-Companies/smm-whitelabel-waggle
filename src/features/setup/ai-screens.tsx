import {
  AI_ASSISTANTS,
  AI_KEYS,
  FIELD_LABEL,
  loadRealQuestions,
  loadToCheck,
  mcpAddress,
  PASTE_MAX,
  pastePrompt,
  reviewTitle,
  START_MESSAGE,
  stepParts,
  type AiKey,
} from "@/features/ai-setup";
import type { ServiceClient } from "@/lib/supabase/service";
import { AiConnect, type AiView } from "./ai-connect";
import { AiPaste } from "./ai-paste";
import { AiReview, type ReviewItemView } from "./ai-review";
import type { TeachWay } from "./ai-flow";

// Set up with your AI's screens inside setup (board approved 30 Nov), loaded on the server.

export async function loadTeachWay(
  db: ServiceClient,
  tenantId: string,
): Promise<{ teachWay: TeachWay | null; reviewed: boolean }> {
  const { data } = await db
    .from("tenants")
    .select("teach_way, ai_setup_reviewed_at")
    .eq("id", tenantId)
    .maybeSingle();
  const w = data?.teach_way;
  return {
    teachWay: w === "ai" || w === "questions" ? w : null,
    reviewed: !!data?.ai_setup_reviewed_at,
  };
}

export function AiConnectScreen({ ai }: { ai?: string }) {
  const views: AiView[] = AI_KEYS.map((k) => {
    const a = AI_ASSISTANTS[k];
    return {
      key: a.key,
      label: a.label,
      steps: a.steps.map(stepParts),
      connectorsUrl: a.connectorsUrl,
      note: a.note,
      phone: a.phone,
      openChat: a.openChat,
      alsoOpen: a.alsoOpen,
    };
  });
  const initial: AiKey = AI_KEYS.find((k) => k === ai) ?? "claude";
  return (
    <AiConnect
      assistants={views}
      initial={initial}
      address={mcpAddress(process.env.APP_URL)}
      start={START_MESSAGE}
    />
  );
}

export async function AiReviewScreen({
  db,
  tenantId,
  finished,
}: {
  db: ServiceClient;
  tenantId: string;
  finished: boolean;
}) {
  const items = await loadToCheck(db, tenantId);
  const views: ReviewItemView[] = items.map((i) => ({
    id: i.id,
    kind: i.kind,
    label: i.field ? FIELD_LABEL[i.field] : "",
    title: i.title,
    content: i.content,
    price: i.price,
    examples: i.examples,
  }));
  return (
    <AiReview
      title={reviewTitle(items)}
      items={views}
      next={finished ? "Save to business info" : "Next, what you missed"}
      emptyBack={finished ? "/teach/business-info" : "/setup?screen=ai"}
    />
  );
}

export async function AiPasteScreen({
  db,
  tenantId,
  businessName,
}: {
  db: ServiceClient;
  tenantId: string;
  businessName: string | null;
}) {
  const questions = await loadRealQuestions(db, tenantId);
  return (
    <AiPaste
      prompt={pastePrompt({ businessName, questions: questions.map((q) => q.question) })}
      max={PASTE_MAX}
    />
  );
}
