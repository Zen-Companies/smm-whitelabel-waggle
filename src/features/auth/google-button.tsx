import { continueWithGoogle } from "./google-actions";

/** Google's four-colour "G" (its sign-in branding asks for the mark on the button). */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

/**
 * "Continue with Google" (design v3 "Sign-in and account"). `next` is where sign-in continues
 * (an invite or an AI assistant's consent page); `hint` suggests the invited email to Google.
 */
export function GoogleButton({
  label = "Continue with Google",
  next,
  hint,
  form,
}: {
  label?: string;
  next?: string;
  hint?: string;
  /**
   * Inside another form (Fix 9: under sign-up's email field), forms can't nest: the button and
   * its fields belong to `<GoogleForm id={form} />`, placed outside.
   */
  form?: string;
}) {
  const parts = (
    <>
      {next && <input type="hidden" name="next" value={next} form={form} />}
      {hint && <input type="hidden" name="hint" value={hint} form={form} />}
      <button
        type="submit"
        form={form}
        formNoValidate={form ? true : undefined}
        className="border-line-strong bg-surface hover:bg-subtle text-ink inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-md border px-4 text-sm font-semibold transition-colors duration-150"
      >
        <GoogleMark />
        {label}
      </button>
    </>
  );
  return form ? parts : <form action={continueWithGoogle}>{parts}</form>;
}

/** The empty Google form a `GoogleButton form={id}` inside another form submits to. */
export function GoogleForm({ id }: { id: string }) {
  return <form id={id} action={continueWithGoogle} hidden />;
}

/** The "or" line between Google and the email form ("or with email" on sign up and sign in). */
export function OrDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="text-ink-4 flex items-center gap-3 text-xs" aria-hidden>
      <span className="bg-line h-px flex-1" />
      {label}
      <span className="bg-line h-px flex-1" />
    </div>
  );
}
