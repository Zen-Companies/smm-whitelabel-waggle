# Try it first — design, 15 Dec 2026 (decisions settled; board for approval)

## Intent and why
New owners hesitate on Connect: production, last 21 days, 79 signed up → 43 tried to connect → 15 connected; most non-connectors stop on Connect itself, and an unknown brand is asking for access to their Instagram before showing any value. "Try it first" is a **30-second wow before connecting**: the owner describes their business in one sentence and watches Waggle answer a customer's question from it, then connects. It must work for everyone — creators, home bakers, barbers with no Google listing — so it never depends on an outside lookup.

## Goals
- An owner who hesitates on Connect sees Waggle answer a realistic customer question about *their* business within ~30 seconds, then connects.
- The demo is honest: it is the real reply engine, answering only from what the owner said, "I'll check with the owner" otherwise.
- What they typed is kept: after connecting, onboarding doesn't ask it again (it is already Teach Waggle facts).

## Non-goals
- Doing most of the setup before connect (owner chose the 30-second wow, 15 Dec).
- Google listing or website as the way in (they're optional extras only).
- "Set up with your AI" inside this step (stays where it is).
- Waggle's own Instagram as an ad demo (separate marketing project).

## Anti-goals
- Anything that invents prices, availability or promises (rule 8). Any toast. Long forms, account questions, more than ~30 seconds of effort.
- Leaving the page (Instagram's app is where people get lost).
- Industry-specific prompts the owner may not fit ("Upload your menu" to a plumber).

## Approaches considered
1. **The real reply engine (chosen).** "Try it first" makes the business (as "Do it on my computer" does), saves the sentence as Teach Waggle facts, answers with `generateDraft`. Honest, nothing built twice, facts carry over. Cost: a business record for people who never connect; real AI calls (capped).
2. A separate demo store + demo-only prompt. No business for leavers, but a second answer engine to keep honest; rule-8 safeguards rebuilt.
3. Canned answers per business type, no AI. Cheapest, but can't answer their sentence — no wow. Dropped.

## The flow (phone first; computer the same, wider)
1. **Connect:** a quiet link under the tiles, "Not ready? Try it first ›" (Instagram, Facebook, TikTok users alike; not shown once an account is connected).
2. **Tell Waggle:** one box, "Tell Waggle about your business in a sentence." Placeholder example (grey): "Custom cakes in Austin, from $45, order 3 days ahead, pickup only." Phone dictation works as usual. Below, quiet extras: "Or snap your price list or menu" (photo → read as text by an image-reading model) and "Just show me an example" (a sample café, no typing). A "Demo" label on the screen.
3. **Three questions from their own words:** Waggle turns the sentence (or photo text, or the sample) into 3 questions a customer would really ask, shown as chips, plus a small free-text box "Ask your own".
4. **Waggle answers** in its chat style, labelled "Demo · from what you told me". Missing facts → "I'll check with the owner" (the engine's needs-human path, worded for the demo). At most 3 answers per sign-up; after that, only the Connect button.
5. **The way on:** "Connect Instagram so Waggle answers your real messages" (or the platform they looked at) → the approved "Before you connect" sheet. Facts are already saved.
Optional extras after an answer (quiet, never required): "Have a Google listing or website? Add it" — uses the existing "Know the business faster" lookup to add facts.

## Constraints
- Rules 2 and 8: AI only through `src/lib/llm` (records `ai_usage`); answers only from saved facts; the existing grounding check applies.
- The business is made like `makeFirstBrand` (named later; `name_pending`), opened, owner only. If the org already has a business, use it.
- Facts must be searchable immediately: the sentence's entries are embedded at save time (not left to the background embed job), or the demo's retrieval falls back to all of this business's entries when there are only a few.
- No limit on demo answers for now (owner, 15 Dec), but abuse is flagged: count demo AI calls per login (from `ai_usage`, purpose `demo`), and over a threshold (e.g. 30 in a day) report it to Sentry/staff with ids only. No block in v1.
- Copy rules: no promises of time or numbers; never change existing wording; no toasts; Apple HIG.
- Privacy: the sentence is the owner's own business info (Teach Waggle facts), not customer text; never logged (rule 10); photos follow Teach Waggle's menu-photo handling.

## Decisions (15 Dec)
- **Owner:** the 30-second wow; one sentence as the main way in, everything else optional; option 1 (the real reply engine); no limit for now but flag abuse; the photo option is in v1.
- **Photo model:** Claude Haiku 5.5 reads images ("Text and images → text", Anthropic docs) and is already production's setup model (`LLM_SETUP_MODEL`), so no new provider; about 1,500 tokens a photo at $0.10/MTok in. VERIFY when building: OpenRouter passes the image to Haiku through `src/lib/llm` (which only sends text today: add an image input there, recorded in `ai_usage`). The photo is read and its text kept as facts; the image itself is not stored (not Teach Waggle's menu photo).
- **Calls made by Claude (owner can override):**
  1. "Just show me an example" uses a built-in sample café that never touches the owner's business: its facts are passed to the reply engine directly (an optional `facts` input to `generateDraft`, retrieval skipped). No business is made for the sample.
  2. Facts from the sentence or photo are saved "to check" (`needs_check`), like Google and website facts; setup's "Is this right?" shows them for a quick confirm. A new sentence replaces the earlier demo facts.
  3. No Zernio profile for the demo: `makeFirstBrand({ zernio: false })`; the profile is made at the first real connect.
  4. Every new wording goes on a redrawn board for approval before building.

## What success looks like
Connect-try rate and connected rate for new sign-ups before/after, and how many use Try it first (PostHog/journey step).

## Left to the builder
- Turning the sentence into Teach Waggle facts (reuse the setup chat's "tell me what to change" extraction if it fits; else one structured call through `src/lib/llm`).
- The question-generation prompt and its schema; the sample café's facts.
- Where the screen lives (a step in setup's Connect, in place, not a new page) and the journey step name.
- Cleanup of businesses made by people who never connect (follow existing rules for unused businesses; no new purge in v1).

## Picks (15 Dec, owner approved the round-2 board incl. the scan and Google lanes)
1. The button under the sentence: **"Show me what customers ask"**.
2. A sentence too thin ("I sell stuff"): Waggle asks for one more detail: **"Tell me a bit more: what you sell, a price, or when you're open."**
3. The Google listing / website extra **is in v1**, reusing the existing "Know the business faster" lookup (facts held/added "to check").
4. "I'll check with the owner" only when it naturally happens (never forced as a question).

## Copy (verbatim from the board RTryFirst, round 2)
- Connect: "Not ready? Try it first ›" (under the tiles; hidden once an account is connected).
- Step 2: label "DEMO"; title "Try Waggle first"; "Tell Waggle about your business in a sentence."; placeholder "Custom cakes in Austin, from $45, order 3 days ahead, pickup only."; "Or snap your price list or menu"; "Just show me an example"; button "Show me what customers ask"; "← Connect".
- Step 3: "What you told me" + "Edit"; "Here's what your customers might ask."; "Ask your own"; "← Back"; "Ask Waggle".
- Step 4: answer label "Demo · from what you told me"; "Try another question"; "Connect Instagram so Waggle answers your real messages"; quiet link "Have a Google listing or website? Add it".
- Sample: "Showing a sample café. Tell Waggle about yours anytime."; answers labelled "Demo · sample café".
- Photo: picker title "Add a photo of your price list or menu"; reading: "Reading your price list…" and "Waggle reads the words. The photo isn't kept."; "Cancel"; result "Here's what I read:" + "Edit" + "Saved for you to check later in Teach Waggle." + "Show me what customers ask" + "← Back"; failure "I couldn't read that one. Try a clearer photo, or type it." with "Try another photo" and "Type it instead".
- Google/website: "Add your Google listing or website"; "Optional. Waggle uses what you told it either way."; "Business name"; "City"; "Find my business"; "or"; "Website"; "Read my website"; "← Back"; found card "<name>" / "<city> · from Google" / "Not you?"; "Added: hours, address, phone" (the kinds actually added); then "Here's what your customers might ask." and "Ask Waggle"; no match: "No match? That's fine — Waggle uses what you told it." with "Back to my questions".
- Thin sentence: "Tell me a bit more: what you sell, a price, or when you're open."
