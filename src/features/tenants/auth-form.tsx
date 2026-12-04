"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Brand, Mark } from "@/components/app/brand";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signIn, signUp, type AuthFormState } from "./actions";
import {
  GoogleButton,
  GoogleForm,
  InAppGoogleGate,
  InAppGuard,
  OrDivider,
  SignupStatCards,
} from "@/features/auth";
import { authErrorType, SiteAnalytics, trackSiteEvent } from "@/features/ad-tracking/client";
import { recordInAppSwitch } from "./in-app-actions";
import { signupStartPath, type StartPlan } from "@/lib/checkout-link";
import { PASSWORD_MIN } from "./password";
import { EXISTING_LOGIN, existingLoginLinks } from "./existing-login";
import { PasswordInput } from "./password-input";

type FormState = AuthFormState & {
  values?: {
    fullName: string;
    email: string;
  };
};

const MISMATCH = "The passwords don't match";

/** Messages for `?error=` on the sign-in page (Google and email links come back with these). */
const LINK_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in didn't finish. Try again, or use your email and password.",
  google: "We couldn't sign you in with Google just now. Try again in a minute.",
  confirm: "That confirmation link didn't work. It may be old or already used. Try signing in.",
};

/**
 * Sign in and sign up in Walter's look and words (combined onboarding, approved 5 Dec): sign up
 * has the stat cards, Google, then name, email and the two passwords, and "No card needed to
 * start."; the mobile number is the next step (/phone) for everyone. Sign in: "Welcome back",
 * Google, email and password. The same email is the same login either way.
 */
export function AuthForm({
  mode,
  next,
  error,
  plan,
  email,
  switched = false,
}: {
  mode: "signup" | "login";
  next?: string;
  error?: string;
  /** Sign in with the email filled in (Fix 9: "You already have a login" → Sign in). */
  email?: string;
  /** Fix 8: a one-time sign-in link was used or expired after switching browsers. */
  switched?: boolean;
  /**
   * Sign-up with a plan picked on the site (25 Nov): once the account exists, setup's first page
   * opens Checkout for it (Google too, through its `next`).
   */
  plan?: StartPlan;
}) {
  // A failed submit resets the form (React 19), so the name and email come back as its defaults.
  // Passwords never travel back; a mismatch is caught here before submitting, so nothing clears.
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      const result = await (mode === "signup" ? signUp : signIn)(prev, formData);
      return result.error || result.existing
        ? {
            ...result,
            values: {
              fullName: String(formData.get("fullName") ?? ""),
              email: String(formData.get("email") ?? ""),
            },
          }
        : result;
    },
    {},
  );
  const [mismatch, setMismatch] = useState(false);
  // The last submit's error goes once the form changes after it (it's about what was sent), and
  // comes back with the next submit's answer.
  const [edited, setEdited] = useState(false);
  const isSignup = mode === "signup";
  const withPlan = isSignup ? plan : undefined;
  const googleNext = withPlan ? signupStartPath(withPlan) : next;
  const formError = mismatch ? MISMATCH : edited ? undefined : state.error;
  // Fix 9: this email already has a login; gone once the form changes, like an error.
  const existing =
    isSignup && state.existing && !edited
      ? existingLoginLinks(state.values?.email ?? "", { plan: withPlan, next })
      : null;
  // Analytics (30 Nov): where people stop on this form. Words only, never what was typed.
  const form = isSignup ? "signup" : "login";
  const started = useRef(false);
  const markStarted = () => {
    if (!isSignup || started.current) return;
    started.current = true;
    trackSiteEvent("signup_form_start");
  };
  useEffect(() => {
    if (state.error) {
      trackSiteEvent(isSignup ? "signup_error" : "login_error", {
        error_type: authErrorType(state.error),
      });
    }
  }, [state, isSignup]);

  return (
    <div className="card w-full max-w-[420px] rounded-3xl px-6 pt-8 pb-6 shadow-[0_24px_60px_rgba(60,40,0,0.12)] md:px-[34px] md:pt-9">
      {isSignup ? (
        <Brand />
      ) : (
        <span className="flex justify-center">
          <Mark size={40} />
        </span>
      )}
      <SiteAnalytics />
      {/* In an app's browser (27 Nov): the switch to Safari or Chrome is tried once; then the form
          stays (30 Nov: TikTok's, Instagram's, Facebook's and Messenger's lose only Google's button;
          their card waits for Connect), any other app's gets a note above it. */}
      <div className="mt-6 flex flex-col gap-4">
        <InAppGuard where={isSignup ? "signup" : "signin"} record={recordInAppSwitch}>
          <div>
            {isSignup && <SignupStatCards className="mb-5 lg:hidden" />}
            <div className={`mb-6 flex flex-col gap-2${isSignup ? "" : " text-center"}`}>
              <h1 className="display-title">
                {isSignup ? "Answer every message in under a minute, in your words" : "Welcome back"}
              </h1>
              <p className="text-ink-2">
                {isSignup
                  ? "AI-assisted. You write the answers, you set the rules."
                  : "Sign in to see what came in while you were away."}
              </p>
            </div>
            {switched && (
              <p role="status" className="banner mb-4">
                You switched browsers. Sign in to carry on.
              </p>
            )}
            {error && LINK_ERRORS[error] && (
              <p role="alert" className="danger-box mb-4">
                {LINK_ERRORS[error]}
              </p>
            )}
            <div className="mb-4 flex flex-col gap-4">
              {/* Inside TikTok's or Instagram's own browser Google blocks sign-in: say so instead (20 Nov). */}
              <InAppGoogleGate>
                <div onClickCapture={() => trackSiteEvent("google_click", { form })}>
                  <GoogleButton
                    label={isSignup ? "Sign up with Google" : "Sign in with Google"}
                    next={googleNext}
                  />
                  {switched && (
                    <p className="text-ink-3 mt-1.5 text-xs">
                      Google works here: it was hidden in the app&apos;s browser.
                    </p>
                  )}
                </div>
                <OrDivider label="or with email" />
              </InAppGoogleGate>
            </div>
            <form
              action={formAction}
              onSubmit={(e) => {
                setEdited(false);
                if (!isSignup) {
                  trackSiteEvent("login_submit");
                  return;
                }
                const fd = new FormData(e.currentTarget);
                if (fd.get("password") !== fd.get("confirmPassword")) {
                  e.preventDefault();
                  setMismatch(true);
                  trackSiteEvent("signup_blocked", {
                    field: "confirmPassword",
                    reason: "mismatch",
                  });
                  return;
                }
                trackSiteEvent("signup_submit");
              }}
              onFocusCapture={markStarted}
              // The browser's own checks (empty, too short, not an email) stop a submit silently.
              onInvalidCapture={(e) => {
                if (!isSignup) return;
                const field = e.target as HTMLInputElement;
                const v = field.validity;
                const reason = v.valueMissing
                  ? "empty"
                  : v.tooShort
                    ? "too_short"
                    : v.typeMismatch
                      ? "not_an_email"
                      : "other";
                trackSiteEvent("signup_blocked", { field: field.name || "unknown", reason });
              }}
              onChange={() => {
                markStarted();
                if (mismatch) setMismatch(false);
                if (state.error) setEdited(true);
              }}
              className="flex flex-col gap-4"
            >
              {next && <input type="hidden" name="next" value={next} />}
              {withPlan && <input type="hidden" name="plan" value={withPlan} />}
              {/* Sign up: name and email, then the two passwords, two to a row (Walter's 2x2);
                  "You already have a login" (fix 9) spans the row under them. */}
              <div className={isSignup ? "grid gap-x-3 gap-y-4 sm:grid-cols-2" : "contents"}>
                {isSignup && (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor="fullName" className="text-sm font-medium">
                      Your name
                    </label>
                    <Input
                      id="fullName"
                      name="fullName"
                      autoComplete="name"
                      required
                      maxLength={100}
                      defaultValue={state.values?.fullName}
                    />
                  </div>
                )}
                <div className="flex min-w-0 flex-col gap-1.5">
                  <label htmlFor="email" className="text-sm font-medium">
                    Email
                  </label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    defaultValue={state.values?.email ?? email}
                    aria-invalid={existing ? true : undefined}
                    aria-describedby={existing ? "existing-login" : undefined}
                  />
                </div>
                {existing && (
                  <div
                    id="existing-login"
                    role="alert"
                    className="border-line bg-subtle flex flex-col gap-3 rounded-xl border p-3 sm:col-span-2"
                  >
                    <p className="text-sm font-semibold">{EXISTING_LOGIN}</p>
                    <Link
                      href={existing.signIn}
                      className={buttonVariants({ variant: "primary", className: "w-full" })}
                    >
                      Sign in
                    </Link>
                    <GoogleButton
                      label="Continue with Google"
                      next={googleNext}
                      hint={state.values?.email}
                      form="existing-google"
                    />
                    <Link href={existing.forgot} className="self-center text-sm font-medium">
                      Forgot your password?
                    </Link>
                  </div>
                )}
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="flex items-baseline justify-between">
                    <label htmlFor="password" className="text-sm font-medium">
                      Password
                    </label>
                    {!isSignup && (
                      <Link
                        href={email ? `/forgot?email=${encodeURIComponent(email)}` : "/forgot"}
                        className="text-sm font-medium"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </span>
                  <PasswordInput
                    id="password"
                    name="password"
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    minLength={isSignup ? PASSWORD_MIN : undefined}
                    aria-invalid={formError ? true : undefined}
                    aria-describedby={isSignup ? "password-hint" : undefined}
                    required
                  />
                </div>
                {isSignup && (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor="confirmPassword" className="text-sm font-medium">
                      Confirm password
                    </label>
                    <PasswordInput
                      id="confirmPassword"
                      name="confirmPassword"
                      autoComplete="new-password"
                      aria-invalid={formError ? true : undefined}
                      required
                    />
                  </div>
                )}
                {isSignup && (
                  <p id="password-hint" className="text-ink-3 -mt-2 text-xs sm:col-span-2">
                    At least {PASSWORD_MIN} characters.
                  </p>
                )}
              </div>
              {formError && (
                <p role="alert" className="text-danger -mt-2 text-sm">
                  {formError}
                </p>
              )}
              {formError && !isSignup && (
                <p className="text-ink-3 -mt-2 text-xs">
                  Signed up with Google? Use Sign in with Google, or set a password with Forgot
                  password.
                </p>
              )}
              {state.message && (
                <p role="status" className="text-ink-2 text-sm">
                  {state.message}
                </p>
              )}
              <Button type="submit" variant="primary" disabled={pending} className="w-full">
                {pending
                  ? "Please wait…"
                  : withPlan
                    ? "Next: start my free month"
                    : isSignup
                      ? "Create my account"
                      : "Sign in"}
              </Button>
              {withPlan ? (
                <p className="text-ink-3 -mt-2 text-center text-[13px]">
                  Next you add a card. $0 today. We email you before the first charge.
                </p>
              ) : (
                isSignup && (
                  <p className="text-ink-2 -mt-2 text-center text-[13px]">
                    No card needed to start.
                  </p>
                )
              )}
              <p className="text-ink-2 text-center text-sm">
                {isSignup ? (
                  <>
                    Already have an account?{" "}
                    <Link href="/login" className="link-inline">
                      Sign in
                    </Link>
                  </>
                ) : (
                  <>
                    New to Waggle?{" "}
                    <Link href="/signup" className="link-inline">
                      Create an account
                    </Link>
                  </>
                )}
              </p>
              {isSignup && (
                <p className="text-ink-3 text-center text-xs">
                  By signing up you agree to the{" "}
                  <a href="https://gowaggle.ai/terms" className="link-inline">
                    Terms
                  </a>{" "}
                  and{" "}
                  <a href="https://gowaggle.ai/privacy" className="link-inline">
                    Privacy Policy
                  </a>
                  .
                </p>
              )}
            </form>
            {existing && <GoogleForm id="existing-google" />}
          </div>
        </InAppGuard>
      </div>
    </div>
  );
}
