# Phone, self-serve: plan (12 Dec 2026, decided 13 Dec, not built)

**Where we are:** Phone (a business number, calls, voicemail, texting and the AI receptionist, task T82) is built but only shows for brands a staff member switches on (`src/lib/flags/brand-switch.ts`). On 12 Dec Jason asked whether its costs reach each brand's bill, so a paying customer could turn Phone on in their own Settings. The answer (`docs/zernio-coverage.md`, "Phone") is **partly**. This plan closes the gaps, then replaces the staff switch with a plan rule. Nothing here is built. Each step lists what it changes.

## What works today

- Zernio reports what it spends per brand, in dollars per family: numbers, calls, texts and others. Every renewal invoice gets one line per brand at cost (`src/features/billing/usage-charges.ts`). The owner sees it in Your plan → Usage at cost.
- A free month cancelled before its first invoice is charged its usage (`kind: "trial_end"`).

## The gaps (from the 12 Dec check)

1. **Plans that are never charged:**
   - a **paid plan cancelled mid-month** (only trials get a final charge);
   - **yearly plans**, which wait a year (`docs/tdd.md`, "monthly usage invoices for yearly plans not built");
   - **Free**, which has no invoice at all.
2. **Missed invoices aren't charged.** When Stripe finalizes a renewal invoice before the job adds the lines, nothing is charged and only Sentry is told (`status: "missed"`).
3. **Texting registration fees** (10DLC, the US carriers' registration) are never charged. Zernio reports them on no brand, so they stay on our account.
4. **Nothing stops spending before payment:**
   - no plan check;
   - no saved-card check before buying a number;
   - no limit.
5. **Cancelling Waggle leaves the number running.** Its rent and texting fees keep costing us.
6. **One brand can block everyone.** Number purchases are paid from our Zernio account, so an empty balance blocks every brand.

## Decided (Jason, 13 Dec 2026)

Jason took the recommended answer for D1–D6. D7 is still his to do.

- **D1:** Solo, Team and Business can turn Phone on, including the free month. Yearly plans wait for A3. Free never gets it.
- **D2:** owners get emails at $25, $50 and $100 a month, plus a monthly limit per brand that they can raise (default $50). At the limit, outbound texts stop and calls go to voicemail. This changes the Pricing Bible's "no limit" for Phone; the Bible gets its row in B3, when Phone opens to customers.
- **D3:** texting registration fees pass through at cost, per brand.
- **D4:** number rent is charged on the next renewal, like all usage. The final charge on cancel (A1) closes the gap.
- **D5:** we absorb Zernio's tax.
- **D6:** the number is released 14 days after the plan ends, with an email 7 days before.
- **D7:** open. Jason funds our Zernio account (card with auto-recharge, or a prepaid balance) before C2.

## Decisions as asked (12 Dec)

| # | Question | Options | Recommended |
|---|---|---|---|
| D1 | Which plans can turn Phone on? | (a) Solo, Team and Business, including the free month (its usage goes on the first invoice) · (b) Team and up only · (c) any paid plan, but yearly only after step A3 | **(a), with yearly plans waiting for A3.** Free never gets it. |
| D2 | A spending limit? The Pricing Bible says usage at cost has "no limit". | (a) No limit; warn the owner by email at $25, $50 and $100 a month · (b) a default monthly limit per brand (say $50) the owner can raise; at the limit, outbound texts stop and calls go to voicemail · (c) both | **(c)**: warnings for everyone, plus a limit the owner sets (default $50). A pricing change, so the Bible gets a row. |
| D3 | Texting registration fees (10DLC: a one-time brand and vetting fee, then a monthly campaign fee) | (a) Pass them through at cost per brand · (b) absorb them | **(a)**. The form already tells owners "$4–$20 a month in carrier fees". |
| D4 | When number rent is charged | (a) On the next renewal, like all usage (today) · (b) the first month at purchase, then on renewals | **(a)**. Rent is about $1–2 a month. A final charge on cancel (A1) closes the gap without double-counting. |
| D5 | Zernio's tax on our bill | Pass it through, or absorb it | **Absorb.** It's small, and showing it needs a tax line per brand. |
| D6 | When a customer cancels or stops paying | (a) Release the number 14 days after the plan ends, with an email 7 days before · (b) release at once · (c) keep it | **(a)**. A released number can't be got back. |
| D7 | Fund our Zernio account (a production setting on zernio.com) | Card with auto-recharge, or a prepaid balance | Jason decides; **changes production settings, so Jason does it or says yes.** |

## Build steps

Order: safety rails first (they help usage at cost for every platform, not only Phone), then the switch.

### A. Safety rails (no change customers see)

_A1–A3 built 13 Dec on branch `usage-at-cost-rails` (not merged). 14 Dec: the dates now follow one "charged through" day per business (`docs/tdd.md`, usage at cost)._

- **A1. Final usage charge when a paid plan ends.** `customer.subscription.deleted` after the free month queues `kind: "final"` for the period since the last invoice. It's charged on its own invoice, like `trial_end` (`billing-store.ts`, `usage-charges.ts`). Tests: webhook mapping, and no double charge with the last renewal.
- **A2. Missed invoices get their own invoice.** A renewal Stripe finalized before the lines went on keeps `kind: "invoice"` and gets a separate invoice, charged to the card on file (built that way, 13 Dec; no `catch_up` kind). It's idempotent per row, like the existing items.
- **A3. Monthly usage invoices for yearly plans.** A monthly job queues `kind: "monthly"` for organizations billed yearly. Only then can yearly plans get Phone (D1).
- **A4. Texting registration fees per brand** (D3):
  - a `texting_fees` table (tenant, kind, cents, period) is filled when registration succeeds (`registerTextingAction`) and monthly while the campaign is active;
  - `chargeUsageAtCost` adds them to the brand's line as "Text registration" (the label already exists in `usage-at-cost.ts`);
  - **VERIFY with Zernio** the exact fees and whether a Ledger read can give them per registration, instead of us keeping a copy.
- **A5. Release on cancel or non-payment** (D6): a daily job finds brands whose organization's plan ended 14 or more days ago (7 days for the reminder email). It releases the number and turns texting off, through `SocialProvider` (rule 1), with audit rows.
- **A6. Warnings and the limit** (D2):
  - a daily job reads each phone brand's usage for the cycle so far (`getUsageCost`) and stores it;
  - it emails warnings once per threshold (Resend; set under Tell me when);
  - at the limit, it turns outbound texts off (a hold in Waggle's send path) and sets calls to voicemail (`setVoice`), then puts both back when the cycle renews or the owner raises the limit;
  - the owner sets the limit in Settings → Phone.

### B. Customers turn Phone on themselves

- **B1. The rule.**
  - A pure `phoneAllowed(bill)`: a live Solo, Team or Business plan, monthly or in the free month (yearly once A3 ships). Tested next to it.
  - It replaces `phoneOn` in `phone/actions.ts`, `settings-view.tsx` and `more-connections.tsx`.
  - The staff switch becomes a **staff override**: "on" lets a brand in without a plan (pilots), and a new "blocked" stops one brand.
  - Comments that say "billing isn't built yet" are updated.
- **B2. Settings → Phone for everyone allowed.**
  - Before a number: a short card with what it costs (the number's monthly price, calls per minute incoming, about 1¢ a text, the texting registration fees) and that it goes on the monthly invoice at cost.
  - **Buying checks for a saved card** (`savedCard`, as top-ups do). With none, it sends the owner to add one first. The confirm line names the card ("Visa ending 4242").
  - Plans without Phone see an upgrade line instead (Free, or yearly before A3).
- **B3. Pricing Bible and copy.** A Usage at cost row for D2–D6, and the Phone lines on Your plan. No "Zernio" anywhere a customer looks (the whitelabel test).
- **B4. Tests:**
  - pure rules (`phoneAllowed`, fee periods, thresholds);
  - Stripe webhook mapping;
  - an integration test for the release job;
  - mock provider only (rule 14).

### C. Before release

- **C1.** D7 done on zernio.com (Jason).
- **C2.** On staging, with Jason's OK because **it spends real money**:
  - buy one number, call it, text it, register texting;
  - check that the next invoice shows each line;
  - cancel, and check the final charge and the release.

## Size

- A1–A3: about a day.
- A4: a day, plus Zernio's answer.
- A5: half a day.
- A6: 1–2 days.
- B1–B4: 1–2 days.

Each step ships on its own branch through `staging`. A1–A3 can go out before Jason's D1–D6 answers, because they only charge usage the Pricing Bible already says customers pay.
