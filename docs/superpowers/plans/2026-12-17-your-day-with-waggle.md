# Your day with Waggle: implementation plan (part 1)

Spec: `docs/superpowers/specs/2026-12-17-your-day-with-waggle-design.md`. Words: the approved board (`RDayWithWaggle`). Code: `src/features/setup/day/`.

## How it works

- Next.js runs a browser's server actions one at a time, so slow work (reading a thing, writing a line) runs in `after()` and the screen asks `loadDay` every 1.5 s while something is going on. Each line still has its own action (`writeDayLine`), so lines arrive separately and one failure stays its own.
- Every thing becomes text first (website pages, the owner's words, a photo or PDF copied line by line), then one reading call picks facts. A fact must quote that text (rule 8). Facts are `kb_entries` ("to check") with `day_thing_id`, deleted with the thing.
- Files go browser → private bucket `day-files` by signed URL, whatever their size. Read, then deleted; photos of the owner's work stay for the post.
- `day/writer.ts` (planDay) holds the day's prompt; another worker tunes it. Prompts for *reading* things are in `day/reader.ts`, so replacing `writer.ts` can't break reading.

## Tasks (tests first for pure logic and actions; a commit each)

1. `day/writer.ts`: the spec's exports, simple prompt, mock path.
2. LLM client: `file` input (PDF), recorded, no retry on the classify model.
3. Migration: `day_things`, `day_previews`, `day_lines`, `kb_entries.day_thing_id`, bucket `day-files`, purge triggers, RLS; pgTAP; hand-edited types.
4. Pure rules `day/day.ts`: kinds, limits, link or words, findings, price and hours conflicts, the day's slots, words on screen.
5. Reading: `day/reader.ts` (prompts, grounding), `day/files.ts` (bucket), `day/read-run.ts` (one thing, start to finish), the sweep for files left behind.
6. Store and actions: `day/store.ts`, `day/actions.ts` (add, upload, remove, fix, settle, start, write a line, send, approve or change the post, teach, ask, email, connect tapped), journey steps, limits, heavy-use flag.
7. Email my day: `day/email.ts`, sign-in lands back on `/connect/try`.
8. Screens 2 to 6: `day/view.tsx` and its parts; page `/connect/try`.
9. Screens 1 and 7: the card's words, Connect's rows shared, no default platform.
10. Screen 8: "Your post is ready" on the two results screens; `/setup/first-post?day=1` opens filled in.
11. Delete the old demo (sample café, the Google step, `heldGoogleFacts`) and its tests; `docs/tdd.md`.
12. Lint, typecheck, vitest (setup, knowledge-base, llm), pgTAP.

## Choices where the spec leaves room

- Photos count one by one towards 10 (the board's "6 things" counts 3 photos as 3).
- Limits per login per day: 30 things read, 10 days written; 3 emails an hour.
- A thing that's removed takes the written day with it (the day may say what was removed). Adding or fixing something marks the day to be written again.
- Once an account is connected, `/connect/try` goes to setup.
