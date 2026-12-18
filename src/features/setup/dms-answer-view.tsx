import Link from "next/link";
import { DmsAnswer } from "./dms-answer";
import { loadDmsAnswer } from "./dms-answer-data";

// Combined onboarding, part 2 (approved 5 Dec): /setup/answer, Walter's 6 → 7 on the DMs path.

export async function DmsAnswerView({
  from = "dms",
}: {
  /** Part 3: "engagement" is lane 3's B1–B3 (Q1's Start with the N waiting, Q4's Answer it). */
  from?: "dms" | "engagement";
} = {}) {
  const screen = await loadDmsAnswer(from);
  if (!screen) {
    return (
      <p className="text-ink-2">
        An owner or admin answers these. <Link href="/today">Go to Today</Link>
      </p>
    );
  }
  return <DmsAnswer {...screen} />;
}
