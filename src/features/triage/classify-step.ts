import * as Sentry from "@sentry/nextjs";
import type { Step } from "@/features/inbox";
import { writeAudit } from "@/lib/audit";
import { businessContext } from "@/lib/classifier/business-context";
import { JEV_QUESTIONS_VERSION } from "@/lib/classifier/jev-questions";
import { LLM_CLASSIFY_PROMPT_VERSION } from "@/lib/classifier/llm";
import type { Classifier } from "@/lib/classifier/types";
import type { Json } from "@/lib/supabase/database.types";

// The `new` job step (docs/tasks.md T7): classify, store the result on the item, move to
// `classified`. Message text goes to the classifier only; logs and audit rows carry ids/scores.

export function createClassifyStep(deps: { classifier: Classifier }): Step {
  return async (item, ctx) => {
    const { data: row, error } = await ctx.db
      .from("inbound_items")
      .select("text, kind, tenants!inner (name, business_profile, business_profile_updated_at)")
      .eq("id", item.id)
      .single();
    if (error) throw new Error(`classify: item lookup failed: ${error.message}`);
    const { text, kind, tenants } = row as unknown as {
      text: string;
      kind: "comment" | "dm" | "review" | "call";
      tenants: {
        name: string;
        business_profile: string;
        business_profile_updated_at: string | null;
      };
    };
    // T82b: a missed call or voicemail goes to the owner; nothing is sent to a classifier.
    if (kind === "call") {
      return { event: "escalate", details: { policyReason: "missed_call", classified: false } };
    }
    // The owner's profile when there is one, else the name (T25). Recorded below by source and
    // timestamp, never as text.
    const context = businessContext({
      name: tenants.name,
      profile: tenants.business_profile,
    });

    // ctx.callSignal() caps the LLM fallback at 20 s; FallbackClassifier gives Jev its own 3 s.
    const result = await deps.classifier.classify(
      {
        tenantId: item.tenantId,
        itemId: item.id,
        text,
        kind,
        businessContext: context.text,
        businessName: tenants.name.trim(),
      },
      { signal: ctx.callSignal() },
    );

    const confidence = Math.round(result.confidence * 10_000) / 10_000;
    const { error: updateError } = await ctx.db
      .from("inbound_items")
      .update({
        category: result.category,
        confidence,
        classifier_used: result.provider,
        classifier_scores: (result.scores ?? null) as Json,
      })
      .eq("id", item.id);
    if (updateError) throw new Error(`classify: storing result failed: ${updateError.message}`);

    if (result.fallbackReason) {
      await writeAudit(ctx.db, {
        tenantId: item.tenantId,
        itemId: item.id,
        action: "classifier_fallback",
        actor: "system",
        details: {
          reason: result.fallbackReason,
          status: result.fallbackStatus ?? null,
          used: result.provider,
          model: result.model,
        },
      });
      // Jev failing quietly (3 Dec): from 20 Nov to 3 Dec every message fell back unnoticed. One
      // Sentry issue for all of them (same fingerprint), so an alert rule can watch its count.
      // Ids and codes only, never the message.
      Sentry.captureMessage("classifier fell back from Jev", {
        level: "warning",
        fingerprint: [
          "classifier-fallback",
          result.fallbackReason,
          String(result.fallbackStatus ?? ""),
        ],
        tags: {
          fallback_reason: result.fallbackReason,
          jev_status: String(result.fallbackStatus ?? "none"),
        },
        extra: { itemId: item.id, tenantId: item.tenantId },
      });
    }

    return {
      event: "classified",
      details: {
        category: result.category,
        confidence,
        classifierUsed: result.provider,
        model: result.model,
        unclearReason: result.reason,
        fallbackReason: result.fallbackReason,
        scores: (result.scores ?? undefined) as Json | undefined,
        businessContext: context.source,
        // T29: which wording classified it (the job always runs the current versions).
        promptVersion:
          result.provider === "jev" ? JEV_QUESTIONS_VERSION : LLM_CLASSIFY_PROMPT_VERSION,
        profileUpdatedAt:
          context.source === "profile" ? tenants.business_profile_updated_at : undefined,
      },
    };
  };
}
