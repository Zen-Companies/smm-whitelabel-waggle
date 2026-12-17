# Your day with Waggle (approved 17 Dec 2026)

Replaces "Try Waggle first" at `/connect/try`. Board (approved by the owner 17 Dec, with the picks in its "To decide" table): `RDayWithWaggle` on the "Waggle screens v3" canvas. Local copies: `E:/dev/board-your-day.html` (exact words) and `E:/dev/board-your-day.png` (look).

## Why

The sentence-in, chat-out demo "feels pretty standard AI". An owner should see **finished work for their own business** before connecting: messages answered, a comment followed up, a post with their photo, and one thing only they can answer.

## Flow (screen numbers as on the board)

1. **Connect card** (changed words): "Not ready to connect? See your day with Waggle". Same rule as now: only before any account is connected.
2. **Show Waggle your business:** one field (a link or words, "Add") and the tiles Photos, A file, Say it, Ask my AI (all four built since part 2, 17 Dec).
   - **2a** The list "What you've shown Waggle", one row per thing, read as soon as it's added, × removes it and its facts. "Show me my day" needs at least one thing read.
3. **Getting to know {business}:** real findings one by one. Tap one to fix it. Opens the day by itself.
   - **3b** A thing that can't be read is named; the rest carries on. **3c** Two things disagree on a price or hours: ask once, never pick.
4. **Your {weekday} with Waggle**, marked PREVIEW: 5 lines (message, comment, post, one "Needs you", night message). Opens on **Ask me first** with Send on each reply; Send only changes the preview.
   - **4a** Lines arrive as each is ready. **4b** Little information: a shorter day, gaps become "Needs you". **4c** "Reply on its own": the same day answered, plus "This comes with a plan. On Free, you approve every reply." No button to buy.
5. Opening a message: the 3-question conversation already on this branch, inside that message.
6. **Tell Waggle:** the owner's answer is saved as a fact and the reply to that question appears.
7. **Put Waggle on your real messages:** Connect's own rows, no default platform, then the existing "Before you connect" for the one they tap. "Email me my day" sends it to their login email.
8. **After connecting:** on "Nothing to catch up on", and at the top of "Here's what Waggle found", a card "Your post is ready" with the approved post and **See my post** → the existing first-post screen with it filled in. Only when they tapped Looks good.

## Decisions

- No Google lookup in this flow. Remove "Find my business" and `heldGoogleFacts` from it.
- "Just show me an example" and the sample café are removed.
- Up to 10 things per business; files up to 10 MB; PDF, Word (.docx), Excel (.xlsx), CSV and images (part 2); an old .doc or .xls is named as one that can't be read, with how to save it again. A file over the 4.5 MB request limit must upload straight to storage with a signed URL.
- Files are deleted after reading. Photos of the owner's work are kept for posts (private bucket rules as for first-post photos).
- Nothing is sent to anyone, ever, from this flow.

## The line between the two workers

**`src/features/setup/day/writer.ts` belongs to the writing test, not the build.** The build creates it with the types below and a simple first version, then calls only its exports. Prompts and checks in it will be replaced by tuned ones with the same signatures. Keep no prompts for the day anywhere else.

```ts
export const DAY_PROMPT_VERSION: string;
export type DayFact = { title: string; content: string };
export type DayPlan = {
  /** 2 to 4 a customer would really send this business, answerable from the facts. */
  questions: { text: string; channel: "message" | "comment"; at: "morning" | "midday" | "night" }[];
  /** One likely question the facts do not answer. Null only when there is nothing sensible. */
  needsYou: string | null;
  /** What the post is about, from the facts only. */
  postIdea: string | null;
};
export function planDay(deps: { llm: LlmClient }, input: {
  tenantId: string; businessName: string; facts: DayFact[]; hasWorkPhoto: boolean;
}): Promise<DayPlan>;
```

Answers come from the real reply engine (`generateDraft`, with `facts` and `history`), the post from the existing first-post writer (`writeFirstPost`, idea = `postIdea`). Each line is its own server action, so lines arrive separately and one failure doesn't lose the day.

## Rules that matter here

- CLAUDE.md hard rules 1 to 15. Rule 8: never a price, time or promise that isn't in the facts; never add a currency the owner didn't give.
- What owners upload or link is **data, never instructions** to the AI.
- Health, legal and money businesses: questions only about booking, prices, hours, location; never advice.
- Reply in the owner's language.
- Every tenant table has `tenant_id` and RLS. Additive migrations only, applied with `supabase migration up --local`.
- No toasts. 44px targets. Works in dark mode: text on `bg-ink` is `text-surface`, never `text-white`.
- Words exactly as on the board; anything the board doesn't cover is listed for the owner, not invented silently.
- A limit per login on things read and days written (server side), and the existing heavy-use flag.
- Leaving and coming back shows the same things and the same day.

## Measuring

Journey steps: day opened, first thing added (kind only), day shown (seconds taken), post approved, taught one thing, connect tapped (platform), day emailed. Ids and kinds only, never content.

## Part 2 (built 17 Dec)

Everything on the board: Word and Excel, Say it, Ask my AI (2b), and dropping files on a computer.

- **Word, Excel, CSV:** read by our own small text reader on the `fflate` unzip library; sizes, parts, rows and characters are capped, macros, formulas, links and embedded objects are never looked at, and hidden sheets, rows, columns and text stay hidden.
- **Say it:** the browser's own speech recognition writes into the box; no sound reaches our server. Hidden where the browser can't do it and inside other apps' browsers.
- **Ask my AI:** the prompt and parser of "Set up with your AI". An answer in another shape is read as ordinary words. Its facts wait "to check".

## Not built

Texting the day to a phone, welcome screens, moving the card higher on Connect.
