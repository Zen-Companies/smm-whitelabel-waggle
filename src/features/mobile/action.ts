import type { z } from "zod";

// What the phone app may call: one entry per existing website action (registry.ts).

export interface MobileAction<I extends z.ZodType = z.ZodType, O = unknown> {
  /** The app's JSON, checked before anything runs. */
  input: I;
  /** The website's own action. It still decides who may do this, and checks the details. */
  run(input: z.output<I>): Promise<O>;
  /** "public": runs with no login, and any token sent is ignored. */
  auth: "user" | "public";
  /**
   * "match": refused when the organization or brand the app has open isn't the one that would open
   * here. The website's code falls back to the login's first brand, so a write could land there.
   * "any": no check, for actions that tell the app which brand is open.
   */
  brand: "match" | "any";
}

export function action<I extends z.ZodType, O>(
  entry: Pick<MobileAction<I, O>, "input" | "run"> & Partial<MobileAction<I, O>>,
): MobileAction<I, O> {
  return { auth: "user", brand: "match", ...entry };
}

type FieldValue = string | number;
/** No booleans: a form's tick box sends its own word ("yes", "on"), so the entry names it. */
type FormFields = Record<string, FieldValue | readonly FieldValue[] | undefined>;

/** The same for a form action that takes the FormData alone. */
export const plainFormAction = <O>(fn: (formData: FormData) => Promise<O>) =>
  formAction((_prev, formData) => fn(formData));

/** `run` for an action behind a website form: it takes the previous state and a FormData. */
export function formAction<O>(
  fn: (prev: Record<string, never>, formData: FormData) => Promise<O>,
): (input: FormFields) => Promise<O> {
  return (input) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(input)) {
      if (value === undefined) continue;
      for (const one of Array.isArray(value) ? value : [value]) form.append(name, String(one));
    }
    return fn({}, form);
  };
}
