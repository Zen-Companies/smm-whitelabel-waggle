# Connect friction (option 1) — design, 15 Dec 2026

## Why
Production, last 21 days (real sign-ups, team excluded): 79 signed up → 43 tried to connect (54%) → 15 connected (19%) → 2 card/paid. Of the tracked people who never tried, 9 stopped on Connect, 5 opened checkout without connecting, 4 on the phone screen. On phones, most Instagram tries are abandoned silently at Instagram's password page, and people who leave never come back to the Waggle tab. Research (ManyChat, Hootsuite, Metricool, Inrō, LinkDM, Planoly): unknown brands win connects with trust lines, a warning about the platform's permission screen, and steering phone users to a computer.

## Goal
More new owners try to connect, and more of those who leave are brought back. No new screens; changes in place on Connect and "Before you connect".

## Non-goals
- Removing or moving the phone screen (owner: stays required, before Connect, 15 Dec).
- "Try it first" before connecting (option 2, next).
- Waggle's own Instagram as a demo (a marketing project).
- Waggle sending email or SMS for the nudge itself (HighLevel does, option b).

## Anti-goals
- Promising time or numbers. Any toast. Changing existing wording that isn't listed below.
- Anything that suggests Waggle asks for or stores the platform password.

## Approaches considered
1. Trust and friction fixes around Connect + a HighLevel nudge (chosen: cheap, hits the biggest leak).
2. "Try it first" on Connect: answer a customer question in the page before connecting (next).
3. Waggle's own Instagram with auto-replies (better as marketing).
Nudge sender: (a) Waggle email + HighLevel SMS, (b) HighLevel sends both (chosen), (c) Waggle sends both.

## Design
1. **Connect screen (setup and Settings):** keep "Nothing is ever sent without your OK. Waggle only reads until you tell it to reply."; add "You log in on Instagram's own page. Waggle never sees your password." (platform named per tile where shown; generic "on the platform's own page" otherwise).
2. **"Before you connect" sheet (Instagram, Facebook, TikTok):** add "Instagram will ask you to log in once." · the password tip "Your phone can fill in your Instagram password: tap the 🔑 key above the keyboard." (phones only) · a heads-up "Next, Instagram asks to let Waggle read and answer your messages and comments. Nothing is posted without your OK." Existing checks and the app tip stay.
3. **Phones:** "Do it on my computer" (existing finish-on-computer email link, 9 Dec) offered on Connect itself, as a quiet secondary action under the platform tiles, not only after a failure.
4. **Nudge via HighLevel:** new CRM event `connect_nudge`, once per new owner organization: ~1 hour after sign-up with no connect try, or when a try ends abandoned (existing 2-hour sweep) or failed, if no account has connected since. Details: `reason` (never_tried | abandoned | failed), `platform` (when tried), `sms_consent` (yes/no). Walter's HighLevel workflow sends the email and SMS. Ids and plain values only (rule 10).

## Calls made (owner can override)
- No "Meta partner" badge (unverified claim; whitelabel).
- 1 hour for "never tried".

## Left to the builder
- Where the new lines sit exactly (per the approved board), Apple HIG sizes, phone-only detection (existing `deviceOf`).
- The jobs-route sweep for `connect_nudge` and its dedupe key.
- Telling Walter the event name and fields.
