# Onboarding audit, 10 Dec

**Where we are:** onboarding was changed by many pull requests (Walter's combined onboarding, the
onboarding gate, the phone step, the card/plan step, the phone-connect rescue, Set up with your AI
#121, Know the business faster #184). Febron hit a Settings crash and wrong Back buttons on
staging. This audit walked the flow locally (mock Zernio, mock AI, `QUIET_PATH_ENABLED=true`, Free
organizations, Stripe test keys) on branch `onboarding-audit-fixes` (from `staging`), and read the
code. Fixes are on that branch only: **not merged, not on staging**.

Approved order (board "Combined onboarding 1/2", canvas "Waggle screens v3"): sign up → phone →
connect 1 account → the read → "What do you want to fix first?" (DMs or engagement) → that path →
plan/card step → first win → the app.

## The table

Legend: OK, BUG (fixed on this branch), Built (Febron's decision of 10 Dec, built on this branch), NOTE (works, worth knowing).

| Screen | Control | Goes to today | Should go to | |
|---|---|---|---|---|
| Sign up (Google) | Sign up with Google | Google → `/settings` (sign-in's default) → `/phone?next=/settings` | `/connect` like email sign-up | BUG, fixed |
| Sign in (Google), brand-new login | Sign in with Google | `/settings` → `/phone?next=/settings` | `/connect` (via the phone step's rule below) | BUG, fixed |
| Phone "Where should we text you?" | Continue (no business yet, next = an app page) | `/settings`, which crashed on staging ("Something went wrong") | `/connect` | BUG, fixed |
| Phone | Continue (next = `/connect`) | `/connect` | same | OK |
| Phone | Continue with no number | Browser's "fill in this field" bubble | same | OK |
| Phone | Need help? | Help panel in place | same | OK |
| Phone | browser Back | `/connect` → straight back to `/phone` | same (nothing before it to go to) | NOTE |
| Phone | Sign out (new) | `/login` | same | Built (b4) |
| Any app page mid-onboarding | open it (link, typed, Back) | Was: from a setup link, marked onboarding done ("left") | Back to `/setup`, nothing marked | Built (b2) |
| Any app page (Settings, Today…), organization but no business | open it | Every part of the app shell redirected to Connect on its own, mid-stream | One redirect to Connect before the shell | BUG, fixed |
| Connect | Connect (Facebook, Instagram…) | Opens "Before you connect" (`?before=`) | same | OK |
| Before you connect | browser Back | Closes the sheet (`/connect`) | same | OK |
| Before you connect | ×, Esc, backdrop | Pushed `/connect`: browser Back then reopened the sheet | Replace: Back goes to the page before Connect | BUG, fixed |
| Before you connect | Pick another | Same push as × | Replace | BUG, fixed |
| Before you connect | Continue to Instagram | Connecting screen → `/setup` (replace) → the read | same | OK |
| Before you connect | Having trouble? | Help in place | same | OK |
| Connect | Show more places, How to switch, Having trouble? | In place | same | OK |
| Connect | Sign out | `/login` | same | OK |
| Connect | "Can't connect right now? Set up with your AI anyway" | Hidden with `QUIET_PATH_ENABLED` (code kept) | — | NOTE (see c) |
| Setup header | waggle. logo | `/connect` (a connected owner bounces to `/setup`) | same | OK |
| Reading (step 2) | Switch (not the right account) | Connect | same | OK |
| Choice "Here's what Waggle found" | Get more engagement | "What Waggle found" in place (same URL) | same | OK |
| Choice | Get on top of my DMs, under 5 waiting | 5a "Nothing to catch up on" in place | same | OK |
| 5a | See what Waggle found → | Switches the pick to engagement, "What Waggle found" | same | OK |
| 5a | Get more messages | Engagement path in place | same | OK |
| 5a | Go to my home | `/catch-up` → `/today` (Free home) | Ends onboarding (`go_home`), then home | Built (b2) |
| What Waggle found | ← Back | Clears the pick, reloads: the choice | same | OK |
| What Waggle found | Skip | step 3 / `/catch-up` (Free) | same | OK |
| What Waggle found | Write my first post | `/setup/first-post` | same | OK |
| First post | ← Back (top) | `/setup` (the engagement screen) | same | OK |
| "What do you want to fix first?" (account read before) | Get on top of my DMs | Was: `router.push` to `/catch-up` → `/today`, the Free home that leads with the Solo offer ("plan page"), onboarding marked **left** | 5a in its read-before form, in onboarding | Built (b1) |
| same | Get more engagement | `/setup/first-post` | same | OK |
| After leaving to Today | browser Back to `/setup` | The old choice from the browser's cache; picking on it worked, but the next screens' Back (and the browser's) opened the app's assistant chat ("Waggle · Your assistant", ← Today) because onboarding was marked done | Back into setup's own screens | BUG, fixed (reopens onboarding on a pick) |
| Assistant chat in the app (`/setup?screen=chat`) | ← Today | `/today` | `/today` in the app (8 Dec decision) | OK in the app; reached from onboarding only through the bug above |
| Set up with your AI screens (`?screen=ai`, `ai-paste`, `ai-review`) | ← Business info | `/teach/business-info` | same: with the flag on, they're only opened from Business info | OK |
| ai-paste | Save | `/setup?screen=ai-review` (push) | same | OK |
| What Waggle found, opened without the choice (flag off or the choice failed to load) | ← Back | `/connect`, which bounces a connected owner straight back to `/setup` | — | NOTE (dead Back; only off the flag) |
| DMs plan (Free, connect more) | ← Back | `/setup/answer` or `/connect-more?from=next-posts` | same | OK |
| Engagement plan | ← Back to your posts | `/setup/next-posts` | same | OK |
| `/setup` frame on Free | Finish later | Was not shown | Shown; ends onboarding (`finish_later`), then Today | Built (b3) |

## Findings

### (a) Clear bugs, fixed on `onboarding-audit-fixes`

1. **Settings crash after the phone step.** A Google sign-up came back to `/settings` (sign-in's
   default `next`), the phone step then went to `/settings` with an organization but no business,
   and the app's shell (sidebar, header, banners, the page) each found no business inside its own
   Suspense boundary, after the page had started streaming. On staging this ended in the root
   error page. Fixes: Google sign-up comes back to `/connect` (`googleSignupNext`); the phone step
   never sends someone with no business to an app page (`phoneNext`); the app's layout redirects
   to Connect once, before rendering the shell, when there's no business (`noBusinessFirst`).
   Reproduced locally: the blank `/settings` then `/connect`; the crash page itself only shows on
   the production build, so not reproduced locally.
2. **Back buttons after leaving to the app.** Picking DMs on the read-before choice (or 5a's Go to
   my home) leaves onboarding for the app and marks it done ("left"). Browser Back showed the old
   choice; a pick there worked, but `/setup` was by then the app's assistant chat, so the next
   screens' ← Back and the browser's Back opened the chat with ← Today. Fix: picking where to start
   on setup's choice reopens onboarding when it was only "left" (audited `onboarding_reopened`).
3. **"Before you connect" × and Pick another pushed `/connect`**, so browser Back reopened the
   sheet. Now they replace.

### (b) Febron's decisions (10 Dec), built on this branch

1. **"Get on top of my DMs" never jumps to the app.** On the read-before choice it now opens 5a
   "Nothing to catch up on" in place, like a DMs pick with little waiting, and stays in
   onboarding (the pick is saved, so a reload opens 5a again). 5a's read-before form drops what
   needs a read (the platform line, the numbers card, "Why it's this quiet") and shows the
   read-before choice's own line instead: "Waggle will catch every new DM from here on." Its
   "Get more messages" opens the first post, as engagement does there. No new words.
2. **Only 3 things end onboarding:** Finish later, Go to my home, the first win.
   - Finish later and Go to my home are forms now (`ExitLink`, `leaveOnboarding`), stored as
     `finish_later` / `go_home` (migration `20261210160000_onboarding_exits.sql`, pgTAP
     `onboarding_exits.test.sql`; the column is text, so the generated types don't change),
     audited as `onboarding_done` with how.
   - The onboarding gate no longer marks anything ("left" is gone): any app page opened
     mid-onboarding, from a setup link or not, goes back to `/setup`. It opens Settings → Account,
     Settings → Accounts (setup's own "manage accounts" links), Your plan and Staff. It holds only
     those who set the business up (a teammate's "Go to Today" never loops), and it counts only
     `onboarding_done_at` (not `setup_done_at`, which Free sets the moment 5a shows).
   - A pick on setup's choice after a way out reopens onboarding (`left`, `finish_later`,
     `go_home`; never a first win).
   - Judgement calls, to confirm: step 2's "Skip for now" (straight to the Inbox) now counts as
     Finish later, and Free's "Skip" on "What Waggle found" (to Free's home) as Go to my home;
     as plain links the gate would bring them straight back, so the buttons would do nothing.
     Wording unchanged.
3. **Free owners get Finish later** on `/setup`, like everyone (top right of setup's frame).
4. **The phone step has a quiet Sign out** at the top, beside Need help?, like Connect. The number
   stays required.

Also fixed while checking: the setup header's way out was read from the first page loaded, so
after moving from `/setup` to `/setup/first-post` in the app there was no Finish later (and after
Connect a stale Sign out). It now follows the page shown (`HeaderExitView`).

Not changed, still plain links into the app (they bring the owner back to setup if onboarding isn't
done; most only show after the first win): "Skip for now" on Connected and Next account, "Not now"
on next posts, "Go to Today" on Scheduled and the chat's end, "Go to dashboard" on What's waiting.

### (c) Leftovers from old iterations (listed, not deleted)

- "Set up with your AI anyway" on Connect: hidden by `QUIET_PATH_ENABLED`; `setUpWithAiAnyway` and
  the `teach` choice screen are reachable only with the flag off.
- `aiScreenToOpen`'s `auto` path (opening the AI choice by itself): flag off only.
- `/welcome` handled as an old name of `/connect` in `isSignupStartPath` and the gate's setup pages.
- `freeGate`'s non-`freeApp` branch (Free owners sent to `/catch-up`): flag off only.
- `quietRead`'s `!enabled` branches and QuietView's `/connect` Back (not from the choice): flag off.
- `SetupView`'s `go` prop ("past the reading screen"): ignored, kept for old links.
- `SetupFrame`'s `step` and `done` props: kept for callers, nothing drawn from them.

## Checked

- Vitest: `src/lib`, `src/features/{setup,auth,tenants,account,billing}`, `src/app`: all pass.
- `tsc --noEmit`, eslint on the changed files: clean.
- Integration: `tests/integration/onboarding-exits.test.ts` (the ways out stored, audited, once;
  the database refuses anything else). pgTAP: `onboarding_exits.test.sql`.
- In the browser, desktop and a 390px frame: the read-before DMs path stays on 5a (and after a
  reload), Get more messages opens the first post; a normal DMs pick opens 5a; `/inbox` and
  `/today` opened mid-onboarding come back to `/setup`; Go to my home and Finish later (Free)
  store `go_home` / `finish_later` and open Today; Sign out on the phone step opens `/login`.
- In the browser (desktop): Google-style sign-up with an organization and no business →
  `/settings` → phone → Continue lands on Connect; Before you connect × then Back; the choice → DMs
  → home → Back → Get more messages → first post → ← Back stays in setup.
