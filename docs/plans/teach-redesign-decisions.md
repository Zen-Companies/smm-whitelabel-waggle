# Teach Waggle redesign (Walter's chat design): decisions

Design: Walter's canvas "Teach Waggle · Automations made easy", CHOSEN row B1–B6 (https://claude.ai/artifact/PrPGCdJaMHw3cv1rHsH956#page-dcb81aee8d83, open in a logged-in browser). Our boards on "Waggle screens v3": RAutomationsNoTabs (the page, no tabs). Owner decisions below, 10 Dec. Built in 3 parts (see the end).

Each line: the question → my recommendation. VERIFY = check Zernio's docs first.

## The chat
1. ✅ Asked for something it can't build → say so, offer the closest one. (decided 10 Dec)
2. ✅ Chat history per automation? → No saved history. "Change in chat" opens a new chat that starts from the automation's card. (decided 10 Dec)
3. ✅ AI limit reached (monthly AI cap, $20 default) → chat says so; the goal cards still work without AI. (decided 10 Dec)
4. ✅ Owner types a fact that's already in Business info but different (new price, new link) → ask which is right; never overwrite silently. (decided 10 Dec)
5. ✅ Owner writes in another language (e.g. Tagalog) → Waggle answers in that language; the DM uses the owner's words. (decided 10 Dec)
6. ✅ Owner asks for "price list on any post" (e.g. "send my price list to anyone who comments PRICE") → explain in one line (prices depend on the post), offer the word on one post, like a menu post. Booking link / menu link / website on every post are fine. (decided 10 Dec)
6b. ✅ Menu can be a link OR a photo. The photo is saved in Business info as "Menu" and reused by the chat and automations (Zernio `dmMedia`, sent as a 2nd message). VERIFY on a real account: Instagram may block a photo to a non-follower until they reply. Reading prices from the photo: later, separate. (decided 10 Dec)

## How automations behave
7. ✅ Same word in two automations → the one-post automation (set in the post composer) wins on its own post; all-posts ones answer everywhere else; two all-posts automations can't share a word (Turn on says it's taken). VERIFY how Zernio picks when an all-posts and a one-post automation both match. (decided 10 Dec)
8. ✅ Word matching → whole word, any case: "BOOK", "book!", "Book pls", "I want to book" match; "booking", "bookshelf" don't. Zernio matchMode "word" (already used by suggestions and the post word). (decided 10 Dec)
9. ✅ Once per person → once per person per automation, ever (not per post); a repeat comment goes to the Inbox as usual. Zernio repeatPolicy "once" (default). (decided 10 Dec)
10. ✅ Ignored person comments the word → never send anything (same as Ignore a person). VERIFY how to make Zernio skip them (Zernio sends automation DMs itself). (decided 10 Dec)
11. ✅ "Pause all replies" opens 3 choices: Everything / Only Waggle's replies (automations keep working) / Only automations (Waggle keeps replying). Same for unpausing; the button says what's paused ("Automations paused"). (decided 10 Dec, owner's idea)
12. ✅ Account disconnected → its automations stop; each card says "Paused: Instagram disconnected · Reconnect"; on reconnect the ones that were on go back on by themselves (ones switched off stay off). Comments made while disconnected may not get the DM. (decided 10 Dec)
13. ✅ Link or fact changes in Business info → every automation using it switches to the new one at once. Needs: Waggle updates the Zernio automations (their DM text holds a copy). (decided 10 Dec)
14. ✅ Customer replies to the automation's DM → it comes to the Inbox and Waggle drafts as usual; a follow-up series (sequence) stops. (decided 10 Dec)
15. ✅ TikTok → public reply only, no DM (checked: Zernio docs, "Reply-only platforms": TikTok, Threads, LinkedIn, YouTube). The chat says so at setup. (decided 10 Dec)

## Results and testing
16. ✅ "Send a test to me" → not possible (Zernio can't send a real test DM). Instead "Try a comment": (a) in the chat's draft card, a small box built like the Lab's try — type a comment, see if it fires and the exact DM, nothing sent (Zernio POST /v1/automations/{id}/test, dry run); (b) Testing (renamed Lab) shows everything a customer message would trigger: automations + Waggle's reply. (decided 10 Dec)
17. ✅ Results → "sent · wrote back · tapped the link" (Zernio automation logs have link clickCount). No "booked": Waggle can't know. (decided 10 Dec)

## Who and what plan
18. ✅ Who can turn on / change → Owner and Admin only; other members see the list (like Business info). (decided 10 Dec)
19. ✅ Plans → same as today; "Follow up quiet leads" stays Team/Business with a "Team" tag on its card. (decided 10 Dec)

## What happens to today's screens
20. ✅ Tabs go: the chat + "My automations" replace the 4 tabs; every card has "Edit details" (today's editor); a quiet "Build one step by step" under the chat lists the 4 kinds; Follow up quiet leads becomes a card in the list (Team tag). Board RAutomationsNoTabs (approved 10 Dec, HIG applied).
21. ✅ Automations already set up (round 2/3) → appear in My automations as they are, nothing to redo, and fully editable (Change in chat, and the detailed editor). (decided 10 Dec)
22. ✅ Lab → "Testing" rename → same release as the new Automations. (decided 10 Dec)

## Build parts
- **Part 1 · The page (no AI, no Zernio unknowns):** no tabs; chat area (opening message + Inbox suggestions + goal cards, no free-text box yet) and My automations side panel; phone segmented control; My automations list (all kinds + Follow up quiet leads card) with switch, results, Edit details, Delete with Undo; Build one step by step (4 kinds) → today's editors; Lab → Testing.
- **Part 2 · The chat:** free text → draft card ("What they get", Turn on / Try a comment / Change something), missing facts asked and saved to Business info (asks on conflict), can't-build answer, AI cap, language, price-on-any-post answer; Change in chat; Testing shows automations a message would trigger.
- **Part 3 · The rest:** menu photo in Business info + dmMedia; Pause all replies → 3 choices; disconnect pause/resume; Business info changes update automations; ignored people skipped; one-post vs all-posts precedence and duplicate words. Each VERIFY against Zernio's live docs first.

## Part 3 as built (10 Dec)
- 6b: one menu photo per brand (`tenants.menu_photo_path`, public "pictures" bucket, made smaller in the browser). Business info → Menu photo; the chat's missing-menu question offers "Add a menu photo". A MENU automation sends it as Zernio `dmMedia` (2nd message); the DM text works alone. VERIFY on a real account (Instagram may hold the photo from a non-follower).
- 7: Zernio's docs: "Per-post automations take priority on their post" (/comment-automations/create-comment-automation, Targeting), so nothing extra. Two all-posts automations on one account can't share a word: chat Turn on / Save changes, the editor's Save, the card switch and setup's suggestions refuse ("The word BOOK is taken, by “…”. Pick another word.").
- 10: NOT built. Zernio's docs have no documented way to make a comment automation skip a person (contacts' `isBlocked`/`isSubscribed` have no documented effect on automations; opt-outs are SMS/iMessage only; the Facebook block is a real Meta block). No UI change. Open.
- 11: three choices in a centred box / bottom sheet (`Sheet`). `tenants.automations_paused`; Waggle switches off the ones on and remembers them in `automation_holds`; back on only those.
- 12: a job step (`syncAccountAutomations`) after the webhook stored the status (`social_accounts.automations_held`). Comment automations and sequences of that account (chat flows don't say their account, so they aren't paused). Cards: "Paused: Instagram disconnected · Reconnect".
- 13: Business info saves (topics, Undo, Mark as checked, the chat's saved link, the menu photo) update every comment automation that holds the old link/photo; a removed one is switched off ("Paused: Website removed from Business info · Business info") and goes back on, with the new value, when the fact is back.
