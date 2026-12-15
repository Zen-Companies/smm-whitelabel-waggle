# Connect friction (option 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** More new owners try to connect: a trust line on Connect, three clearer lines and "Do it on my computer" in "Before you connect", and a once-per-owner `connect_nudge` event to HighLevel when someone leaves without connecting.

**Architecture:** Copy lives in the existing pure helpers (`connect-help.ts`) and components (`welcome-connect.tsx`, `connect-step-parts.tsx`). "Do it on my computer" reuses the 9 Dec finish-on-computer email (`sendFinishLink`, attemptId null) behind a new setup action that first makes the business when there is none. The nudge is a jobs-route sweep that queues one CRM event per new owner, through the existing `queueCrmEvent` and the CRM catalog/fields.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-connect-friction-design.md` (approved with the canvas board "Connect friction: the whole flow (15 Dec)").

## Global Constraints

- Exact new words (board, approved 15 Dec):
  - Connect trust band, added after today's line: "You log in on each platform's own page. Waggle never sees your password."
  - Before you connect: "{Label} will ask you to log in once."
  - Before you connect, phones only: "Your phone can fill in your {Label} password: tap the 🔑 key above the keyboard."
  - Before you connect: "Next, {Label} asks to let Waggle read and answer your messages and comments. Nothing is posted without your OK."
  - Phones only, quiet link in the sheet under Pick another: "Do it on my computer"
- Never change other existing wording. No toasts (design.md §4). Apple HIG sizes (≥44px targets).
- Nudge: event `connect_nudge`, once per owner login (dedupe key `connect_nudge`), 1 hour after sign-up; reasons `never_tried | abandoned | failed`; Waggle sends no email/SMS itself (HighLevel does). Ids and plain values only (rule 10).
- Only Instagram, Facebook and TikTok have "Before you connect" (today's rule).
- Commits: no Claude attribution line (owner's hard rule).

## Review Focus

1. A phone owner with **no business yet** taps "Do it on my computer": the business is made, the email is sent, and the sheet says where it went (no "failed").
2. A login that **joined someone's team** (no business of their own) must never get `connect_nudge`.
3. A connect **still in progress** (open try, < 2 h) must not be nudged as `never_tried`; it waits.
4. Someone who connected **any** platform (even later disconnected) is never nudged.
5. Users who signed up **before this release** must not all get nudged at once on deploy (only sign-ups within the last 48 h are considered).

---

### Task 1: Copy — trust line and the three "Before you connect" lines

**Files:**
- Modify: `src/features/setup/connect-help.ts` (`beforeConnectChecks`)
- Modify: `src/features/setup/connect-step-parts.tsx` (`BeforeConnect` renders the new lines)
- Modify: `src/features/setup/welcome-connect.tsx` (TrustBand, ~line 452)
- Test: `src/features/setup/connect-help.test.ts`

**Interfaces:**
- Produces: `beforeConnectChecks(platform, label, phone): { checks: string[]; tip: string | null; login: string; password: string | null; permission: string }`

- [ ] **Step 1: Failing tests** in `connect-help.test.ts`:
  - `beforeConnectChecks("instagram","Instagram",true)` → `login` = "Instagram will ask you to log in once.", `password` = "Your phone can fill in your Instagram password: tap the 🔑 key above the keyboard.", `permission` = "Next, Instagram asks to let Waggle read and answer your messages and comments. Nothing is posted without your OK."; existing `checks` and `tip` unchanged.
  - Same with `phone=false` → `password` is `null`.
  - `"tiktok","TikTok",true` → strings with "TikTok".
- [ ] **Step 2:** Run `pnpm vitest run src/features/setup/connect-help.test.ts` → FAIL.
- [ ] **Step 3:** Add the three fields to `beforeConnectChecks`. In `BeforeConnect`, render `login` and `permission` as plain lines under the checks list (text-sm, ink-2), `password` under them (phones only), before today's `tip`. Add the trust sentence to `TrustBand` in `welcome-connect.tsx` after "Waggle only reads until you tell it to reply." (keep the Free sentence after it).
- [ ] **Step 4:** Run the test → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** Commit "Connect friction: trust line and Before you connect lines (board approved 15 Dec)".

### Task 2: "Do it on my computer" in the sheet (phones)

**Files:**
- Create: `src/features/accounts/finish-on-computer-button.tsx` (client; extracted from `connect-rescue-note.tsx`'s send/sent/error states)
- Modify: `src/features/accounts/connect-rescue-note.tsx` (use the extracted piece; its words unchanged)
- Modify: `src/features/accounts/index.ts` (export it)
- Modify: `src/features/setup/actions.ts` (new action)
- Modify: `src/features/setup/connect-step-parts.tsx` (`BeforeConnect` shows it on phones)
- Test: `src/features/setup/actions.test.ts` or a focused test for the new action's branching if setup actions have tests; else `tests/integration/connect-finish.test.ts` (extend: a finish link with `attemptId: null` is made and redeemable)

**Interfaces:**
- Consumes: `sendFinishLink({ platform, attemptId }): Promise<SendFinishLinkResult>` (accounts, existing), `makeFirstBrand({ zernio: true })` (setup/actions.ts, existing, private).
- Produces: `sendFinishLinkFromConnect(platform: unknown): Promise<SendFinishLinkResult>` in `src/features/setup/actions.ts` ("use server"): `makeFirstBrand({ zernio: true })` when the org has no business, then `sendFinishLink({ platform, attemptId: null })`.
- Produces: `<FinishOnComputerButton platform label send={(p) => Promise<SendFinishLinkResult>} buttonLabel />` — idle: quiet link-style button with `buttonLabel`; sending: "Sending…"; sent: today's `finishSentText(email, label)` title + body and "Send it again"; error: today's `errorText`.

- [ ] **Step 1: Failing test:** integration `connect-finish.test.ts` — `makeFinishLink` with `attemptId: null` returns ok and `peekFinishLink` finds it (proves the before-any-try path at the data layer).
- [ ] **Step 2:** Run `pnpm vitest run --config vitest.integration.config.mts tests/integration/connect-finish.test.ts` → FAIL only if the null path breaks; if it already passes, keep it as the regression test and continue.
- [ ] **Step 3:** Extract `FinishOnComputerButton`; `ConnectRescueNote` uses it with `buttonLabel="Finish on my computer"` and `send={(p)=>sendFinishLink({platform:p, attemptId})}` (behaviour unchanged). Add `sendFinishLinkFromConnect`. In `BeforeConnect`, when `phone`, render `<FinishOnComputerButton buttonLabel="Do it on my computer" send={sendFinishLinkFromConnect} …/>` under "Pick another" (order 3 on phones, before "Having trouble?").
- [ ] **Step 4:** `pnpm typecheck && pnpm lint && pnpm vitest run src/features/accounts src/features/setup` → PASS; integration test → PASS.
- [ ] **Step 5:** Commit "Connect friction: Do it on my computer in Before you connect (phones)".

### Task 3: `connect_nudge` to HighLevel

**Files:**
- Modify: `src/lib/crm/catalog.ts` (event + field `waggle_connect_nudge` in `CRM_CONNECT_FIELDS`)
- Modify: `src/features/crm/fields.ts` (`connectFields` fills platform + nudge reason for `connect_nudge`)
- Create: `src/features/accounts/connect-nudge.ts` (pure) and `connect-nudge-store.ts` (I/O)
- Modify: `src/features/accounts/index.ts`, `src/app/api/jobs/process/route.ts` (call the sweep, like `sweepAbandonedConnects`)
- Modify: `src/features/crm/README.md` (the event for Walter)
- Test: `src/features/accounts/connect-nudge.test.ts`, `src/features/crm/fields.test.ts`, `tests/integration/connect-nudge.test.ts`

**Interfaces:**
- Produces (pure): `nudgeReason(input: { signedUpAt: Date; now: Date; latestTry: { outcome: string | null; startedAt: Date } | null; everConnected: boolean }): "never_tried" | "abandoned" | "failed" | "wait" | null`
  - `everConnected` → `null`; signed up < 1 h ago → `"wait"`; no try → `"never_tried"`; try outcome `failed` → `"failed"`; `abandoned` or `returned_without_account` → `"abandoned"`; outcome `null` (still open) → `"wait"`; `connected` → `null`.
- Produces (I/O): `queueConnectNudges(db: ServiceClient, now = new Date()): Promise<number>` — candidates: logins created between now−48 h and now−1 h that own a personal organization, have no `crm_events` with dedupe `connect_nudge:<user>`, and did not only join a team (same rule as sign-up: `invites_for_user` empty or they own a business). For each, `nudgeReason`; on a reason, `queueCrmEvent(db, { event: "connect_nudge", userId, orgId, dedupeKey: "connect_nudge", details: { nudge_reason, connect_platform } })`. Returns how many were queued. At most 50 per run.

- [ ] **Step 1: Failing tests:**
  - `connect-nudge.test.ts`: each `nudgeReason` branch above (6 cases), incl. 59 min → `"wait"`, open try → `"wait"`.
  - `fields.test.ts`: a `connect_nudge` snapshot with details `{ nudge_reason: "never_tried", connect_platform: "" }` → `waggle_connect_nudge: "never_tried"`, `waggle_connect_platform: ""`; `connect_failed` fields unchanged.
  - `tests/integration/connect-nudge.test.ts`: a login created 2 h ago with no try → one `connect_nudge` row; running again → still one; a login with a connected social account → none; a login created 3 days ago → none; a login created 10 min ago → none; a login that accepted a team invite and owns no business → none.
- [ ] **Step 2:** Run them → FAIL.
- [ ] **Step 3:** Implement `nudgeReason`, `queueConnectNudges`, catalog entry ("A new owner left without connecting: 1 h after sign-up with no try, or a try abandoned or failed, and nothing connected since. Once per owner. Walter's workflow sends the email and SMS (15 Dec)"), the field, `connectFields` for `connect_nudge`, the jobs-route call (with `.catch` → Sentry, like its neighbours, and the count in the run summary), and the README line.
- [ ] **Step 4:** `pnpm typecheck && pnpm lint && pnpm test`; integration tests above → PASS.
- [ ] **Step 5:** Commit "Connect friction: connect_nudge to HighLevel, once per new owner".

### Task 4: Docs, PR

**Files:** `docs/tdd.md` (one bullet under Connect), `docs/superpowers/specs/2026-12-15-connect-friction-design.md` (copy from the main folder), this plan.

- [ ] **Step 1:** Add the tdd note; copy the spec into the branch.
- [ ] **Step 2:** `pnpm typecheck && pnpm lint && pnpm test`, then `pnpm test:db`.
- [ ] **Step 3:** Commit, push branch `connect-friction`, open a PR into `staging` (release note row; "Before this goes live": Walter adds the `connect_nudge` workflow and the `waggle_connect_nudge` field in HighLevel).
