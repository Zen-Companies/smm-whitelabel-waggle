# Design system: Waggle Hive

Status: v4 (2026-11-13, replaces v3 "Paper") · Source: the client's redesign, copied with our fixes to the canvas page "Redesign (production reference)" (https://claude.ai/artifact/TW1tjpznow8TY81YnoK8dN, boards `R*`). The redesign is a guide, not a pixel spec: where it and this file disagree, this file wins; where this file is silent, follow the redesign.

**Waggle** is the product name. Tagline: **AI that runs your socials.**

**Hive** is warm and calm: cream page, white cards, charcoal ink, honey for what matters. Light and dark are both first-class. It should feel like a tool an owner opens on their phone between customers.

## 1. Rules

1. **Phone first.** Most owners answer from their phone: bottom tabs, Send is the biggest button and sits where the thumb rests, everything reachable with one hand.
2. **Every item says why it came to you**, in plain words ("Price question", "Upset customer", "Photo Waggle couldn't read"), as a chip above the draft.
3. **Approve in one tap.** Waggle's draft sits in the conversation with Send, Edit and I'll answer it.
4. **Honey marks what matters:** the primary action, unread dots and counts, the bee, the active underline. Red only for problems and complaints.
5. **Cards are white on cream** (`--surface` on `--page`), 18px radius, a 1px `--line` border. Lists inside cards use hairline dividers.
6. **Short, human words.** Never "escalated", "classifier", "pending", "webhook", "LLM", "agent", and never the name of our social layer (whitelabel, enforced by `src/features/whitelabel.test.ts`).
7. **No toasts, ever** (§5).
8. **Motion is rare.** Only sign-in and sign-up move (the client wants those pages to feel alive): drifting cards and muted selfie videos. Everything else is a 150ms fade. All motion stops with `prefers-reduced-motion`.
9. **Light, dark or match device**, chosen in the account menu or Settings → Your account → Appearance (phone: More → Appearance). Remembered per device.
10. **Platform logos are the brands' own** (§2), whole and uncropped on a small white tile.

## 2. Logo and brand marks

- **Wordmark:** `waggle.` in **Outfit 700**, lowercase, letter-spacing -0.5px, the full stop in honey `#F6B21B`. 24px in the top bar.
- The bee (`components/app/bee.tsx`) stays for loading, empty states and the 404.
- App icon: `public/brand/waggle-app-icon.svg` (favicon and the connect welcome screen).
- **Platform logos:** files in `public/brands/<slug>.(svg|png)`, drawn by `BrandMark` (`components/app/brand-mark.tsx`): a white rounded tile (radius ≈ 28% of the size, 1px inset `rgba(23,20,15,.10)` ring, ~14% padding) with the logo `object-fit: contain`. Never recolour or crop a logo. Generic marks for SMS, email and phone.

## 3. Tokens

In `src/app/globals.css` as CSS variables mapped into Tailwind; components use tokens only. Dark values apply with `data-theme="dark"` on `<html>` (or "system" and a dark device).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` | `#FAF8F3` | `#14110C` | app background (cream) |
| `--surface` | `#FFFFFF` | `#1F1A13` | cards, inputs, panels, dialogs |
| `--subtle` | `#F4F1E9` | `#2A241A` | selected row, hover, customer bubbles, segmented track |
| `--line` | `#ECE8DF` | `#3A3226` | card borders, dividers |
| `--line-strong` | `#D9D2C2` | `#4A4033` | inputs, secondary buttons |
| `--ink` | `#17140F` | `#F5F1E8` | primary text, active tab fill |
| `--ink-2` | `#4F4A40` | `#D8D0C0` | secondary text, nav links |
| `--ink-3` | `#6B6458` | `#ABA290` | meta, labels, times |
| `--ink-4` | `#A39B8B` | `#6B6458` | faint headers (large text only) |
| `--honey` | `#F6B21B` | `#F6B21B` | primary button (ink `#17140F` text always), dots, counts |
| `--honey-hover` | `#E5A50F` | `#F6C350` | primary hover |
| `--honey-text` | `#7A4F00` | `#F6C350` | honey text and links |
| `--honey-tint` / `--honey-border` | `#FFF9EA` / `#F3DFA8` | `#2B2312` / `#6B5420` | banners, "ask first" boxes |
| `--danger` (soft, border) | `#8C2A1E` (`#FCE8E6`, `#F2C6BF`) | `#F2A093` (`#3A1712`, `#5A2A22`) | problems, complaints |
| `--success` (soft) | `#1C5B36` (`#E7F4EC`) | `#7FD3A0` (`#12301F`) | sent, connected |
| `--info` (soft) | `#3A4250` (`#EEF0F3`) | `#B8C2D3` (`#252A33`) | neutral notes |

Text on honey is always `#17140F`, in both themes.

**Type:** **Outfit** (500/600/700) for headings, the wordmark and big numbers; **Inter** (400/500/600/700) for everything else.

| Role | Size / weight |
|---|---|
| Page title | Outfit 32–36 / 600, -0.6px |
| Section | Outfit 18–20 / 600 |
| Body | Inter 14–16 / 400, line-height 1.5 |
| Button | Inter 14 / 600 |
| Meta | Inter 12–13 / 400–500, `--ink-3`, tabular numbers |

**Radius:** buttons and inputs 12, chips full, cards 18, panels and overlays 18. **Depth:** borders do the work; overlays (menus, the bell panel, dialogs) get `0 12px 32px rgba(23,20,15,.14)`.

## 4. Components

- **Top bar** (desktop): white, hairline bottom, 68px. `waggle.` · six tabs (**Today, Inbox, Contacts, Posts, Teach Waggle, Insights**; active = ink fill, white text, 10px radius; Inbox shows a honey count) · the **bell** · the **account button** (business initials + name) which opens the account menu: Settings, Dark mode, Help and contact us, Send feedback, switch business, + Add another business, Staff tools (admins only), Log out.
- **Bottom tabs** (phone): Today, Inbox, Contacts, Teach, More. Posts, Insights and Settings live under More. A honey dot on More when there are unread notifications; More starts with a Notifications row.
- **Bell:** on every desktop page. Panel 380px: Notifications, Mark all read, tabs All / For you / Updates, rows with a honey unread dot, "Choose what you get told about" → Settings.
- **Buttons:** primary honey (ink text), secondary white with `--line-strong`, dark (ink fill, white text) for a second strong action, quiet text. 44px tall (38 inside cards). A button that can't work says why next to it ("Can't send on Instagram · Instagram stopped connecting · Reconnect").
- **Bulk actions confirm in place** ("Send 3 replies? To Jordan, Lena and Chris" · Send 3 · Cancel). Never a browser dialog.
- **Chips:** 12/600, full radius, soft fill + strong text (reason, status, counts).
- **Segmented control:** `--subtle` track, white active segment with a small shadow.
- **Inputs:** `--surface`, 1px `--line-strong`, 12px radius, real `<label>`, errors in `--danger` under the field.
- **Reconnect bar:** one thin bar that says what it costs ("3 messages waiting"), never a big card on every page.
- **Conversation:** customer bubbles `--subtle`; the draft card shows the reason chip, "Waggle's reply · from your answer …", Send / Edit / I'll answer it.

### Beyond text (approved 16 Nov)

Nothing is told apart by bold, size or underline alone. Five rules, shared pieces in `src/components/app/` (canvas: Built page, "Design decision (approved 16 Nov)"):

1. **A card's action has an arrow** (`ActionLink`, `.action-link`): ink, semibold, `→`; a soft pill and a nudge on hover. "Plan posts →", "See all →". Never underlined.
2. **Places are tabs** (`SectionTabs`, the `.tabs` style): a page's parts sit as tabs under its title (Posts: Calendar · Posting times · Ads · Blog · Shop). View controls (dates, Week · Month · List) get their own row. No rows of underlined links, no "← Back" links.
3. **States are honeycomb cells** (`StateMark`, `StateLabel`): the word stays plain, a small hexagon beside it carries the meaning. Full honey = working, half = waiting, red outline with a bar = needs you (word in red), empty outline = off, dashed outline = coming soon. No pastel pills for states. Problems keep their action next to them ("Reconnect →").
4. **Empty spots are an empty cell with one next step** (`EmptySpot`, `EmptyCell`, `.empty-slot`): the dashed hexagon with a plus, one sentence, at most one real button. Where it can be filled in place (a day in the week), the cell fills with honey on hover and says what it does. A whole empty page uses the bee.
5. **A link inside a sentence sits on a honey highlight** (`.link-inline`): ink, semibold, a honey strip under the lower half; the strip fills the word on hover. Only inside sentences.

### Inbox polish (approved 16 Nov)

- The Inbox is two cards that fill the screen on desktop: the list (search and tabs pinned on top, rows scroll under them) and the conversation with the customer column beside it, split by a hairline.
- The open row has a soft honey tint and a thin honey outline; no side bar.
- Channel logos are shown in colour wherever a customer appears (avatar badge, conversation header, customer panel), the same logos as Connect an account. This replaces the older "no logos" rule for avatars.
- Search covers names, the customer's words and Waggle's replies across For you, Answered and Hidden; `/` jumps into it; results say which tab they're in and highlight the match.
- "Couldn't send" is said once: one red box naming what closed and what to do. Open in <app> sits in the conversation header as an arrow action.
- Activity is a honeycomb timeline with times; the answer a reply came from is a honey link.

## 5. Feedback without toasts

- **Sending:** the button shows "Sending…" and is disabled.
- **Sent:** the item says so in place ("Sent. Maya will see it on Instagram.") with Undo for 8 seconds.
- **Couldn't send:** the item stays with a danger box: the reason and the fix.
- **Account-wide problems:** the reconnect bar or a banner at the top of the page, until fixed.
- No toast library anywhere.

## 6. Bee and motion

The bee (black outline, honey body, white wing) stays for loading (a page waiting over a second), "all caught up" empty states and the 404. Setup (board "Setup, start to finish", approved 23 Nov) is the one other place: the bee and three filling combs on any setup page that waits; the bee flying the dashed line from the platform to Waggle while an account connects; in step 2 (it plays like a story, about 5 s a scene, with pause and Skip, then stays on the summary; board approved 23 Nov), the bee flying back along the 30-day strip while Waggle reads (it stops, with Check again, if the reading stalls) and resting at today once read, the bee beside each scene's line ("First, the ones Waggle can’t save.", "These you can still answer."), honey combs for "N replies ready" and the bee with filling combs while replies are written, and three empty combs where a part is empty; in step 3 (a conversation with Waggle, board approved 23 Nov), the bee in a honey circle as Waggle’s avatar, three hopping combs while Waggle writes, the flying bee on "Sending N replies…" with Undo and on "Still writing replies", each reply choice’s bee (and the plan bee pill, bee + Solo, on Free’s Reply on its own); and the dance once at "All set", with what’s done as honey cells. Small, beside the form, never over what you type. Connect fix 2 (approved 24 Nov) adds the bee on the "Open Waggle in Safari/Chrome to connect" card inside Instagram's or Facebook's own browser, with the steps drawn as small phones and the spot to tap ringed in honey. "Before you connect" (approved 18 Nov) is the other: the bee carries the connection from Waggle's honeycomb to the platform while the note is open. Zernio is named there in words only, never its logo. Sign-in and sign-up keep the redesign's drifting cards and muted autoplay selfie videos (with a still poster). `prefers-reduced-motion`: everything stops, videos show their poster.

## 7. Voice

- Confident, warm, short. The owner runs the business; Waggle runs the socials.
- "Good morning, Walter." · "Since yesterday, Waggle answered 12 messages on its own." · "Only you can answer 2."
- Calm and clear for complaints, money and errors; no jokes there.

## 8. Layout

- Content up to 1320px with 24px gutters (16 on phones).
- Desktop pages: title row (title + one line + actions on the right), then cards in a grid. Inbox: list | conversation | customer panel.
- Phone: 390px screens, bottom tabs, sticky primary action.
- **Text never gets squeezed or cut on a phone** (Walter, 20 Nov). Check every screen at 390px.
  - Text sharing a row with a button or link gets a minimum width (`min-w-[200px]`), so the button drops below it. Plain `flex-1` (or `min-w-0`) lets the button squeeze the text to one word per line, even in a wrapping row.
  - No `line-clamp` on an element with top or bottom padding: the padding shows half of the hidden line. Clamp an inner span, or show the text in full.
  - A customer's message or Waggle's reply is never cut to a few words to make room for a label. Put the label on the name's line and the text on its own line.
- **Plan pop-ups and banners** (Walter, 20 Nov): the price a day ("about $1.61 a day") sits on a dark strip with a honey glow (`DayBanner`) on the pop-ups and as a small dark pill (`DayPill`) on Your plan's cards, never on Business. "Try Solo free" is the same dark family, on Free only, × hides it 3 days. Out of replies is a honey banner with the honest line; its numbers are plain ink tiles, never alarm red. On a phone the pop-ups open as a sheet from the bottom.
- Page titles "… · Waggle".

## 9. Apple Human Interface Guidelines, applied to Waggle (7 Dec)

The owner's rule (7 Dec): the redesign follows **Apple's Human Interface Guidelines** (HIG), adapted to a web app. Onboarding first, then the whole app. Source: developer.apple.com/design/human-interface-guidelines (design principles, layout, typography, accessibility). This section wins over older notes in this file where they disagree; tokens (§3) and voice (§7) stay.

### 9.1 Principles (check every screen against them)

| Principle | In Waggle |
|---|---|
| **Hierarchy** | One obvious main action per screen (honey). Importance comes from order, size, spacing and contrast, not decoration. The most important thing sits at the top and, on phones, the main action at the bottom where the thumb rests. |
| **Consistency** | An element that looks or behaves one way does so everywhere: Back always top-left, the primary action always in the same place, sheets always open from the bottom on phones. Reuse the shared components; never restyle one locally. |
| **Familiarity** | Use patterns people know from their phone: bottom tab bar, bottom sheets, standard form layout, standard switches and segmented controls. Don't invent a control when a standard one fits. |
| **Feedback** | Every tap answers in place within 100ms: pressed state, "Sending…", a check, Undo (§5). Never silent, never a toast. |
| **Simplicity** | Remove what doesn't serve the task: fewer fields, fewer words, one question at a time, defaults that are right for most owners. If a screen needs explaining, simplify the screen. |
| **Flexibility (accessibility)** | Works at any text size, in light and dark, with a screen reader, with a keyboard, with reduced motion. |

### 9.2 Touch and layout
- **Touch targets at least 44×44px** for anything tappable: buttons, chips, tabs, rows, checkboxes (pad the hit area if the visible mark is smaller). At least 8px between targets.
- **Inputs are 44px tall** (`.field`), 12px radius, and use **16px text on phones** so iOS never zooms into a field (14px from 640px up).
- **Safe areas:** respect `env(safe-area-inset-*)`; sticky bars add the bottom inset.
- **Margins:** 16px on phones, 24px on tablets and desktop; content up to 1320px (§8).
- **Thumb zone:** on phones the primary action is in a sticky bottom bar or at the end of the content, full width; destructive actions are never next to the primary one.
- **One column on phones** for forms and settings. Two columns only when each field is still comfortably wide (never for email, name or password).

### 9.3 Typography
- A fixed scale, used everywhere: Large title (Outfit 32–36 / 600), Title (Outfit 24–26 / 600), Headline (Inter 17 / 600), Body (Inter 16 on phones, 14–15 on desktop / 400, line-height 1.5), Callout/secondary (Inter 14–15), Footnote/caption (Inter 12–13, never below 12).
- Body text never below 14px; on phones prefer 16px. Line length about 60–75 characters on desktop.
- Respect the browser/OS text size: sizes in rem where possible, layouts that wrap instead of clipping (§8 "never squeezed").
- Weight and size carry hierarchy; don't use colour alone or ALL CAPS for emphasis (small uppercase eyebrows are the exception).

### 9.4 Colour, contrast and dark mode
- **WCAG AA at least:** 4.5:1 for body text, 3:1 for large text and for icons/control borders. `--ink-4` is for large text only.
- Colour is never the only signal: pair it with a word, icon or shape (honeycomb states, §4).
- Honey is for the primary action and what matters (rule 4); red only for problems.
- Every screen is designed and checked in **light and dark**; no hard-coded colours outside tokens.

### 9.5 Forms
- One column, a real `<label>` above each field, no placeholder-only labels.
- The right keyboard and autofill: `type="email"`, `type="tel"`, `inputmode`, and `autocomplete` (`name`, `email`, `new-password`, `current-password`, `tel`, `one-time-code`).
- Ask only what's needed now. **No "confirm password"** (our decision, 7 Dec, from the HIG's "minimise typing" and AutoFill guidance, not an Apple rule): a show/hide button lets people check what they typed, and password AutoFill fills it once.
- Rules are said before typing (the hint right under the field), errors are said in place, under the field, in plain words, and the field keeps its value.
- The submit button is full width on phones, says what it does ("Create my account"), and shows progress ("Creating your account…").

### 9.6 Navigation and structure
- **Phone:** bottom tab bar, at most 5 tabs, icon + short label, the current tab clearly marked; more goes under the avatar or More.
- **Desktop:** a sidebar instead of the tab bar (combined onboarding, 5 Dec); the same destinations and order, plus what a phone keeps under the avatar.
- **Today (11 Dec):** sidebar Today · Inbox · Posts · Automations · Insights · Teach Waggle · Settings; phone bar Today · Inbox · Posts · Insights · Teach, with Automations, Contacts and Settings under the avatar (board "RAutomationsPage").
- **Back** sits top-left and goes one step back, never somewhere surprising (staging fixes, 4 Dec).
- Setup and onboarding show progress (step bar or dots) and always offer a way out that keeps the work.

### 9.7 Sheets, pop-ups and alerts
- Phones: **bottom sheets** with a grab handle, dismissible by swipe, ×, or tapping outside; desktop: centred boxes (Walter's D3).
- One decision per sheet; the main action at the bottom; a quiet way to leave.
- No browser dialogs (`alert`, `confirm`); confirmations happen in place (§4 bulk actions).

### 9.8 Motion
- Short and purposeful: 150–250ms for state changes, longer only for the moments that celebrate or explain (the waggle dance, confetti on a first post).
- Motion explains where something came from or went; never decoration that delays a task.
- **`prefers-reduced-motion` stops all of it** (rule 8).

### 9.9 Accessibility checklist (every new screen)
- Keyboard: every action reachable with Tab, visible focus ring, Escape closes sheets.
- Screen readers: buttons and icons have names, live regions for changing counts and status (`aria-live="polite"`), images have alt text.
- 44px targets, AA contrast, text that grows, reduced motion respected.
- Checked at 390px wide and on desktop, in light and dark.

### 9.10 Applied so far
- **Sign up (7 Dec):** one column (name, email, password), the hint "At least 10 characters." under the password, no "Confirm password" (the eye button shows what was typed), 44px fields with 16px text on phones. Phones: Walter's two stat cards side by side (no sideways swipe, nothing hidden off-screen); his third card ("0 made-up prices…") is a trust line under "No card needed to start."
- **"You already have a Waggle login" (7 Dec):** a pop-up, not a box in the form (they can't go on without choosing; §9.7): bottom sheet on a phone, centred box on a computer, with Sign in, Continue with Google, Use a different email (closes it and selects the email field) and Forgot your password?. The shared frame is `components/app/sheet.tsx`.
- **Mobile number step (7 Dec):** Continue full width and 48px tall, pinned at the bottom on a phone and right under the form on a computer (no empty gap); the "Signed up with Google?" note only for Google sign-ups, under the title; the consent box 20px with the whole row as the tap target; the floating Feedback button hidden on phones here so it never covers the main action ("Need help?" in the header stays). Rule: **nothing floats over a pinned main action on a phone.**
- **Phone number field (7 Dec):** country and number are one joined 44px field (a hairline between them), the country is our own `MenuSelect` (not the browser's dropdown) showing the code in a small tile + the dial code (flag emoji don't draw on Windows), the list shows full names with the picked one in honey. `MenuSelect` rows are now 44px everywhere (were 36).
- **Connect (7 Dec):** fits 390px. The setup header follows Walter's mockup (owner, 7 Dec): "waggle." on the left, "Need help?" and one way out on the right (44px targets): Finish later (to /today, the app's gates route from there), or on Connect a small "Sign out" (nothing is connected there, so /today would bounce back), or none on /setup (its frame has its own Finish later). No sign-out icon; the organization switcher only with two or more organizations, truncating its name. The step bar shows only the current step's label on phones ("① Connect — ② — ③"; every label from `sm:`, and screen readers hear all three). No rule box above the tiles (each tile's line from `connect-hints` says what it needs); "How to switch (30 sec)" sits under the platform list. One requirement line per tile (Facebook's "Tick your business Page…" is on the connect-problem screen). Show more places, How to switch and Having trouble? are 44px targets. No floating Feedback button on phones here (it still opens from "Need help?"), one "Need help?" per screen.
- **Onboarding step bar (7 Dec, owner's pick):** on a phone one line "Step 1 of 3 · Connect" with a thin three-part progress bar under it (done ink, current honey, next grey); from 640px up the numbered steps with every label. Never wraps; screen readers hear every step and the current one.
- **"Before you connect <Platform>" (7 Dec):** a pop-up over the Connect list (bottom sheet on a phone, centred box on a computer); its first check is the platform's own requirement from `connect-hints` (it said "business or creator account" for every platform, Instagram's rule); on a phone Continue is full width with "Pick another" a full-width quiet button under it and "Having trouble?" last; on a computer one footer row in a 480px box (`Sheet wide`), "Having trouble?" a quiet link on the left, "Pick another" and "Continue to <Platform>" on the right with the same height (44px), 12px corners and weight (`SECONDARY` matches `PRIMARY`); ×, Esc or the backdrop go back to the list.
- **Onboarding chrome (7 Dec):** no "Confirm your email" line anywhere in onboarding (the app shows it once setup is done), and no floating Feedback button on a phone there (it covered the scan's tiles; the header has Need help?). The phone step line ("Step 2 of 3 · See what you found" plus the 3-part bar) is full width on every step; inside the scan's top row it had shrunk to its text.
- **"Here's what Waggle found" (7 Dec):** the four numbers are one summary strip on phone and computer (like the App Store's info row: one rounded panel, columns split by hairlines, the number over a small centred label; 24px numbers and 12px labels on a phone, 32px and 13px from 640px up; the accent number is honey with a short honey bar under it, not a tinted box) and the two choices sit on the page with no card around them, so both choices start on the first screen; on a computer the card stays. The honey number follows SUGGESTED (DMs → still waiting, engagement → posts). Each choice has a chevron (a tappable row). The stat under a choice is never red (red is for errors). SUGGESTED is 12px.
- **"Here's what you missed" (DMs path, 7 Dec):** "You can still answer" uses the same summary strip, numbers green (no card around green tiles). The pinned bar on a phone holds only "Answer these N now" and "Skip, add another account", with "Secure. Nothing is ever sent without your OK." as a quiet 12px line with a lock (no box); on a computer the bar ends the page instead of covering the cards. "Meta's 24-hour rule" reads as an underlined link with a 44px tap area and opens the app's Sheet (bottom sheet on a phone; portalled to <body> so an animated parent can't trap it). Platform buttons and "+ more" are 44px.
- **"Already read" leads to Walter's choice (owner, 7 Dec):** when the account was read before in another Waggle account, step 2 shows the step bar, "Waggle already read this account's last 30 days", the Read again card (honey "Read the last 30 days again", which runs the scan and then the choice with numbers) and a quiet 44px "Skip, use what's new from now". Skip, or a read-again that must wait, opens "What do you want to fix first?" with the read line, and Walter's two cards without numbers or SUGGESTED (nothing new was read): Get on top of my DMs goes home (new messages land there with a reply ready), Get more engagement to the first post. Never a dead end.
- **"Get more engagement" path (7 Dec):** every control is at least 44px (fact Skip, kind chips, Photos/Video, Where it goes "+ Add", TikTok consent box 20px with a 44px row, "See the posts", "+ Add" chips, Post now, Try again, Not now, Back links, the edit sheet's ×) and no text is under 12px (date tiles, chips, the step bar's numbers). With no Back beside it, a footer's main button is full width on a phone. "← Back" on What Waggle found returns to the choice (it went to Connect). "See plans" after a refused post opens the onboarding plan page, not Your plan. "See Team and Business plans" opens the DMs path's plan page (Team opens in place, Business talks to us) with lane 3's returns, instead of the older full plan page; Q6 also has "Not now, stay on Free". Lane 3's answer screens name step 3 "First post", like the rest of lane 3. The bars on the first-post screens stay pinned on a computer too (owner, 4 Dec: Post now never needs a scroll).
- **Onboarding gate (owner, 7 Dec):** until the owner is through onboarding, an app page (typed, bookmarked or reloaded) opens setup where they left off; Settings → Account and Staff always open. Through means a first win (a reply sent, or the first post live) or leaving through one of setup's own links (Finish later, Skip for now, Go to my home, Done for now…), remembered on the business (tenants.onboarding_done_at). Businesses from before 7 Dec count as through.
- **One progress display (owner, 7 Dec; replaces the phone's "Step N of 3" line and 3-part bar, and lane 3's "2 of 4" dots):** every onboarding screen shows the numbered steps only, done steps ticked, the current one in honey. On a phone only the current step's name shows beside its number (✓ — ✓ — ③ First post); from 640px up every name. Screen readers hear every step. Not Walter's bottom dots: two progress displays confused, and the DMs path's bottom bars stay as they are.
- **"+ Add" mid-onboarding (owner, 7 Dec):** on the first post's "Where it goes" and What you missed's "Waggle only checked …", "+ Add <Platform>" opens a pop-up (bottom sheet on a phone, centred box on a computer) instead of the plan page: "Post to <Platform> too" / "Answer <Platform> here too", one line, Start my free month (checkout; back to the post, or Connect your next account on the DMs path), "Your card isn't charged today.", Not now (closes, nothing lost). With a card, the post's "+ Add" connects and comes back to the post.
- **The app, desktop option B (owner, 8 Dec; board RAppHig, Larpr-style):** no bar across the top on a computer: the bell and the account menu sit at the top right of the page. The sidebar holds the wordmark, the pages, then at its foot the running offer as a black pill (PromoBar "pill", with Hide for today), "Send feedback" in the Feedback button's ink-pill look with its flying bee, and a profile card (initials, business name, the plan as a small line; opens Your plan). No floating Feedback button in the app: the sidebar opens it on a computer and "Feedback" in the account menu on a phone. Phones keep the small header, the bottom tabs and the offer as a slim strip. App-wide: the shared Button, the segmented control and .action-link are 44px; no text under 12px; small labels in ink-3.
- **"Answer them" (DMs path, 7 Dec):** only one "Waggle needs one fact" field is open at a time (the first, or the one the owner opens; the next opens once it's answered); the others show their question and a "Tell Waggle" button. On a phone the field is a two-line box on its own line (16px, the whole hint shows; Enter saves) with "Tell Waggle" under it on the right; side by side from 640px up. Waggle's avatar is the bee mark in a honey circle (it was an 11px "W"). The pinned bars on this screen, Sending and Replies sent end the page on a computer.
- **Answer them, never stuck, one main action (owner, 7 Dec):** with a reply ready the bar's honey button is "Send N replies" (a fact turned into a reply arrives already ticked, so the bar switches at once); with none ready the open card's "Tell Waggle" is the main action and the bar has a quiet outlined "Continue without sending" (to Replies sent, titled "Nothing sent yet" for 0). Over the button, "N of M ready" (replies written or sent, out of what was waiting when the screen opened; "answered" stayed at 0 beside "Send 1 reply"). A DM card says "· closes in 3 h" (or "40 min") in honey while its 24-hour window is open and under a day away: real urgency only, no fake timers, no "Are you sure?" when continuing.
- **"Sending N replies" (7 Dec):** one pinned bar on a phone, no floating dark Undo box over it: while the undo runs, "N replies sending" with a 44px Undo and the time left as a thin honey line, then Continue full width (right-aligned at the end of the page on a computer). On these screens every control is at least 44px: the reply tick (24px box, 44px tap area), Edit, Write again, the platform buttons on Replies sent.
- **"N replies sent" (7 Dec):** the setup checklist is one grouped list (one rounded panel, hairlines between rows) instead of six boxes in three styles: done rows with the green tick, "Add your next account" with a honey ring (not boxed, it isn't a button; the pinned button does it), and the two "Next fix" rows as links ending in their action words and a chevron. "Only N posts in 30 days" is not red. "Keep answering" is an underlined link with a 44px tap area. Walter's confetti over the header, once (none with reduced motion). The pinned bar on a phone holds only "Add <Platform> next"; "or pick another" and its platform buttons sit on the page above it. Sending moves on to this screen by itself about a second after the undo time ends (Continue only skips the wait).
- **"Add Instagram and more" plan page (/connect-more?from=dms, 7 Dec):** Team is a disclosure row: tapping it opens in place (chevron turns) with what Team includes, from the plans config (accounts, invite your team and auto-reply when the plan has them, replies a month, one post to every account) and a quiet "Choose Team" button to the checkout; it no longer goes straight to the checkout. Business ends in "Talk to us ›". "← Back" and "Not now, stay on Free" have 44px tap areas. Solo stays the open card with the one honey button.
- **Checkout page (7 Dec):** "← Back to plans", "Not now, stay on Free" and "Not now, back to Waggle" have 44px tap areas; the ways to pay under "Secure payment by Stripe" are one plain line (Visa · Mastercard · …), not outlined chips that look like buttons. Stripe's form is Stripe's own; which ways to pay it shows (Link, Amazon Pay, Bank, Cash App) is set in the Stripe dashboard, and Apple Pay shows only on an Apple device over https.
