# Try it first Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 30-second "Try it first" on setup's Connect: one sentence (or a photo, the sample café, or a Google listing/website) → three customer questions → Waggle's real answer → Connect.

**Architecture:** A page `/connect/try` inside the `(setup)` group, one client component stepping through the board's screens, backed by server actions in `features/setup/try-first-actions.ts`. Facts are Teach Waggle entries (`needs_check`, `found_source = 'owner_demo'`), embedded at save; answers come from `generateDraft` (with an optional direct `facts` input for the sample café and held Google facts). New LLM purpose `demo`, and image input in `src/lib/llm` for the photo.

**Tech Stack:** Next.js 16, TypeScript, Supabase, AI SDK via OpenRouter, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-try-it-first-design.md` (incl. "Picks (15 Dec)" and "Copy").

## Global Constraints
- Copy verbatim from the spec's "Copy" section; no other wording changes; no toasts; Apple HIG (≥44px targets); phone first.
- Rule 2/8: AI only through `src/lib/llm`; answers only from facts; existing grounding/hand-over applies. Rule 10: never log the sentence or answers. Rule 14: no real AI calls in tests (mocks / fake OpenRouter).
- Business via `makeFirstBrand({ zernio: false })`; the sample café never writes to the owner's business.
- Facts: `kb_entries` with `needs_check = true`, `found_source = 'owner_demo'`, embedded at save (`embedEntry`); a new sentence/photo replaces the earlier `owner_demo` entries of that business.
- No limit; abuse flag: more than 30 `try_first_answered` journey steps for one login in 24 h → `Sentry.captureMessage` with ids only, once per day.
- Thin sentence copy: "Tell me a bit more: what you sell, a price, or when you're open."
- Photo: JPEG/PNG/WebP/HEIC ≤ 5 MB, read by the `demo` purpose's model (`models.setup`, Claude Haiku 5.5 in production) with the image; the image is never stored. VERIFY on staging with a real photo.

## Review Focus
1. Sample café answers must never read or write the owner's business facts (pass `facts`, no tenant writes).
2. A second sentence replaces, not adds to, earlier demo facts.
3. A sentence that is only whitespace / under 3 words / no concrete detail → the thin-sentence prompt, no AI facts saved.
4. A photo over 5 MB or of the wrong type → the "couldn't read" state, no AI call.
5. The "Not ready? Try it first ›" link must not show once an account is connected.

---

### Task 1: LLM — `demo` purpose and image input
**Files:** Modify `src/lib/llm/client.ts`, `src/lib/llm/mock.ts`, `src/lib/llm/usage.ts` (AiPurpose); Create `supabase/migrations/20261215120000_try_it_first.sql` (ai_usage purpose + 'demo'; kb_entries found_source + 'owner_demo'); Modify `src/lib/supabase/database.types.ts` only if a column type changes (none expected). Test: `src/lib/llm/client.test.ts`.
**Interfaces — Produces:** `GenerateObjectInput.purpose` adds `"demo"` (uses `models.setup`, same one-retry on classify as setup for text; no retry when an image is sent); `GenerateObjectInput.image?: { data: string /* base64 */; mediaType: string }` → sent as a user message with a text part and an image part.
- [ ] Failing tests: `purpose "demo"` uses LLM_SETUP_MODEL and records `purpose: "demo"`; with `image`, the request body's user message content contains an `image_url` part whose url starts `data:image/jpeg;base64,` and no fallback call happens when it fails.
- [ ] Implement; migration; run `npx vitest run src/lib/llm` → PASS; commit.

### Task 2: Pure demo rules
**Files:** Create `src/features/setup/try-first.ts`, `src/features/setup/try-first.test.ts`.
**Interfaces — Produces:**
- `isThinSentence(text: string): boolean` — true when trimmed < 3 words, or no digit, no "$", and fewer than 6 words.
- `demoFactsSchema` (zod): `{ facts: { title: string ≤80; content: string ≤300; kind: "price"|"hours"|"address"|"contact"|"answer" }[] (≤12) }`; `demoQuestionsSchema`: `{ questions: string[3] (each ≤80) }`; `photoReadSchema`: `{ readable: boolean; lines: string[] (≤20, each ≤120) }`.
- `demoFactsPrompt(text)`, `demoQuestionsPrompt(facts: {title;content}[])`, `photoReadPrompt()` → `{ system: string; prompt: string }` (facts only from the text; questions a customer would ask, answerable from the facts).
- `SAMPLE_CAFE: { name: "Harbour Bean Café"; facts: KbMatch[]; questions: [3] }`.
- `ABUSE_ANSWERS_PER_DAY = 30`; `isHeavyUse(answersToday: number): boolean` (> 30).
- [ ] Tests for each (thin: "I sell stuff" true, "Fades $30, walk-ins Tue–Sat" false, "" true; schemas reject 4 questions; SAMPLE_CAFE has 3 questions and ≥3 facts; isHeavyUse(31) true, (30) false).
- [ ] Implement; `npx vitest run src/features/setup/try-first.test.ts` → PASS; commit.

### Task 3: `generateDraft` direct facts
**Files:** Modify `src/features/drafting/generate.ts`; Test `src/features/drafting/generate.test.ts` (or nearest existing test file for generateDraft).
**Interfaces — Produces:** `generateDraft(deps, { ...; facts?: KbMatch[] })` — when `facts` is given, retrieval is skipped and those facts are used.
- [ ] Failing test: with `facts`, `retrieveKbEntries` is not called and the prompt contains the given fact content.
- [ ] Implement; run drafting tests → PASS; commit.

### Task 4: Server actions
**Files:** Create `src/features/setup/try-first-actions.ts` ("use server"), `src/features/setup/try-first-store.ts` (server-only I/O helpers); export from `src/features/setup/index.ts`; add journey steps `try_first_opened`, `try_first_answered`, `try_first_connect` to `src/lib/journey.ts`; make `makeFirstBrand` exported for reuse within setup.
**Interfaces — Produces (all return discriminated results, never throw to the client):**
- `tellWaggle(text: unknown): Promise<{ ok: true; questions: string[]; told: string } | { ok: false; reason: "thin" | "failed" }>` — thin → `"thin"`; else makeFirstBrand({zernio:false}), replace `owner_demo` entries, extract via `demo`, insert + `embedEntry` each, questions via `demo`; journey `try_first_opened` (once).
- `readPricePhoto(form: FormData /* file */): Promise<{ ok: true; lines: string[] } | { ok: false }>` — type/size check before any AI; `readable=false` → `{ ok: false }`.
- `askWaggle(input: unknown /* { question: string; sample?: boolean } */): Promise<{ ok: true; reply: string; checked: boolean /* needsHuman */ } | { ok: false }>` — sample → `generateDraft` with `SAMPLE_CAFE.facts`, `tenantId` of the open business if any else skip usage? (ruling: sample uses the open business's id for ai_usage when it exists; otherwise makeFirstBrand first); real → facts = retrieval + held Google facts as `KbMatch` (similarity 1); `needsHuman` → reply is the engine's or the board's "Good question! Let me check with the owner and get back to you."; journey `try_first_answered`; abuse check.
- `findListingForTry(input: { name; city })` and `answerListingForTry(input: { placeId } | { notMe: true })`, `addWebsiteForTry(url)`: reuse `searchListingAgain` / `answerListing` / `addWebsite` (creating the `business_listings` row first when missing, state `not_found`). Return the found card `{ name; city; placeId }` or `{ none: true }`, and on yes the added kinds + 3 new questions.
- [ ] Tests (unit, with mocked db/llm where the codebase pattern allows; else integration in `tests/integration/try-first.test.ts`): thin sentence → no insert, no AI; second sentence deletes earlier owner_demo rows; sample never inserts kb_entries; oversize photo → ok:false with no AI call; heavy use → Sentry message once.
- [ ] Implement; `pnpm typecheck` + tests → PASS; commit.

### Task 5: UI
**Files:** Create `src/app/(setup)/connect/try/page.tsx`, `src/features/setup/try-first-view.tsx` (client); Modify `src/features/setup/welcome-connect.tsx` (the link under the tiles, only when `connected.length === 0`).
- Steps per the board: Tell (textarea, DEMO label, extras, "Show me what customers ask", "← Connect") → Read photo (file input `accept="image/*" capture="environment"`, "Reading your price list…", result list editable, failure) → Questions (chips + "Ask your own", "Ask Waggle", "← Back", "What you told me" + Edit) → Answer (chat bubbles, label "Demo · from what you told me" / "Demo · sample café", "Try another question", "Connect Instagram so Waggle answers your real messages" → `/connect?before=instagram`, quiet "Have a Google listing or website? Add it") → Google/website (fields, "Find my business", card with "Not you?", "Added: …", "No match? That's fine — Waggle uses what you told it.", "Back to my questions").
- [ ] Render test for `welcome-connect` link visibility if the file has render tests; else a pure helper `showsTryFirst(connected: readonly string[]): boolean` with a unit test.
- [ ] typecheck, lint, tests → PASS; commit.

### Task 6: Docs and PR
- [ ] `docs/tdd.md` note; full checks (`pnpm typecheck && pnpm lint && pnpm test`; `pnpm test:db` if Docker is up); push `try-it-first`; PR into `staging` (Before this goes live: VERIFY photo reading with a real photo on staging; migration applies).
