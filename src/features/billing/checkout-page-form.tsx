"use client";

import { loadStripe } from "@stripe/stripe-js";
import {
  CheckoutElementsProvider,
  ExpressCheckoutElement,
  PaymentElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import { Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { startFreeCodeCheckout, startPageCheckout } from "./plan-actions";

// Our own checkout page (board "Embedded checkout", approved 3 Dec): Stripe's form on
// app.gowaggle.ai. Apple Pay and Google Pay first (the Express Checkout buttons), then every other
// way to pay the Stripe account offers. Card details go straight to Stripe; errors show in place.

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = key ? loadStripe(key) : null;

const BUTTON =
  "bg-honey hover:bg-honey-hover inline-flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-[15px] font-semibold text-[#17140F] disabled:opacity-60";

export function CheckoutPageForm({
  orgId,
  plan,
  interval,
  ok,
  no,
  label,
  declined = null,
}: {
  orgId: string;
  plan: string;
  interval: string;
  ok: string | null;
  no: string;
  /** "Start my free month" */
  label: string;
  /**
   * Walter's 9a (combined onboarding, 5 Dec): a card the bank refused shows his red band above
   * the form, this line under it, and the button says "Try this card again". Null: as before.
   */
  declined?: { line: string } | null;
}) {
  // One checkout per page open (each is recorded as checkout_opened). Started in the browser
  // after the first render (7 Dec): calling the server action while rendering failed the server
  // render ("Server Functions cannot be called during initial render") and opened two sessions.
  const [clientSecret, setClientSecret] = useState<Promise<string> | null>(null);
  const started = useRef<string | null>(null);
  const returnUrl = useRef<string | null>(null);
  // TestFi (16 Dec): a code that makes the plan free forever opens a new checkout with no card.
  const [free, setFree] = useState(false);
  // While the free-code check runs, the button can't pay the card checkout it may replace.
  const [switching, setSwitching] = useState(false);
  const tryFree = async (code: string): Promise<"free" | "notFree" | { error: string }> => {
    setSwitching(true);
    const r = await startFreeCodeCheckout({ orgId, plan, interval, ok, no, code })
      .catch(() => null)
      .finally(() => setSwitching(false));
    if (!r) return "notFree";
    if ("notFree" in r) return "notFree";
    if ("error" in r) return { error: r.error };
    returnUrl.current = r.returnUrl;
    setFree(true);
    setClientSecret(Promise.resolve(r.clientSecret));
    return "free";
  };
  useEffect(() => {
    const key = JSON.stringify([orgId, plan, interval, ok, no]);
    if (started.current === key) return;
    started.current = key;
    setClientSecret(
      startPageCheckout({ orgId, plan, interval, ok, no }).then((r) => {
        if ("error" in r) throw new Error(r.error);
        returnUrl.current = r.returnUrl;
        return r.clientSecret;
      }),
    );
  }, [orgId, plan, interval, ok, no]);
  if (!stripePromise) {
    return (
      <p role="alert" className="danger-box m-0">
        Payments aren&apos;t set up on this server yet.
      </p>
    );
  }
  if (!clientSecret) return <FormLoading />;
  return (
    <CheckoutElementsProvider
      key={free ? "free" : "card"}
      stripe={stripePromise}
      options={{
        clientSecret,
        elementsOptions: {
          appearance: {
            theme: "stripe",
            variables: {
              colorPrimary: "#F6B21B",
              colorText: "#17140F",
              colorDanger: "#8C2A1E",
              borderRadius: "12px",
              fontFamily: "Inter, system-ui, sans-serif",
            },
          },
        },
      }}
    >
      <PayForm
        label={label}
        declined={declined}
        returnUrl={returnUrl}
        free={free}
        switching={switching}
        tryFree={tryFree}
      />
    </CheckoutElementsProvider>
  );
}

function FormLoading() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <div className="skeleton h-12 rounded-xl" />
      <div className="skeleton h-40 rounded-xl" />
      <p className="text-ink-3 m-0 text-center text-sm">Loading Stripe&apos;s secure form…</p>
    </div>
  );
}

/**
 * Trust at the button (Febron, 3 Dec): Stripe's form on our page shows no Stripe branding of its
 * own, so the page says who handles the card, and the ways to pay.
 */
function SecureByStripe() {
  return (
    <div className="text-ink-2 flex flex-col items-center gap-1.5 text-center text-xs">
      <span className="flex items-center gap-1.5 font-semibold">
        <Lock className="size-3.5" aria-hidden strokeWidth={2.5} />
        Secure payment by Stripe
      </span>
      <span>Your card details go straight to Stripe, never to Waggle.</span>
      {/* HIG pass (7 Dec): plain text, not outlined chips that look like buttons. */}
      <span className="text-ink-3" aria-label="Ways to pay">
        {["Visa", "Mastercard", "Amex", "Apple Pay", "Google Pay"].join(" · ")}
      </span>
    </div>
  );
}

function PayForm({
  label,
  declined = null,
  returnUrl,
  free,
  switching,
  tryFree,
}: {
  label: string;
  declined?: { line: string } | null;
  /** Where to go once the card is in (Stripe's return_url, session id filled). */
  returnUrl: React.RefObject<string | null>;
  /** A free-forever code is applied (TestFi, 16 Dec): nothing to pay, so no card form. */
  free: boolean;
  /** The free-code check is running (review fix, 16 Dec): no paying meanwhile. */
  switching: boolean;
  tryFree: (code: string) => Promise<"free" | "notFree" | { error: string }>;
}) {
  const state = useCheckoutElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The bank said no (Stripe's paymentFailed): Walter's band, nothing was charged.
  const [refused, setRefused] = useState(false);
  const [wallets, setWallets] = useState(false);

  if (state.type === "loading") return <FormLoading />;
  if (state.type === "error") {
    return (
      <p role="alert" className="danger-box m-0">
        {state.error.message}
      </p>
    );
  }
  const { checkout } = state;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        // 7 Dec: we go on ourselves once the card is in (Stripe's own redirect could leave the
        // button on "Starting…"); Stripe still redirects when the bank needs a check (3-D Secure).
        const result = await checkout.confirm({ redirect: "if_required" });
        // Success leaves for the card check and the next page; an error stays here, in place.
        if (result.type === "success") {
          if (returnUrl.current) window.location.assign(returnUrl.current);
          else window.location.reload();
          return;
        }
        if (result.type === "error") {
          const bankSaidNo = !!declined && result.error.code === "paymentFailed";
          setRefused(bankSaidNo);
          setError(bankSaidNo ? null : result.error.message);
          setBusy(false);
        }
      }}
    >
      {refused && (
        <div
          role="alert"
          className="border-danger-border bg-danger-soft flex items-start gap-3 rounded-xl border p-3.5"
        >
          <span
            aria-hidden
            className="bg-danger text-surface inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          >
            !
          </span>
          <span className="flex flex-col gap-0.5">
            <b className="text-danger text-[15px] font-semibold">Your bank said no to this card</b>
            <span className="text-ink-2 text-[13.5px]">
              Nothing was charged. Try another card, or check with your bank and try again.
            </span>
          </span>
        </div>
      )}
      {/* Apple Pay and Google Pay first (Febron, 3 Dec). None when the plan is free (16 Dec). */}
      {!free && (
        <ExpressCheckoutElement
          onReady={(e) => setWallets(Object.values(e.availablePaymentMethods ?? {}).some(Boolean))}
          onConfirm={async (event) => {
            setError(null);
            const result = await checkout.confirm({
              expressCheckoutConfirmEvent: event,
              redirect: "if_required",
            });
            if (result.type === "success") {
              if (returnUrl.current) window.location.assign(returnUrl.current);
              else window.location.reload();
              return;
            }
            if (result.type === "error") setError(result.error.message);
          }}
        />
      )}
      {wallets && !free && (
        <div className="text-ink-3 flex items-center gap-3 text-xs" aria-hidden>
          <span className="bg-line h-px flex-1" />
          or pay another way
          <span className="bg-line h-px flex-1" />
        </div>
      )}
      {!free && <PaymentElement />}
      <PromoCode checkout={checkout} tryFree={tryFree} free={free} />
      {refused && declined && <p className="text-ink-2 m-0 text-[13px]">{declined.line}</p>}
      <button type="submit" className={BUTTON} disabled={busy || switching}>
        {busy ? "Starting…" : refused ? "Try this card again" : label}
      </button>
      {error && (
        <p role="alert" className="danger-box m-0">
          {error}
        </p>
      )}
      {!free && <SecureByStripe />}
    </form>
  );
}

type LoadedCheckout = Extract<
  ReturnType<typeof useCheckoutElements>,
  { type: "success" }
>["checkout"];

/**
 * Promo codes (owner, 11 Dec): a quiet "Have a promo code?" that opens a field in place; an
 * applied code shows its name with Remove. Stripe checks the code; its message shows in place.
 */
function PromoCode({
  checkout,
  tryFree,
  free,
}: {
  checkout: LoadedCheckout;
  tryFree: (code: string) => Promise<"free" | "notFree" | { error: string }>;
  /** The free-forever checkout (16 Dec): Remove goes back to the usual checkout with a card. */
  free: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applied = checkout.discountAmounts?.find((d) => d.promotionCode) ?? null;

  if (applied) {
    return (
      <div className="flex items-center justify-between gap-3 text-sm" role="status">
        <span className="text-success font-semibold">
          {applied.promotionCode} applied
          <span className="text-ink-2 font-normal"> · {applied.displayName}</span>
        </span>
        <button
          type="button"
          className="text-ink-2 hover:text-ink min-h-11 px-2 font-medium"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            if (free) {
              window.location.reload();
              return;
            }
            const r = await checkout.removePromotionCode();
            if (r.type === "error") setError(r.error.message);
            setBusy(false);
          }}
        >
          Remove
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        className="text-ink-2 hover:text-ink min-h-11 self-start text-sm font-medium underline-offset-4 hover:underline"
        onClick={() => setOpen(true)}
      >
        Have a promo code?
      </button>
    );
  }
  const apply = async () => {
    const value = code.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    // A code that makes the plan free forever (16 Dec): the page switches to a checkout with no
    // card, the code already applied. Any other code is applied here, as before.
    const free = await tryFree(value);
    if (free === "free") return;
    if (free !== "notFree") {
      setError(free.error);
      setBusy(false);
      return;
    }
    const r = await checkout.applyPromotionCode(value);
    if (r.type === "error") setError(r.error.message);
    else setCode("");
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="promo-code" className="text-sm font-medium">
        Promo code
      </label>
      <div className="flex gap-2">
        <input
          id="promo-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            // Enter applies the code; it must never submit the card form.
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
          autoComplete="off"
          autoCapitalize="characters"
          className="field min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={() => void apply()}
          disabled={busy || !code.trim()}
          className="border-line-strong hover:bg-subtle min-h-11 rounded-xl border px-4 text-sm font-medium disabled:opacity-60"
        >
          {busy ? "Checking…" : "Apply"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-danger m-0 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
