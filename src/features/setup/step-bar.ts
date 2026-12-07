// The onboarding step bar's model (HIG pass, 7 Dec): on a phone only the current step keeps its
// label ("① Connect — ② — ③") so the bar fits one line; from sm: up every label shows. Screen
// readers always hear every step and which one is current.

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

/** The bar's accessible name: "Setup steps: step 1 of 3, Connect". */
export function stepBarLabel(labels: readonly string[], current: number): string {
  const now = labels[current - 1];
  return now ? `Setup steps: step ${current} of ${labels.length}, ${now}` : "Setup steps";
}
