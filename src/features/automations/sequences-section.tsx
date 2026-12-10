"use client";

import { X } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { platformLabel } from "@/lib/social/platforms";
import { saveSequence, type AutomationFormState } from "./actions";
import type { AutomationAccount } from "./comment-dm-form";
import { needsTemplate } from "./sequence";

export type SequenceTemplate = { name: string; language: string; variables: number; body: string };

type Unit = "now" | "hours" | "days";
type DraftStep = { amount: number; unit: Unit; text: string; template: string };

const minutes = (s: DraftStep) => (s.unit === "now" ? 0 : s.unit === "hours" ? s.amount * 60 : s.amount * 1440);
const tKey = (t: SequenceTemplate) => `${t.name}|${t.language}`;

/** The new sequence form (T77c, design "Automations · Sequences"). */
export function SequenceForm({
  accounts,
  templates,
  onDone,
}: {
  accounts: AutomationAccount[];
  templates: Record<string, SequenceTemplate[]>;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState<AutomationFormState, FormData>(
    async (prev, data) => {
      const next = await saveSequence(prev, data);
      if (next.savedAt && !next.error) onDone();
      return next;
    },
    {},
  );
  const [accountId, setAccountId] = useState(accounts[0]?.zernioId ?? "");
  const [steps, setSteps] = useState<DraftStep[]>([
    { amount: 0, unit: "now", text: "Hi {first name}! Thanks for visiting.", template: "" },
    { amount: 2, unit: "days", text: "", template: "" },
  ]);
  const account = accounts.find((a) => a.zernioId === accountId);
  const platform = account?.platform ?? "";
  const tpls = templates[accountId] ?? [];
  const payload = steps.map((s) => {
    const wait = minutes(s);
    const t = tpls.find((x) => tKey(x) === s.template);
    return needsTemplate(platform, wait) && t
      ? { waitMinutes: wait, template: { name: t.name, language: t.language, variables: t.variables } }
      : { waitMinutes: wait, text: s.text };
  });
  const update = (i: number, patch: Partial<DraftStep>) =>
    setSteps((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="steps" value={JSON.stringify(payload)} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="seq-name" className="text-sm font-medium">
          Name
        </label>
        <input id="seq-name" name="name" placeholder="New customer welcome" className="field" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="seq-account" className="text-sm font-medium">
          Send from
        </label>
        <select id="seq-account" name="accountId" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="field">
          {accounts.map((a) => (
            <option key={a.zernioId} value={a.zernioId}>
              {platformLabel(a.platform)} @{a.username ?? "account"}
            </option>
          ))}
        </select>
      </div>
      <ol className="flex flex-col gap-2">
        {steps.map((s, i) => {
          const late = needsTemplate(platform, minutes(s));
          return (
            <li key={i} className="border-line flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <b className="font-semibold">Message {i + 1}</b>
                <span className="text-ink-2">{i === 0 ? "when they're added," : "after the previous one,"}</span>
                {s.unit !== "now" && (
                  <input
                    type="number"
                    min={1}
                    max={90}
                    aria-label={`Message ${i + 1}: how long to wait`}
                    value={s.amount}
                    onChange={(e) => update(i, { amount: Number(e.target.value) || 1 })}
                    className="field h-9 w-20 py-1"
                  />
                )}
                <select
                  aria-label={`Message ${i + 1}: wait`}
                  value={s.unit}
                  onChange={(e) => update(i, { unit: e.target.value as Unit, amount: s.amount || 1 })}
                  className="field h-9 w-36 py-1"
                >
                  <option value="now">right away</option>
                  <option value="hours">hours later</option>
                  <option value="days">days later</option>
                </select>
                <button type="button" aria-label={`Remove message ${i + 1}`} onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} className="hover:bg-subtle ml-auto inline-flex size-8 items-center justify-center rounded-md">
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              {late ? (
                tpls.length ? (
                  <select aria-label={`Message ${i + 1}: WhatsApp template`} value={s.template} onChange={(e) => update(i, { template: e.target.value })} className="field">
                    <option value="">Pick an approved template</option>
                    {tpls.map((t) => (
                      <option key={tKey(t)} value={tKey(t)}>
                        {t.name} ({t.language}) · {t.body.slice(0, 60)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="meta">A day or more later, WhatsApp only allows an approved template, and this number has none yet. Add one in Settings → WhatsApp templates.</p>
                )
              ) : (
                <textarea aria-label={`Message ${i + 1}: text`} rows={2} value={s.text} onChange={(e) => update(i, { text: e.target.value })} className="field min-h-16 py-2" />
              )}
              {late && <span className="meta">Meta charges for template messages on your WhatsApp account.</span>}
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" className="self-start" onClick={() => setSteps((all) => [...all, { amount: 1, unit: "days", text: "", template: "" }])}>
        + Add a message
      </Button>
      <p className="meta">{"{first name}"} is filled in for each person.</p>
      <label className="flex min-h-9 items-center gap-3 text-sm">
        <input type="checkbox" name="exitOnReply" value="yes" defaultChecked className="size-4" />
        Stop when they reply
      </label>
      <p className="meta">It always stops for anyone who unsubscribes.</p>
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" name="intent" value="on" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Turn on"}
        </Button>
        <Button type="submit" name="intent" value="draft" variant="secondary" disabled={pending}>
          Save as draft
        </Button>
        <Button type="button" variant="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
