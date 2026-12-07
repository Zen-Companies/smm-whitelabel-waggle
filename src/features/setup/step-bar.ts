// The onboarding step bar's model (HIG pass, 7 Dec): on a phone one line "Step 1 of 3 · Connect"
// with a thin progress bar under it (owner's pick: it always fits and says how many are left);
// from sm: up the numbered steps with every label. Screen readers hear every step and the current.

export type StepState = "done" | "current" | "next";

export type StepItem = {
  n: number;
  label: string;
  state: StepState;
  /** The label shows on a phone too (only the current step's). */
  labelOnPhone: boolean;
};

export function stepItems(labels: readonly string[], current: number): StepItem[] {
  return labels.map((label, i) => {
    const n = i + 1;
    const state: StepState = n < current ? "done" : n === current ? "current" : "next";
    return { n, label, state, labelOnPhone: state === "current" };
  });
}

/** Pure: the phone line, "Step 1 of 3 · Connect". */
export function stepPhoneLine(labels: readonly string[], current: number): string {
  const now = labels[current - 1];
  return now ? `Step ${current} of ${labels.length} · ${now}` : "";
}

/** The bar's accessible name: "Setup steps: step 1 of 3, Connect". */
export function stepBarLabel(labels: readonly string[], current: number): string {
  const now = labels[current - 1];
  return now ? `Setup steps: step ${current} of ${labels.length}, ${now}` : "Setup steps";
}
